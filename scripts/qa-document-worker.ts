// Outbound only. No application credentials or document names. Run from repository root with tsx.
import { createConnection } from "node:net";
import { createHash, createPrivateKey, randomUUID, sign } from "node:crypto";
import { join,resolve } from "node:path";
import { readFileSync } from "node:fs";
import { mkdtemp,rm,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { pdfPolicy,validateInput } from "../server/documentProcessing";
const root=resolve(process.argv[2]);
const key=createPrivateKey(readFileSync(join(root,"worker.pem")));
const endpoint="https://rotihai-main-uzjl.onrender.com/api/business-operations/qa-document-scan";
const sha=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const clamDir=join(root,"clamav-1.5.5.win.x64");
function clam(bytes?:Buffer):Promise<string>{
  return new Promise((resolve,reject)=>{
    const socket=createConnection(33310,"127.0.0.1");
    let reply="";
    socket.setTimeout(10000,()=>socket.destroy(Error("timeout")));
    socket.on("error",reject);
    socket.on("connect",()=>{
      if(!bytes){socket.write("zVERSION\0");return;}
      socket.write("zINSTREAM\0");
      for(let i=0;i<bytes.length;i+=65536){
        const chunk=bytes.subarray(i,i+65536),size=Buffer.alloc(4);
        size.writeUInt32BE(chunk.length);socket.write(size);socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on("data",data=>{
      reply+=data.toString();
      if(reply.length>1024)return socket.destroy(Error("invalid response"));
      if(reply.endsWith("\0")){resolve(reply.slice(0,-1));socket.destroy();}
    });
    socket.on("close",()=>reject(Error("closed")));
  });
}
async function engine(){
  const version=(await clam()).split("/");
  if(!/^ClamAV [0-9.]+$/.test(version[0])||!/^\d+$/.test(version[1]))throw Error("ClamAV unavailable");
  const databaseTime=Date.parse(version[2]);
  if(!Number.isFinite(databaseTime)||databaseTime>Date.now()+3600000||Date.now()-databaseTime>72*3600000)
    throw Error("Refresh ClamAV signatures");
  return version.slice(0,2).join("/");
}
async function inspect(bytes:Buffer){
  const dir=await mkdtemp(join(tmpdir(),"rh-qa-pdf-"));
  try{
    const path=join(dir,"file.pdf");
    await writeFile(path,bytes,{mode:0o600,flag:"wx"});
    const exe=join(root,"qpdf-12.4.3-mingw64","bin","qpdf.exe");
    const run=(args:string[])=>promisify(execFile)(exe,[...args,path],{windowsHide:true,timeout:3500,maxBuffer:4194304,encoding:"utf8"});
    await run(["--check"]);
    return pdfPolicy((await run(["--json","--json-stream-data=none"])).stdout);
  }finally{await rm(dir,{recursive:true,force:true});}
}
async function scan(bytes:Buffer,mediaType:string){
  const hash=sha(bytes);
  const info={engine:await engine(),hash};
  validateInput(mediaType==="application/pdf"?"agreement":"menu_readiness",{bytes,mediaType});
  const response=await clam(bytes);
  if(response.endsWith(" FOUND"))return {...info,verdict:"rejected"};
  if(response!=="stream: OK")return {...info,verdict:"unavailable"};
  if(mediaType==="application/pdf"){
    try{return {...info,verdict:"clean",pdf:await inspect(bytes)};}
    catch{return {...info,verdict:"rejected"};}
  }
  return {...info,verdict:"clean"};
}
async function post(action:string,report?:object){
  const body=JSON.stringify({time:Date.now(),nonce:randomUUID(),action,report});
  const signature=sign(null,Buffer.from("rotihai-qa-scan-v1\n"+body),key).toString("base64");
  return fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),body,
    headers:{"content-type":"application/json","x-worker-signature":signature}});
}
async function main(){
  if(process.argv[3]==="--test"){
    for(const role of ["partner","rider"])for(const [name,type] of [[role+".jpg","image/jpeg"],[role+".png","image/png"],[role+".pdf","application/pdf"]]){
      const report=await scan(readFileSync(join(root,name)),type);
      console.log(name,report);
      if(report.verdict!=="clean")throw Error("sample failed");
    }
    return;
  }
  // Daily updates use the official mirror and never accept a stale engine.
  const refresh=setInterval(()=>{
    execFile(join(clamDir,"freshclam.exe"),["--config-file="+join(clamDir,"freshclam.conf")],
      {windowsHide:true,timeout:300000,maxBuffer:4*1024*1024},error=>{
        console.log(new Date().toISOString(),error?"Signature refresh failed":"Signature refresh complete");
      });
  },24*60*60*1000);
  refresh.unref();
  let last=0;
  for(;;){
    try{
      const version=await engine();
      const res=await post("poll");
      if(!res.ok)console.warn("QA polling HTTP",res.status);
      if(res.status===204){
        if(Date.now()-last>300000){console.log(new Date().toISOString(),"Connected",version);last=Date.now();}
        continue;
      }
      const id=res.headers.get("x-job"),type=res.headers.get("content-type")?.split(";")[0];
      const length=Number(res.headers.get("content-length"));
      if(res.status!==200||!id||!type||length<=0||length>5242880)throw Error("No job");
      const bytes=Buffer.from(await res.arrayBuffer());
      if(bytes.length!==length||sha(bytes)!==res.headers.get("x-digest"))throw Error("Invalid job");
      const result=await scan(bytes,type);
      const ack=await post("report",{...result,id});
      console.log(new Date().toISOString(),version,type,result.verdict,ack.status);
    }catch{console.warn(new Date().toISOString(),"Worker unavailable, retrying");await delay(5000);}
  }
}
main().catch(()=>{console.error("Scanner checks failed");process.exitCode=1;});
