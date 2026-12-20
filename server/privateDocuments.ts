import { randomUUID } from "node:crypto";
import { S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand } from "@aws-sdk/client-s3";
import { db,sql } from "@shared/db";
import { validateHostedQa } from "./hostedQaPolicy";
import { digest,openEvidence,sealEvidence } from "./onboardingPrivateData";
import { DocumentError,processDocument,setting,type Upload } from "./documentProcessing";

type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
const bucket="rotihai-qa-private-documents";
export function enabled(){
  const mode=process.env.RH_DOC_PROVIDER;
  if(!mode || mode==="database")return false;
  if(mode!=="r2")throw unavailable();
  return true;
}
export interface PrivateObjects {
  put(key:string,bytes:Buffer):Promise<void>;
  get(key:string):Promise<Buffer>;
  remove(key:string):Promise<void>;
}
const unavailable=()=>new DocumentError("Private document storage is unavailable. Please retry later.",503);
let api:S3Client|undefined;
function client(){
  if(api)return api;
  validateHostedQa(process.env);
  const {RH_DOC_QA_ACCOUNT_ID:account,RH_DOC_QA_ACCESS_KEY_ID:accessKeyId,RH_DOC_QA_SECRET_ACCESS_KEY:secretAccessKey}=process.env;
  if(!account || !/^[a-f0-9]{32}$/.test(account)||!accessKeyId||!secretAccessKey||process.env.RH_DOC_BUCKET!==bucket)throw unavailable();
  return api=new S3Client({region:"auto",endpoint:"https://"+account+".r2.cloudflarestorage.com",forcePathStyle:true,
    credentials:{accessKeyId,secretAccessKey},maxAttempts:2,requestChecksumCalculation:"WHEN_REQUIRED"});
}
function address(key:string){
  if(!/^evidence\/[0-9a-f-]{36}$/.test(key))throw unavailable();
  return {Key:key,Bucket:bucket};
}
const objects:PrivateObjects={
  async put(key,bytes){
    await client().send(new PutObjectCommand({...address(key),ContentType:"application/octet-stream",Body:bytes,IfNoneMatch:"*"}),{abortSignal:AbortSignal.timeout(12000)});
  },
  async get(key){
    const result=await client().send(new GetObjectCommand(address(key)),{abortSignal:AbortSignal.timeout(12000)});
    if(!result.Body||!result.ContentLength||result.ContentLength>5242880)throw unavailable();
    return Buffer.from(await result.Body.transformToByteArray());
  },
  async remove(key){
    await client().send(new DeleteObjectCommand(address(key)),{abortSignal:AbortSignal.timeout(10000)});
  }
};

export async function persistDocument(tx:Tx,record:{id:string;rider_id:string|null},requirement:string,revision:number,
  actor:string,input:Upload,expiry?:string){
  client();
  const id=randomUUID(), key="evidence/"+randomUUID();
  const context="document:"+[record.id,requirement,revision].join(":");
  const result=await processDocument(requirement,input);
  const quota=setting("APPLICATION_MB",50,500)*1048576;
  // Caller holds the application lock. Include every historical version in the quota.
  const stats=(await tx.execute(sql`SELECT coalesce(sum(stored_size),0) AS used,
    bool_or(requirement=${requirement} AND original_hash=${result.originalHash}) AS duplicate
    FROM public.rh_document_objects WHERE case_id=${record.id} AND state='linked'`)).rows[0];
  if(stats.duplicate)throw new DocumentError("This file is already on this section. Check version history before uploading another copy.",409);
  if(Number(stats.used)+result.bytes.length>quota)throw new DocumentError("Application storage limit reached. Contact your administrator.",413);
  const sealed=sealEvidence(result.bytes,context);
  const ciphertext=Buffer.from(sealed.ciphertext,"base64");
  const ref={provider:"r2",key,nonce:sealed.nonce,tag:sealed.tag};
  // Reserve outside the business transaction. A rollback or process crash leaves a recoverable pending row.
  await db.execute(sql`INSERT INTO public.rh_document_objects
    (object_key,case_id,requirement,revision,audience,original_size,stored_size,original_mime,stored_mime,original_hash,stored_hash,cipher_hash,optimization,uploaded_by,expires_on)
    VALUES(${key},${record.id},${requirement},${revision},${record.rider_id?"rider":"partner"},${result.originalSize},${ciphertext.length},
      ${result.originalMime},${result.mediaType},${result.originalHash},${result.storedHash},${digest(ciphertext)},${result.status},${actor},${expiry??null})`);
  const lock=await tx.execute(sql`SELECT object_key FROM public.rh_document_objects WHERE object_key=${key} AND state='pending' FOR UPDATE`);
  if(!lock.rows.length)throw unavailable();
  await objects.put(key,ciphertext);
  if(digest(await objects.get(key))!==digest(ciphertext))throw unavailable();
  await tx.execute(sql`INSERT INTO public.business_onboarding_evidence
    (id,case_id,requirement,revision,media_type,content_digest,sealed_data)
    VALUES(${id},${record.id},${requirement},${revision},${result.mediaType},${result.storedHash},${JSON.stringify(ref)}::jsonb)`);
  if(result.scanReport){
    await tx.execute(sql`UPDATE public.business_onboarding_evidence SET state='clean'
      WHERE id=${id} AND state='quarantined'`);
    await tx.execute(sql`INSERT INTO public.business_onboarding_security_events(case_id,action,actor_id,object_id)
      VALUES (${record.id},'evidence_clean',${"qa-scanner:"+result.scanReport.engine},${id+":"+result.scanReport.reference})`);
  }
  await tx.execute(sql`UPDATE public.rh_document_objects SET state='linked',document_id=${id},uploaded_at=clock_timestamp() WHERE object_key=${key}`);
}

