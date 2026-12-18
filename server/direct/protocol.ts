import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export type Scope="qa"|"local";
export function scope(env:NodeJS.ProcessEnv):Scope|undefined {
  // server/env has already verified the project and startup profile
  if(env.RENDER==="true" || Object.hasOwn(env,"ROTIHAI_HOSTED_QA"))
    return env.ROTIHAI_HOSTED_QA==="true" && env.RENDER_GIT_BRANCH==="qa" ? "qa":undefined;
  if(env.NODE_ENV!=="development" || env.ROTIHAI_LOCAL_QA_MODE!=="acceptance") return;
  try {
    const url=new URL(env.DATABASE_URL!);
    if(url.hostname==="127.0.0.1" && url.pathname==="/rotihai" && url.port==="5432") return "local";
  } catch {return;}
}
export const digest=(key:string,value:string)=>createHmac("sha256",key).update(value).digest("hex");
export function equal(a:unknown,b:string){
  return typeof a==="string" && !!b && Buffer.byteLength(a)===Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
export const signature=(raw:Buffer,header:unknown,key:string)=>
  equal(header,"sha256="+createHmac("sha256",key).update(raw).digest("hex"));
export const synthetic=z.string().regex(/^test-[a-z0-9-]{1,48}$/);
const id=z.string().regex(/^[a-zA-Z0-9_.+=/-]{1,256}$/);
const base=z.object({id,timestamp:z.string().regex(/^\d{10}$/)});
const change=z.object({metadata:z.object({phone_number_id:id}),
  messages:z.array(base.extend({from:synthetic,type:id})).max(100).default([]),
  statuses:z.array(base.extend({recipient_id:synthetic,status:id})).max(100).default([])});
const envelope=z.object({object:z.literal("whatsapp_business_account"),entry:z.array(z.object({
  id, changes:z.array(z.object({field:id,value:z.unknown()})).max(100)
})).min(1).max(100)});
export const statuses=["sent","delivered","read","failed"];
export type Event={account:string;phone:string;sender:string;kind:string;message:string;at:Date};
export function decode(raw:Buffer,now=Date.now()){
  const events:Event[]=[];
  let ignored=0;
  for(const entry of envelope.parse(JSON.parse(raw.toString("utf8"))).entry) for(const c of entry.changes){
    if(c.field!=="messages"){ignored++;continue;}
    const value=change.parse(c.value);
    for(const row of [...value.messages,...value.statuses]){
      const at=new Date(Number(row.timestamp)*1000);
      if(+at>now || +at<now-7*86400000){ignored++;continue;}
      if("status" in row && !statuses.includes(row.status)){ignored++;continue;}
      events.push({account:entry.id,phone:value.metadata.phone_number_id,
        sender:"from" in row?row.from:row.recipient_id,message:row.id,at,
        kind:"status" in row?row.status:row.type==="text"?"text":"unsupported"});
      if(events.length>100) throw Error();
    }
  }
  return {events,ignored};
}
export const openWindow=(at:Date,now=Date.now())=>+at<=now && now-+at<86400000;
export function advances(old:string,next:string){
  return old==="sent" && ["delivered","read","failed"].includes(next) ||
    old==="delivered" && next==="read";
}
export function retry(kind:string,attempt:number){
  if(kind==="uncertain") return "uncertain";
  return kind==="transient" && attempt<5?"pending":"dead";
}
export function delay(attempt:number){
  return Math.min(300,2**attempt)+Math.floor(Math.random()*3);
}
