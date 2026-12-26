import {seal,unseal} from "./seal";
import {digest,equal} from "./protocol";
import type {Session} from "./journey";
import type {Runtime} from "./store";
import type {PoolClient} from "pg";

// This proof only compares an independently verified browser identity.
// No login, phone prefill, customer lookup by unverified phone, or address access.
export function issueEntry(key:string,chef:string,connection:string,id:string,s:Session,now:number){
  const token=seal(key,"qa-web:"+chef,{connection,id,expires:now+10*60000});
  s.webProof=digest(key,"web:"+token);
  return token;
}

export async function redeemEntry(db:PoolClient,rt:Runtime,chef:string,token:string,verifiedPhone?:string){
  if(rt.env!=="qa"||!rt.shared||!rt.allowed()||!rt.pilot)return;
  let proof:{connection:string;id:string;expires:number};
  try{proof=unseal(rt.key,"qa-web:"+chef,token);}catch{return;}
  const {connection,id,expires}=proof;
  if(!Number.isFinite(expires)||expires<=Date.now())return;
  const {rows:[row]}=await db.query(`SELECT v.sender_key,v.sealed_session,c.phone_number_id,c.business_account_id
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
    [connection,digest(rt.key,"shared-qa-tester:"+sender),(expires-600000)/1000]);
  if(!route.rowCount)return;
  const scope=connection+":"+id;
  const s=unseal<Session>(rt.key,scope,row.sealed_session);
  if(!equal(s.webProof,digest(rt.key,"web:"+token))||s.until<=Date.now()||expires<=Date.now())return;
  delete s.webProof;
  await db.query("UPDATE wa_conversations SET sealed_session=$2 WHERE id=$1",[id,seal(rt.key,scope,s)]);
  return {language:s.lang,account:verifiedPhone?(rt.pilot.owns(connection,row.sender_key,verifiedPhone)?"matching":"different"):"guest"};
}
