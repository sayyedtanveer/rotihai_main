import { requestScan, workerConfigured } from "./qaDocumentScanner";
import sharp from "sharp";
import { crc32 } from "node:zlib";
import { validateHostedQa } from "./hostedQaPolicy";
import { spawn } from "node:child_process";
import { fileError, kitchenPhoto, MiB, signature } from "../shared/evidenceLimits";
import { digest } from "./onboardingPrivateData";

export class DocumentError extends Error {
  constructor(message:string, readonly status=400){super(message);}
}
export function setting(key:string, fallback:number, max:number, min=1){
  const n=Number(process.env["RH_DOC_"+key]??fallback);
  if(!Number.isInteger(n)||n<min||n>max)throw new DocumentError("Invalid storage policy.",503);
  return n;
}
export type Upload={bytes:Buffer;mediaType:string};
const invalid=()=>new DocumentError("Damaged or unsafe file. Choose a clear, unprotected PDF, JPG or PNG.");
export function validateInput(section:string,input:Upload){
  const {bytes,mediaType}=input;
  const max=kitchenPhoto(section,mediaType)?setting("PHOTO_KB",5120,5120):setting("MAX_KB",2048,2048);
  const reason=fileError(section,mediaType,bytes.length,max*1024);
  if(reason)throw new DocumentError(reason,413);
  if(signature(bytes)!==mediaType)throw invalid();
  if(mediaType==="image/jpeg" && bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw invalid();
  if(mediaType==="image/png" && !bytes.subarray(-12).equals(Buffer.from("0000000049454e44ae426082","hex")))throw invalid();
  if(mediaType==="application/pdf"&&!/%%EOF\s*$/.test(bytes.subarray(-64).toString("latin1")))throw invalid();
}

// Local commands only. No document bytes in argv, environment, logs or public storage.
class ScreeningUnavailable extends DocumentError {
  constructor(){super("Local screening service unavailable. Retry later.",503);}
}
async function local(tool:"clamdscan"|"qpdf",args:string[],input:Buffer){
  return new Promise<Buffer>((resolve,reject)=>{
    const child=spawn("prlimit",["--as=402653184","--cpu=5","--",tool,...args],{
      env:{PATH:"/usr/local/bin:/usr/bin:/bin",LANG:"C"},stdio:["pipe","pipe","ignore"],timeout:8000,killSignal:"SIGKILL"
    });
    const chunks:Buffer[]=[];let size=0;
    child.stdout.on("data",(part:Buffer)=>{
      size+=part.length;
      if(size>4*MiB)child.kill("SIGKILL");else chunks.push(part);
    });
    child.stdin.on("error",()=>{});
    child.on("error",(e:NodeJS.ErrnoException)=>reject(e.code==="ENOENT"?new ScreeningUnavailable():invalid()));
    child.on("close",code=>{
      if(code===0 && size<=4*MiB)resolve(Buffer.concat(chunks));
      else if(code===127)
        reject(new ScreeningUnavailable());
      else if(code===126 || (tool==="clamdscan" && code===2))reject(new DocumentError("Screening failed. Please retry later.",503));
      else reject(invalid());
    });
    child.stdin.end(input);
  });
}
export function pdfPolicy(json:string){
  const report=JSON.parse(json);
  if(!Array.isArray(report.pages)||!report.pages.length||report.pages.length>setting("PDF_PAGES",20,50))
    throw new DocumentError("PDF page limit exceeded or no readable pages. Upload only the required pages.");
  if(report.encrypt?.encrypted || !report.qpdf || /"\/(?:JS|JavaScript|Launch|EmbeddedFiles?|RichMedia|OpenAction|AA|XFA|SubmitForm|ImportData|GoToR|Sound|Movie|FileAttachment|URI|Rendition)"/i.test(json))throw invalid();
  return {pages:report.pages.length,signed:/"\/(?:Sig|ByteRange|DocMDP|Perms|DSS|AcroForm)"/i.test(json)};
}
async function inspectPdf(bytes:Buffer){
  // qpdf needs seekable input. Its private temporary directory is removed in finally.
  return withPdf(bytes,async path=>{
    await local("qpdf",["--check",path],Buffer.alloc(0));
    return pdfPolicy((await local("qpdf",["--json","--json-stream-data=none",path],Buffer.alloc(0))).toString());
  });
}
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
async function withPdf<T>(bytes:Buffer,work:(path:string)=>Promise<T>){
  const dir=await mkdtemp(join(tmpdir(),"rh-evidence-"));
  try{
    const path=join(dir,"input.pdf");
    await writeFile(path,bytes,{flag:"wx",mode:0o600});
    return await work(path);
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function imageInfo(input:Upload){
  const image=sharp(input.bytes,{failOn:"warning",limitInputPixels:setting("PIXELS",16000000,24000000),sequentialRead:true});
  const info=await image.metadata();
  if("image/"+info.format!==input.mediaType || !info.width || !info.height || Math.max(info.width,info.height)>9000 ||
    (info.pages??1)>1 || (info.format==="png" && input.bytes.includes(Buffer.from("acTL"))))throw invalid();
  await image.clone().stats();
  return {info,image};
}
export async function optimizeImage(section:string,input:Upload){
  const {image,info}=await imageInfo(input);
  const photo=kitchenPhoto(section,input.mediaType);
  const identity=["driving_licence","legal_identity","verified_mobile","age_eligibility","bank_beneficiary"].includes(section);
  const target=1024*(identity?setting("ID_KB",350,350,150):setting("OTHER_KB",500,500,300));
  const edge=photo?setting("PHOTO_EDGE",2200,4096,1600):setting("DOC_EDGE",3200,5000,2400);
  const metadata=!!(info.exif||info.xmp||info.iptc||info.orientation);
  if(!metadata && input.bytes.length<=target && Math.max(info.width,info.height)<=edge)return input;
  let best=input;
  const pipeline=image.rotate().resize({width:edge,height:edge,fit:"inside",withoutEnlargement:true});
  if(info.hasAlpha || (info.format==="png" && !photo)){
    const bytes=await pipeline.png({compressionLevel:9}).toBuffer();
    if(bytes.length<=best.bytes.length) best={bytes,mediaType:"image/png"};
  }else{
    for(const quality of photo?[90,85,80]:[96,93,90]){
      const bytes=await pipeline.clone().jpeg({quality,chromaSubsampling:"4:4:4"}).toBuffer();
      if(bytes.length<=best.bytes.length)best={bytes,mediaType:"image/jpeg"};
      if(best.bytes.length<=target)break;
    }
  }
  if(metadata && best===input)throw new DocumentError("Export a clean copy without location metadata. This image cannot be safely reduced.");
  if(best!==input)await imageInfo(best);
  return best;
}
// Strict QA intake for simple PNGs on hosts without clamd. This does not clear
// quarantine. A scan operator must still obtain and record an independent report.
export async function screenStaticPng(bytes:Buffer){
  if(signature(bytes)!=="image/png" || bytes.length<57 || bytes.length>2*MiB) throw invalid();
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(!width||!height||width>4096||height>4096||width*height>4_000_000||
    bytes[24]!==8||![2,6].includes(bytes[25])||bytes[26]||bytes[27]||bytes[28])throw invalid();
  let chunks=0, data=false, finished=false;
  for(let i=8;i<bytes.length;){
    if(++chunks>512 || i+12>bytes.length)throw invalid();
    const size=bytes.readUInt32BE(i),end=i+8+size;
    if(end+4>bytes.length || crc32(bytes.subarray(i+4,end))!==bytes.readUInt32BE(end))throw invalid();
    const type=bytes.toString("latin1",i+4,i+8);
    if(i===8){if(type!=="IHDR"||size!==13)throw invalid();}
    else if(type==="pHYs" && chunks===2 && size===9 && bytes[end-1]<=1){ /* physical density */ }
    else if(type==="IDAT" && size>0)data=true;
    else if(type==="IEND" && data && !size && end+4===bytes.length)finished=true;
    else throw invalid();
    i=end+4;
  }
  if(!finished)throw invalid();
  // Accept only reproducible, metadata-free encodings. No hidden ancillary
  // streams, alternate encodings or trailing payloads survive this comparison.
  const canonical=await sharp(bytes,{failOn:"warning",limitInputPixels:4_000_000}).png().toBuffer();
  if(!canonical.equals(bytes))throw invalid();
}

async function screen(input:Upload){
  try{
    await local("clamdscan",["--no-summary","--stream","-"],input.bytes);
    return "clamd";
  }catch(error){
    if(!(error instanceof ScreeningUnavailable) || input.mediaType!=="image/png" ||
       process.env.RH_DOC_PROVIDER!=="r2" || process.env.RENDER!=="true" ||
       process.env.NODE_ENV!=="production" || process.env.ROTIHAI_HOSTED_QA!=="true")throw error;
    validateHostedQa(process.env);
    await screenStaticPng(input.bytes);
    return "static-png-quarantine";
  }
}
async function workerScan(input:Upload){
  const report=await requestScan(input.bytes,input.mediaType);
  if(!report||report.verdict==="unavailable")throw new ScreeningUnavailable();
  if(report.verdict!=="clean")throw invalid();
  if(report.pdf && report.pdf.pages>setting("PDF_PAGES",20,50))throw new DocumentError("PDF page limit exceeded.");
  return report;
}
let running=false;
export async function processDocument(section:string,input:Upload,scan=true){
  if(running)throw new DocumentError("Another file is processing. Retry in a moment.",429);
  running=true;
  try{
    validateInput(section,input);
    const first=scan&&workerConfigured()?await workerScan(input):undefined;
    let last=first;
    const screening=first?"worker":scan?await screen(input):"test";
    let stored=input, status="original";
    if(input.mediaType==="application/pdf"){
      const report=first?.pdf??await inspectPdf(input.bytes);
      if(report.signed || /\/ByteRange\b/.test(input.bytes.toString("latin1")))status="signature-preserved";
      else if(!first && section!=="agreement" && process.env.RH_DOC_KEEP_ORIGINAL!=="true" && input.bytes.length>MiB && process.env.RH_DOC_OPTIMIZE_PDF==="true"){
        const bytes=await withPdf(input.bytes,path=>local("qpdf",["--stream-data=compress","--recompress-flate","--object-streams=generate",path,"-"],Buffer.alloc(0)));
        if(bytes.length<input.bytes.length && (await inspectPdf(bytes)).pages===report.pages)stored={...input,bytes};
      }
    }else if(process.env.RH_DOC_KEEP_ORIGINAL==="true")await imageInfo(input);
    else stored=await optimizeImage(section,input);
    if(stored!==input){
      validateInput(section,stored);status="optimized";
      if(first)last=await workerScan(stored);
      else if(scan)await screen(stored);
    }
    if(screening==="static-png-quarantine")status+="-static-png";
    const scanReport=first&&last?{engine:last.engine,reference:digest(JSON.stringify([first,last]))}:undefined;
    return {...stored,status,scanReport,originalSize:input.bytes.length,originalMime:input.mediaType,originalHash:digest(input.bytes),storedHash:digest(stored.bytes)};
  }catch(e){if(e instanceof DocumentError)throw e;throw invalid();}
  finally{running=false;}
}
