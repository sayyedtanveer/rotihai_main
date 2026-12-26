import {seal,unseal} from "./seal";
import {digest,equal} from "./protocol";
import type {Session} from "./journey";
import type {Runtime} from "./store";
import type {PoolClient} from "pg";

// A link can be forwarded. Only an opaque OTP destination may leave the server.
export function resolveDestination(rt:Runtime,value:unknown){
  if(rt.env!=="qa"||!rt.shared||!rt.allowed()||!rt.pilot||typeof value!=="string"||value.length>700)return;
  try{
    const d=unseal<{connection:string;senderKey:string;expires:number}>(rt.key,"qa-menu-destination",value);
    if(!Number.isFinite(d.expires)||d.expires<=Date.now())return;
    const phone=rt.pilot.recipient(d.connection,d.senderKey);
    if(phone && /^91[6-9]\d{9}$/.test(phone))return phone.slice(2);
  }catch{return;}
}
export function issueEntry(key:string,chef:string,connection:string,id:string,s:Session,now:number){
  const token=seal(key,"qa-web:"+chef,{connection,id,expires:now+10*60000});
  s.webProof=digest(key,"web:"+token);
  delete s.browserLogin;
  return token;
}

export async function redeemEntry(db:PoolClient,rt:Runtime,chef:string,token:string,verifiedPhone?:string){
  if(rt.env!=="qa"||!rt.shared||!rt.allowed()||!rt.pilot)return;
  let proof:{connection:string;id:string;expires:number};
  try{proof=unseal(rt.key,"qa-web:"+chef,token);}catch{return;}
  const {connection,id,expires}=proof;
  if(!Number.isFinite(expires)||expires<=Date.now())return;
  const context=await lockEntry(db,rt,chef,connection,id,expires-600000);
  if(!context)return;
  const {s,scope,row,sender}=context;
  if(!equal(s.webProof,digest(rt.key,"web:"+token))||s.until<=Date.now()||expires<=Date.now())return;
  delete s.webProof;
  delete s.browserLogin;
  const hint=!verifiedPhone && /^91[6-9]\d{9}$/.test(sender) ? {
    suffix:sender.slice(-4),
    destination:seal(rt.key,"qa-menu-destination",{connection,id,chef,issued:expires-600000,senderKey:row.sender_key,expires:Date.now()+600000})
  }:undefined;
  if(hint)s.browserLogin={binding:digest(rt.key,hint.destination),until:Date.now()+600000,state:"ready"};
  await db.query("UPDATE wa_conversations SET sealed_session=$2 WHERE id=$1",[id,seal(rt.key,scope,s)]);
  return {language:s.lang,account:verifiedPhone?(rt.pilot.owns(connection,row.sender_key,verifiedPhone)?"matching":"different"):"guest",...hint};
}

export async function lockEntry(db:PoolClient,rt:Runtime,chef:string,connection:string,id:string,issued:number){
  if(rt.env!=="qa"||!rt.shared||!rt.allowed()||!rt.pilot)return;
  const {rows:[row]}=await db.query(`SELECT v.sender_key,v.sealed_session,v.version,v.journey_revision,s.revision,c.phone_number_id,c.business_account_id
    FROM wa_conversations v JOIN wa_connections c ON c.id=v.connection_id
    JOIN wa_settings s ON s.environment=c.environment JOIN chefs h ON h.id=c.chef_id
    WHERE v.id=$1 AND c.id=$2 AND c.chef_id=$3 AND c.environment='qa' AND c.provider='meta_qa'
    AND c.shared_qa AND c.status='active' AND c.revoked_at IS NULL AND s.enabled AND h.is_active AND h.is_verified
    AND v.state='OPEN' AND v.expires_at>now() AND v.journey_revision=c.journey_revision
    AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=c.chef_id) FOR UPDATE OF v`,[id,connection,chef]);
  if(!row?.sealed_session||!rt.pilot.matches(connection,chef,row.business_account_id,row.phone_number_id))return;
  const sender=rt.pilot.recipient(connection,row.sender_key);
  if(!sender)return;
  const route=await db.query("SELECT 1 FROM wa_qa_tester_routes WHERE connection_id=$1 AND tester_key=$2 AND assigned_at<=to_timestamp($3) FOR SHARE",
    [connection,digest(rt.key,"shared-qa-tester:"+sender),issued/1000]);
  if(!route.rowCount)return;
  const scope=connection+":"+id;
  const s=unseal<Session>(rt.key,scope,row.sealed_session);
  return {s,scope,row,sender};
}
