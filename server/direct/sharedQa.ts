import {z} from "zod";
import type {Pool,PoolClient} from "pg";
import {createPilot} from "./pilot";
import {digest,scope} from "./protocol";
import {qaRecipientAllowed} from "../hostedQaPolicy";

const metaId=z.string().regex(/^[1-9]\d{4,23}$/);
const configSchema=z.object({
  account:metaId, displayNumber:z.string().regex(/^\+[1-9]\d{6,14}$/)
}).strict();

export function sharedQaSender(pool:Pool,key:string,env:NodeJS.ProcessEnv,transport:typeof fetch){
  if(scope(env)!=="qa" || env.DIRECT_META_QA!=="true") throw Error("Shared sender is restricted to hosted QA");
  const {account,displayNumber}=configSchema.parse(JSON.parse(env.DIRECT_META_SHARED_QA_SENDER??""));
  const phone=metaId.parse(env.WHATSAPP_PHONE_NUMBER_ID);
  const approved=(number:string)=>qaRecipientAllowed("phone",number,env);
  const testers=[...new Set((env.ROTIHAI_QA_TEST_PHONES??"").split(",").map(p=>p.trim()))]
    .filter(p=>/^[6-9]\d{9}$/.test(p)&&approved(p))
    .map(p=>({key:digest(key,"shared-qa-tester:91"+p),number:"91"+p,ending:p.slice(-4)}));
  if(!testers.length || testers.length>5) throw Error("Shared sender requires one to five approved QA testers");

  const pilotEnv={...env,DIRECT_META_VERSION:"v25.0",DIRECT_META_ROUTES:"[]"};
  let source=pilotEnv.DIRECT_META_ROUTES;
  let pilot=createPilot(pilotEnv,key,transport,approved,true);
  let assignments=new Map<string,string>();
  let checkedAt=0;
  let pending:Promise<void>|undefined;

  async function refresh(force=false){
    if(pending) return pending;
    if(!force && Date.now()-checkedAt<2000) return;
    pending=(async()=>{
      const {rows}=await pool.query<{id:string;chef_id:string;tester_key:string}>(`
        SELECT c.id,c.chef_id,r.tester_key FROM wa_qa_tester_routes r
        JOIN wa_connections c ON c.id=r.connection_id
        WHERE c.environment='qa' AND c.provider='meta_qa' AND c.shared_qa
          AND c.business_account_id=$1 AND c.phone_number_id=$2
        ORDER BY c.id,r.tester_key`,[account,phone]);
      const routes=new Map<string,{connection:string;hotel:string;account:string;phone:string;displayNumber:string;tokenRef:string;recipients:string[]}>();
      const nextAssignments=new Map<string,string>();
      for(const row of rows){
        const tester=testers.find(t=>t.key===row.tester_key);
        if(!tester) continue;
        const route=routes.get(row.id)??{connection:row.id,hotel:row.chef_id,account,phone,displayNumber,tokenRef:"WHATSAPP_API_TOKEN",recipients:[]};
        route.recipients.push(tester.number);
        routes.set(row.id,route);
        nextAssignments.set(row.tester_key,row.id);
      }
      const next=JSON.stringify([...routes.values()]);
      if(next!==source){
        pilot=createPilot({...pilotEnv,DIRECT_META_ROUTES:next},key,transport,approved,true);
        source=next;
      }
      assignments=nextAssignments;
      checkedAt=Date.now();
    })();
    try {await pending;} finally {pending=undefined;}
  }

  async function assign(db:PoolClient,chef:string,testerKey:string){
    const tester=testers.find(t=>t.key===testerKey);
    if(!tester) return;
    const {rows:[prior]}=await db.query(`SELECT r.connection_id,c.chef_id,c.status
      FROM wa_qa_tester_routes r JOIN wa_connections c ON c.id=r.connection_id
      WHERE r.tester_key=$1 FOR UPDATE OF r,c`,[testerKey]);
    if(prior?.chef_id===chef && prior.status!=="revoked")return {id:prior.connection_id,created:false,replacedMock:false};
    if(prior){
      if(!["paused","revoked"].includes(prior.status)) return;
      const sender=digest(key,prior.connection_id+":"+tester.number);
      const {rows:[state]}=await db.query(`SELECT (
        EXISTS(SELECT 1 FROM wa_conversations v WHERE v.connection_id=$1 AND v.sender_key=$2
          AND v.state<>'EXPIRED' AND v.expires_at>now())
        OR EXISTS(SELECT 1 FROM wa_inbox_events i WHERE i.connection_id=$1 AND i.sender_key=$2 AND i.state='pending')
        OR EXISTS(SELECT 1 FROM wa_outbox o JOIN wa_conversations v ON v.id=o.conversation_id AND v.connection_id=o.connection_id
          WHERE o.connection_id=$1 AND v.sender_key=$2 AND o.state IN ('pending','sending','uncertain'))
        OR EXISTS(SELECT 1 FROM wa_checkouts w JOIN wa_conversations v ON v.id=w.conversation_id AND v.connection_id=w.connection_id
          WHERE w.connection_id=$1 AND v.sender_key=$2 AND w.order_id IS NOT NULL)) AS busy`,[prior.connection_id,sender]);
      if(state.busy) return;
    }
    const {rows:[hotel]}=await db.query(`SELECT h.id FROM chefs h WHERE h.id=$1 AND h.is_active AND h.is_verified
      AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=h.id) FOR SHARE`,[chef]);
    if(!hotel) return;
    const {rows:[existing]}=await db.query(`SELECT id,provider,shared_qa,business_account_id,phone_number_id
      FROM wa_connections WHERE environment='qa' AND chef_id=$1 AND status<>'revoked' FOR UPDATE`,[chef]);
    let id:string|undefined=existing?.id;
    if(existing && !existing.shared_qa){
      if(existing.provider!=="mock") return;
      const safe=await db.query(`UPDATE wa_connections SET status='revoked',revoked_at=now(),revision=revision+1
        WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM wa_checkouts w WHERE w.connection_id=$1 AND w.order_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM wa_outbox o WHERE o.connection_id=$1 AND o.state IN ('pending','sending'))
        RETURNING id`,[id]);
      if(!safe.rowCount) return;
      id=undefined;
    } else if(existing && (existing.business_account_id!==account || existing.phone_number_id!==phone)) return;
    const created=!id;
    if(!id){
      const {rows:[row]}=await db.query(`INSERT INTO wa_connections(environment,provider,chef_id,business_account_id,phone_number_id,shared_qa)
        VALUES('qa','meta_qa',$1,$2,$3,true) RETURNING id`,[chef,account,phone]);
      id=row.id;
    }
    await db.query(`INSERT INTO wa_qa_tester_routes(tester_key,connection_id) VALUES($1,$2)
      ON CONFLICT (tester_key) DO UPDATE SET connection_id=excluded.connection_id,assigned_at=now()`,[testerKey,id]);
    return {id,created,replacedMock:existing?.provider==="mock"};
  }

  return {
    refresh,assign,displayNumber,
    get pilot(){return pilot;},
    testers:()=>testers.map(({key,ending})=>({key,ending,connection:assignments.get(key)??null}))
  };
}
