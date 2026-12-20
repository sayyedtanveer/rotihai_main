import type { Express, Response } from "express";
import { createPublicKey, randomUUID, verify } from "node:crypto";
import { z } from "zod";
import { validateHostedQa } from "./hostedQaPolicy";
import { digest } from "./onboardingPrivateData";

const base="/api/business-operations/qa-document-scan";
const verdict=z.object({
  id:z.string().uuid(), hash:z.string().regex(/^[a-f0-9]{64}$/),
  engine:z.string().regex(/^ClamAV [0-9.]+\/\d+$/),
  verdict:z.enum(["clean","rejected","unavailable"]),
  pdf:z.object({pages:z.number().int().positive().max(50),signed:z.boolean()}).strict().optional()
}).strict();
type Report=z.infer<typeof verdict>;
type Job={id:string; hash:string; mime:string; bytes:Buffer; delivered:boolean; settle:(report?:Report)=>void};
let pending:Job|undefined, waiting:Response|undefined;
const seen=new Map<string,number>();
export function workerConfigured(){return !!process.env.RH_DOC_QA_WORKER_PUBLIC_KEY;}
function verifyEnvironment(){
  validateHostedQa(process.env);
  if(process.env.RENDER!=="true" || process.env.NODE_ENV!=="production" ||
    process.env.RH_DOC_PROVIDER!=="r2" || process.env.RH_DOC_BUCKET!=="rotihai-qa-private-documents" ||
    !workerConfigured())throw Error("QA scanner unavailable");
}
export function validWorkerSignature(publicKey:string, body:unknown, signature:string){
  try{
    const key=createPublicKey({key:Buffer.from(publicKey,"base64"),type:"spki",format:"der"});
    return key.asymmetricKeyType==="ed25519" && verify(null,Buffer.from("rotihai-qa-scan-v1\n"+JSON.stringify(body)),key,Buffer.from(signature,"base64"));
  }catch{return false;}
}
function deliver(){
  if(!waiting||!pending||pending.delivered)return;
  const res=waiting;
  waiting=undefined;
  pending.delivered=true;
  res.set({"X-Job":pending.id,"X-Digest":pending.hash,"Content-Type":pending.mime,
    "Content-Disposition":"attachment","X-Content-Type-Options":"nosniff"}).send(pending.bytes);
}
export function requestScan(bytes:Buffer,mime:string):Promise<Report|undefined>{
  verifyEnvironment();
  if(pending)return Promise.resolve(undefined);
  return new Promise(resolve=>{
    const id=randomUUID();
    const timeout=setTimeout(()=>finish(),18000);
    function finish(report?:Report){
      clearTimeout(timeout);
      if(pending?.id===id)pending=undefined;
      resolve(report);
    }
    pending={id,bytes,mime,hash:digest(bytes),delivered:false,settle:finish};
    deliver();
  });
}
export function registerQaScanner(app:Express){
  if(!workerConfigured())return;
  verifyEnvironment();
  app.post(base,(req,res)=>{
    res.set("Cache-Control","private, no-store");
    const body=req.body;
    const now=Date.now();
    if(req.headers.origin || !Number.isSafeInteger(body?.time)||Math.abs(body.time-now)>60000 ||
      !z.string().uuid().safeParse(body.nonce).success || seen.has(body.nonce) ||
      !validWorkerSignature(process.env.RH_DOC_QA_WORKER_PUBLIC_KEY!,body,req.get("x-worker-signature")??""))
      return res.sendStatus(403);
    for(const [nonce,until] of seen)if(until<now)seen.delete(nonce);
    if(seen.size>=240)return res.sendStatus(429);
    seen.set(body.nonce,now+125000);
    if(body.action==="report"){
      const result=verdict.safeParse(body.report);
      if(!result.success||!pending?.delivered||pending.id!==result.data.id||pending.hash!==result.data.hash||
        (result.data.verdict==="clean" && (pending.mime==="application/pdf")!==!!result.data.pdf))return res.sendStatus(409);
      pending.settle(result.data);
      return res.sendStatus(204);
    }
    if(body.action!=="poll"||waiting)return res.sendStatus(409);
    waiting=res;
    const timer=setTimeout(()=>{if(waiting===res){waiting=undefined;res.sendStatus(204);}},20000);
    res.once("close",()=>{clearTimeout(timer);if(waiting===res)waiting=undefined;});
    deliver();
  });
}
