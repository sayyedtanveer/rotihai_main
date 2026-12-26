import {randomUUID,randomInt} from "node:crypto";
import type {PoolClient} from "pg";
import type {Runtime} from "./store";
import type {Session,Reply} from "./journey";
import {digest,equal} from "./protocol";
import {seal,unseal} from "./seal";
import {lockEntry,resolveDestination} from "./webEntry";

export function decideLogin(s:Session,token:string){
  const auth=s.browserLogin;
  if(!auth?.button || auth.state!=="waiting" || Date.now()>=auth.until || s.until<=Date.now())return false;
  if(equal(token,"login.y."+auth.button))auth.state="approved";
  else if(equal(token,"login.n."+auth.button))auth.state="denied";
  else return false;
  delete auth.button;
  return true;
}

export async function browserStep(db:PoolClient,rt:Runtime,destination:string,action:"request"|"poll"|"cancel",
  eligible:(phone:string)=>boolean){
  const phone=resolveDestination(rt,destination);
  if(!phone || !eligible(phone))return;
  const {connection,id,chef,issued,senderKey}=unseal<{connection:string;id:string;chef:string;issued:number;senderKey:string}>(
    rt.key,"qa-menu-destination",destination);
  if(!id||!chef||!Number.isFinite(issued))return;
  const ctx=await lockEntry(db,rt,chef,connection,id,issued);
  if(!ctx || ctx.row.sender_key!==senderKey || ctx.sender!=="91"+phone)return;
  const {s,scope,row}=ctx;
  const auth=s.browserLogin;
  if(!auth || !equal(auth.binding,digest(rt.key,destination)) || Math.min(s.until,auth.until)<=Date.now())return;
  let result:{state:string;match?:number;phone?:string};
  if(action==="cancel" || auth.state==="denied"){
    delete s.browserLogin;
    result={state:"denied"};
  }else if(action==="request" && auth.state==="ready"){
    auth.state="waiting";
    auth.until=Math.min(auth.until,Date.now()+120000);
    auth.button=randomUUID();
    const match=randomInt(100,1000);
    const reply:Reply={body:"RotiHai QA sign-in · "+match+"\nApprove only if your own menu screen shows "+match+
      ". This gives that browser access to your account and saved addresses. Return to the same browser after approval. Expires in 2 minutes.",
      label:"Sign in",choices:[{id:"login.y."+auth.button,title:"Yes, it's me"},{id:"login.n."+auth.button,title:"Not me"}]};
    const {enqueue}=await import("./session");
    await enqueue(db,rt,connection,id,row.version,row.journey_revision,row.revision,randomUUID(),reply,"bot",":login");
    result={state:"waiting",match};
  }else if(action==="poll" && auth.state==="approved"){
    delete s.browserLogin;
    result={state:"approved",phone};
  }else if(action==="poll" && auth.state==="waiting")return {state:"waiting"};
  else return;
  await db.query("UPDATE wa_conversations SET sealed_session=$2 WHERE id=$1",[id,seal(rt.key,scope,s)]);
  return result;
}