export async function readDocument(ref:unknown,context:string,checksum:string,provider:PrivateObjects=objects){
  const value=ref as ReturnType<typeof sealEvidence> & {provider?:string;key:string};
  const bytes=value.provider==="r2" ? openEvidence({...value,ciphertext:(await provider.get(value.key)).toString("base64")},context)
    : openEvidence(value,context);
  if(digest(bytes)!==checksum)throw unavailable();
  return bytes;
}

export async function storageUsage(tx:Tx){
  const usage=(await tx.execute(sql`SELECT count(*) AS documents,
    coalesce(sum(stored_size),0) AS total,
    coalesce(sum(stored_size) FILTER(WHERE audience='partner'),0) AS partner,
    coalesce(sum(stored_size) FILTER(WHERE audience='rider'),0) AS rider,
    coalesce(sum(original_size-stored_size),0) AS saved
    FROM public.rh_document_objects WHERE state IN ('linked','purge')`)).rows[0];
  const thresholds=(process.env.RH_DOC_WARNINGS??"70,85,95").split(",").map(Number);
  if(thresholds.some(n=>!Number.isFinite(n)||n<=0||n>100))throw unavailable();
  const allowance=10000000000;
  const account=process.env.RH_DOC_ACCOUNT_BYTES;
  const total=account?Math.max(Number(usage.total),Number(account)):Number(usage.total);
  const meters=[{label:"Standard storage snapshot",value:total,limit:allowance},
    {label:"Class A this month",value:process.env.RH_DOC_CLASS_A,limit:1000000},
    {label:"Class B this month",value:process.env.RH_DOC_CLASS_B,limit:10000000}];
  return {...usage,accountSnapshot:!!account,quotaMB:setting("APPLICATION_MB",50,500),
    meters:meters.map(m=>({...m,warning:thresholds.filter(n=>Number(m.value)*100>=n*m.limit).sort((a,b)=>b-a)[0]}))};
}

// Only an explicit retention decision can queue linked objects for removal.
export async function sweep(){
  if(!enabled())return;
  client();
  for(let i=0;i<10;i++){
    const changed=await db.transaction(async tx=>{
      const row=(await tx.execute(sql`SELECT object_key FROM public.rh_document_objects o WHERE
        ((state='pending' AND created_at<now()-interval '24 hours' AND document_id IS NULL)
        OR (state='purge' AND EXISTS(SELECT 1 FROM public.business_onboarding_evidence e WHERE e.id=o.document_id AND e.state='deleted')
         AND NOT EXISTS(SELECT 1 FROM public.business_onboarding_acceptances a WHERE a.case_id=o.case_id)
         AND NOT EXISTS(SELECT 1 FROM public.business_onboarding_retention_holds h WHERE h.case_id=o.case_id)))
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
      if(!row)return false;
      await objects.remove(String(row.object_key));
      await tx.execute(sql`UPDATE public.rh_document_objects SET state='deleted',deleted_at=now() WHERE object_key=${row.object_key}`);
      return true;
    });
    if(!changed)break;
  }
}
