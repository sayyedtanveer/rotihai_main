import type {PoolClient} from "pg";
import {month,plan} from "./meter";

export function directIndia(effective=month()) {
  return plan.parse({name:"Direct India",status:"simulation",effective,frequency:"monthly",
    trialDays:0,base:0,allowance:0,perOrder:500,perMessage:0,metaCost:"actual",
    overage:"charge",features:["ordering","support","analytics","qr"]});
}

// Append-only decisions. Never rewrite an existing hotel's version when editing the default.
export async function defaultState(db:PoolClient,env:string){
  const {rows:[row]}=await db.query(
    "SELECT after_state,correlation FROM wa_audit WHERE action=$1 AND connection_id IS NULL ORDER BY id DESC LIMIT 1",
    ["direct_default_india_"+env]);
  return {enabled:row?.after_state==="india_v1",revision:row?.correlation??null};
}

export async function assignDefault(db:PoolClient,env:string,id:string,actor:string){
  await db.query("SELECT 1 FROM wa_settings WHERE environment=$1 FOR UPDATE",[env]);
  if(!(await defaultState(db,env)).enabled)return;
  const terms=directIndia();
  await db.query("INSERT INTO wa_plan_versions(connection_id,terms,effective_at,actor) VALUES($1,$2,$3,$4)",
    [id,terms,terms.effective+"-01T00:00:00Z",actor]);
}
