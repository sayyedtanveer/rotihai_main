import {seal,unseal} from "./seal";
import {catalogEnabled,syncOne} from "./catalogWorker";
import type {Reply} from "./journey";
import type {Pool,PoolClient} from "pg";
import {advances,delay,digest,openWindow,retry,statuses,type Event,type Scope} from "./protocol";
import {MockProvider,type Provider,type Result} from "./provider";

export async function transaction<T>(pool:Pool,run:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();
  try {
    await db.query("BEGIN; SET LOCAL search_path = public, pg_catalog; SET LOCAL statement_timeout = '4s'");
    const result=await run(db);
    await db.query("COMMIT");
    return result;
  } catch(error){await db.query("ROLLBACK");throw error;}
  finally{db.release();}
}
export type Runtime={wake?:()=>void;shared?:ReturnType<typeof import("./sharedQa").sharedQaSender>;commerce?:boolean;pilot?:import("./pilot").Pilot;hybridSchema?:boolean;verification?:import("./localProfile").LocalRun;checkoutSchema?:boolean;checkout?:boolean;journey?:boolean;pool:Pool;env:Scope;key:string;allowed:()=>boolean};
const gate=(rt:Runtime)=>`FROM wa_connections c JOIN wa_settings s USING(environment)
 JOIN chefs h ON h.id=c.chef_id WHERE s.environment=$1 AND s.enabled AND c.status='active'
 AND h.is_active AND h.is_verified AND c.provider='${rt.pilot?"meta_qa":"mock"}'
 ${rt.pilot?"AND c.journey_config IS NOT NULL AND c.revoked_at IS NULL":""}
 ${rt.commerce&&rt.pilot&&process.env.DIRECT_EMBEDDED_SIGNUP==="true"?"AND EXISTS(SELECT 1 FROM wa_commerce_profiles x WHERE x.connection_id=c.id AND x.validated_at IS NOT NULL AND NOT x.demo AND (x.expires_at IS NULL OR x.expires_at>now()))":""}
 AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=c.chef_id)`;
export async function accept(rt:Runtime,events:Event[],correlation:string){
  const started=performance.now();
  const hints:Event[]=[];
  const count=await transaction(rt.pool,async db=>{
    let accepted=0;
    for(const e of events){
      const sharedConnection=rt.shared?rt.pilot?.inboundConnection(e):undefined;
      if(rt.shared && !sharedConnection) continue;
      const {rows:[c]}=await db.query((rt.pilot?"SELECT c.id,c.chef_id ":"SELECT c.id ")+gate(rt)+
        " AND business_account_id=$2 AND phone_number_id=$3"+
        (rt.shared?` AND c.id=$4 AND c.shared_qa
          AND EXISTS(SELECT 1 FROM wa_qa_tester_routes r WHERE r.connection_id=c.id AND r.tester_key=$5
            AND r.assigned_at<=$6 FOR SHARE OF r)`:"")+" FOR SHARE OF c,s,h",
        rt.shared?[rt.env,e.account,e.phone,sharedConnection,digest(rt.key,"shared-qa-tester:"+e.sender),e.at]:[rt.env,e.account,e.phone]);
      if(!c || !rt.allowed()) continue;
      if(rt.pilot && (!rt.journey || !rt.pilot.matches(c.id,c.chef_id,e.account,e.phone) ||
        !rt.pilot.owns(c.id,digest(rt.key,c.id+":"+e.sender),e.sender)))continue;
      if(rt.verification&&!rt.verification.fixtures.some(f=>f.connection===c.id&&f.sender===e.sender))continue;
      const message=digest(rt.key,c.id+":"+e.message);
      const sender=digest(rt.key,c.id+":"+e.sender);
      if(rt.shared && statuses.includes(e.kind) && !(await db.query(
        `SELECT 1 FROM wa_messages m JOIN wa_conversations v ON (v.connection_id,v.id)=(m.connection_id,m.conversation_id)
         WHERE m.connection_id=$1 AND m.provider_key=$2 AND v.sender_key=$3 AND m.direction='out'`,
        [c.id,message,sender])).rowCount) continue;
      const key=(statuses.includes(e.kind)?e.kind:"incoming")+":"+message;
      const insert=await db.query(`INSERT INTO wa_inbox_events
        (connection_id,event_key,correlation,kind,sender_key,message_key,occurred_at${rt.journey?",sealed_input":""})
        VALUES($1,$2,$3,$4,$5,$6,$7${rt.journey?",$8":""}) ON CONFLICT(connection_id,event_key) DO NOTHING`,
        [c.id,key,correlation,e.kind,sender,message,e.at,...(rt.journey?[e.input?seal(rt.key,c.id+":"+message,e.input):null]:[])]);
      const command=e.input?.text?.trim().toUpperCase();
      if(insert.rowCount && e.kind==="text" && (command==="STOP" || command==="START")){
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[c.id+":"+sender]);
        const last=await db.query(`SELECT occurred_at FROM wa_audit WHERE connection_id=$1 AND request_hash=$2
          AND action IN ('opt_out','opt_in') ORDER BY occurred_at DESC,id DESC LIMIT 1`,[c.id,sender]);
        if(!last.rowCount || +last.rows[0].occurred_at<=+e.at){
          await db.query(`INSERT INTO wa_audit(actor,connection_id,action,correlation,request_hash,occurred_at)
            VALUES('channel',$1,$2,gen_random_uuid(),$3,$4)`,[c.id,command==="STOP"?"opt_out":"opt_in",sender,e.at]);
          if(command==="STOP")await db.query(`UPDATE wa_conversations SET state='EXPIRED',version=version+1
            WHERE connection_id=$1 AND sender_key=$2 AND state<>'EXPIRED'`,[c.id,sender]);
        }
        await db.query("UPDATE wa_inbox_events SET state='done'"+(rt.journey?",sealed_input=NULL":"")+" WHERE connection_id=$1 AND event_key=$2",[c.id,key]);
      }
      if(insert.rowCount && e.input && rt.shared && !statuses.includes(e.kind) &&
        command!=="STOP" && command!=="START" && hints.length<5 && Date.now()-e.at.getTime()<30000)
        hints.push(e);
      accepted+=insert.rowCount??0;
    }
    return accepted;
  });
  if(count && rt.shared && rt.allowed()){
    if(hints.length)console.info(JSON.stringify({component:"direct",correlation,state:"inbound_committed",
      inboundAt:hints.length===1?+hints[0].at:undefined,acceptMs:Math.round(performance.now()-started)}));
    rt.wake?.();
    for(const event of hints)void rt.pilot?.typing(event);
  }
  return count;
}

export type Inbox={sealed_input?:string;id:string;connection_id:string;sender_key:string;kind:string;message_key:string;
  occurred_at:Date;received_at?:Date;correlation:string;attempts:number};
async function apply(db:PoolClient,e:Inbox,revision:number,measure=false){
  const c=e.connection_id;
  if(statuses.includes(e.kind)){
    const {rows:[m]}=await db.query(`SELECT m.id,m.status,m.correlation,m.kind FROM wa_messages m
      JOIN wa_conversations v ON (v.connection_id,v.id)=(m.connection_id,m.conversation_id)
      WHERE m.connection_id=$1 AND m.provider_key=$2 AND v.sender_key=$3 AND m.direction='out'
      FOR UPDATE OF m`,[c,e.message_key,e.sender_key]);
    if(!m) throw Error("unmatched receipt");
    if(measure && m.kind==="bot" && e.kind==="delivered" && e.received_at){
      // Correlate the provider delivery receipt to our inbound commit log.
      // Meta timestamps have second precision. Do not log sender, content or provider IDs.
      console.info(JSON.stringify({component:"direct",state:"delivery_receipt",correlation:m.correlation,
        deliveredAt:+e.occurred_at,receiptAt:+e.received_at}));
    }
    if(advances(m.status,e.kind)){
      await db.query("UPDATE wa_messages SET status=$2 WHERE id=$1",[m.id,e.kind]);
      if(e.kind==="failed") await db.query("UPDATE wa_outbox SET state='dead',error_code='delivery_failed' WHERE message_id=$1",[m.id]);
    }
    return;
  }
  await db.query(`UPDATE wa_conversations SET state='EXPIRED' WHERE connection_id=$1 AND sender_key=$2
    AND state<>'EXPIRED' AND expires_at<=now()`,[c,e.sender_key]);
  const {rows:[v]}=await db.query(`INSERT INTO wa_conversations(connection_id,sender_key,last_inbound_at,expires_at)
    VALUES($1,$2,$3,$3::timestamptz+interval '24 hours')
    ON CONFLICT(connection_id,sender_key) WHERE state<>'EXPIRED' DO UPDATE SET
      last_inbound_at=greatest(wa_conversations.last_inbound_at,excluded.last_inbound_at),
      expires_at=greatest(wa_conversations.expires_at,excluded.expires_at),
      version=wa_conversations.version+1 RETURNING id,state`,[c,e.sender_key,e.occurred_at]);
  await db.query(`INSERT INTO wa_messages(connection_id,conversation_id,direction,kind,provider_key,status,correlation)
    VALUES($1,$2,'in',$3,$4,'received',$5)`,[c,v.id,e.kind,e.message_key,e.correlation]);
  if(v.state!=="NEW" || e.kind!=="text" || !openWindow(e.occurred_at)) return;
  const {rows:[m]}=await db.query(`INSERT INTO wa_messages(connection_id,conversation_id,direction,kind,status,correlation)
    VALUES($1,$2,'out','welcome','queued',$3) RETURNING id`,[c,v.id,e.correlation]);
  await db.query(`INSERT INTO wa_outbox(connection_id,conversation_id,message_id,intent_key,correlation,settings_revision)
    VALUES($1,$2,$3,$4,$5,$6)`,[c,v.id,m.id,"welcome:"+v.id,e.correlation,revision]);
  await db.query("UPDATE wa_conversations SET state='OPEN' WHERE id=$1",[v.id]);
}

// Scope claims before locking. A new run cannot decrypt a previous run's messages.
export function workerSubjects(rt:Runtime){
  if(rt.pilot)return rt.pilot.subjects;
  return rt.verification?.fixtures.map(f=>f.connection+":"+digest(rt.key,f.connection+":"+f.sender))??null;
}
// Rotate among ready hotels. Database locks and the earlier-event check still
// decide ownership and ordering when several instances run concurrently.
const lastHotel = new WeakMap<Runtime,string>();
export async function consume(rt:Runtime){
  return transaction(rt.pool,async db=>{
    const {rows:[e]}=await db.query<Inbox>(`SELECT i.* FROM wa_inbox_events i JOIN wa_connections c ON c.id=i.connection_id
      WHERE c.environment=$1 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND i.state='pending' AND i.next_attempt_at<=now()
      AND ($2::text[] IS NULL OR i.connection_id::text||':'||i.sender_key=ANY($2))
      AND NOT EXISTS(SELECT 1 FROM wa_inbox_events p WHERE p.connection_id=i.connection_id
        AND p.sender_key=i.sender_key AND p.state='pending' AND p.id<i.id)
      ORDER BY ${rt.commerce?"(i.connection_id <= $3::uuid),i.connection_id,i.next_attempt_at,":""}i.id
      LIMIT 1 FOR UPDATE OF i SKIP LOCKED`,[rt.env,workerSubjects(rt),...(rt.commerce?[lastHotel.get(rt)??null]:[])]);
    if(!e) return false;
    if(rt.commerce) lastHotel.set(rt,e.connection_id);
    await db.query("SAVEPOINT effect");
    try {
      const {rows:[active]}=await db.query("SELECT s.revision,c.chef_id,c.business_account_id,c.phone_number_id "+gate(rt)+" AND c.id=$2 FOR SHARE OF c,s,h",[rt.env,e.connection_id]);
      if(!active || !rt.allowed() || (rt.pilot && !rt.pilot.matches(e.connection_id,active.chef_id,active.business_account_id,active.phone_number_id))){
        await db.query("UPDATE wa_inbox_events SET state='dead',error_code='disabled' WHERE id=$1",[e.id]);
        return true;
      }
      if(!statuses.includes(e.kind)){
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[e.connection_id+":"+e.sender_key]);
        const {rows:[preference]}=await db.query(`SELECT action,occurred_at FROM wa_audit WHERE connection_id=$1
          AND request_hash=$2 AND action IN ('opt_out','opt_in') ORDER BY occurred_at DESC,id DESC LIMIT 1`,[e.connection_id,e.sender_key]);
        if(preference && (preference.action==="opt_out" || +e.occurred_at<+preference.occurred_at)){
          await db.query("UPDATE wa_inbox_events SET state='done'"+(rt.journey?",sealed_input=NULL":"")+" WHERE id=$1",[e.id]);
          return true;
        }
      }
      if(!rt.journey || statuses.includes(e.kind) || !await (await import("./session")).journeyEvent(db,rt,e,active.revision)){
        await apply(db,e,active.revision,!!rt.shared);
      }
      await db.query("UPDATE wa_inbox_events SET state='done',error_code=NULL"+(rt.journey?",sealed_input=NULL":"")+" WHERE id=$1",[e.id]);
    } catch {
      await db.query("ROLLBACK TO SAVEPOINT effect");
      console.warn(JSON.stringify({component:"direct",correlation:e.correlation,state:"processing_failed"}));
      await db.query(`UPDATE wa_inbox_events SET attempts=attempts+1,state=$2,error_code='processing',
        next_attempt_at=now()+$3*interval '1 second' WHERE id=$1`,
        [e.id,retry("transient",e.attempts+1),delay(e.attempts+1)]);
    }
    return true;
  });
}

export async function dispatch(rt:Runtime,provider:Provider=new MockProvider(),onDue?:(ms:number)=>void){
  const started=performance.now();
  const job=await transaction(rt.pool,async db=>{
    const {rows:[o]}=await db.query(`SELECT o.*,v.version AS session_version,v.sender_key,v.last_inbound_at,v.state AS session_state
      ${rt.journey?',v.cart_until,v.quote_until':''}
      FROM wa_outbox o JOIN wa_conversations v ON (v.connection_id,v.id)=(o.connection_id,o.conversation_id)
      JOIN wa_connections c ON c.id=o.connection_id WHERE c.environment=$1
      AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND o.state='pending' AND o.next_attempt_at<=now()
      AND ($2::text[] IS NULL OR v.connection_id::text||':'||v.sender_key=ANY($2))
      ORDER BY ${rt.commerce&&rt.pilot?"coalesce((SELECT x.dispatch_after FROM wa_commerce_profiles x WHERE x.connection_id=c.id),'-infinity'::timestamptz),":""}o.next_attempt_at,o.id LIMIT 1 FOR UPDATE OF o,v SKIP LOCKED`,[rt.env,workerSubjects(rt)]);
    if(!o) return;
    const {rows:[current]}=await db.query("SELECT s.welcome,s.revision,c.phone_number_id,c.chef_id,c.business_account_id "+
      (rt.journey?",c.journey_revision,c.journey_config IS NOT NULL AS configured ":"")+gate(rt)+
      " AND c.id=$2 FOR SHARE OF c,s,h",[rt.env,o.connection_id]);
    if((!rt.checkout && o.intent_key?.startsWith("order:")) || !current || !rt.allowed() ||
       (rt.pilot && !rt.pilot.matches(o.connection_id,current.chef_id,current.business_account_id,current.phone_number_id)) ||
       current.revision!==o.settings_revision ||
       (rt.journey && !o.sealed_reply && current.configured) ||
       (o.sealed_reply && ((o.intent_key.startsWith('bot:') && ((o.cart_until && +o.cart_until<=Date.now()) || (o.quote_until && +o.quote_until<=Date.now()))) || o.reply_revision!==o.session_version || !rt.journey ||
        !current.configured || current.journey_revision!==o.journey_revision)) ||
       (rt.commerce && o.intent_key.startsWith("order:") && (await db.query("SELECT 1 FROM wa_commerce_profiles WHERE connection_id=$1 AND preferences->>'notifications'='false'",[o.connection_id])).rowCount) ||
       o.session_state!=="OPEN" || !openWindow(o.last_inbound_at)){
      await db.query("UPDATE wa_outbox SET state='dead',error_code='policy' WHERE id=$1",[o.id]);
      await db.query("UPDATE wa_messages SET status='suppressed' WHERE id=$1",[o.message_id]);
      return;
    }
    if(rt.commerce && rt.pilot){
      let wait=0;
      if(!await (await import("./dispatchSlots")).reserveDelivery(db,o.connection_id,o.sender_key,o.id,ms=>{wait=ms;}))
        return {deferred:true,wait} as const;
    }
    await db.query("UPDATE wa_outbox SET state='sending',lease_until=now()+interval '60 seconds',attempts=attempts+1 WHERE id=$1",[o.id]);
    const reply=o.sealed_reply?unseal<Reply>(rt.key,o.connection_id+":"+o.intent_key,o.sealed_reply):undefined;
    if(reply?.native||reply?.flow){
      if(!catalogEnabled(rt)||!(await db.query(`SELECT 1 FROM wa_catalog_bindings WHERE connection_id=$1
        AND enabled AND showcase AND result='synced' AND synced_at>now()-interval '4 minutes'
        AND catalog=$2 AND phone=$3 AND waba=$4 AND chef_id=$5 AND ($6::text IS NULL OR address_flow=$6)`,
        [o.connection_id,reply.native?.catalog??reply.flow?.catalog,current.phone_number_id,current.business_account_id,current.chef_id,reply.flow?.id??null])).rowCount){
        await db.query("UPDATE wa_outbox SET state='dead',error_code='policy' WHERE id=$1",[o.id]);
        await db.query("UPDATE wa_messages SET status='suppressed' WHERE id=$1",[o.message_id]);
        return;
      }
    }
    return {...o,...current,reply};
  });
  if(!job) return false;
  if(job.deferred){if(job.wait>0)onDue?.(job.wait);return true;}
  const sending=performance.now();
  let result:Result;
  try {
    const recipient=rt.pilot?rt.pilot.recipient(job.connection_id,job.sender_key):"subject:"+job.sender_key;
    const choice=job.intent_key.startsWith("order:")?job.reply?.notification:undefined;
    const template=rt.pilot && choice?(rt.pilot.approvedTemplate(job.connection_id,choice.stage,choice.locale) ??
      (choice.stage==="pending"?rt.pilot.approvedTemplate(job.connection_id,"confirmation",choice.locale):undefined)):undefined;
    result=recipient && rt.allowed() && openWindow(job.last_inbound_at) ? await (rt.pilot?.provider??provider).send({
      phoneId:job.phone_number_id,recipient,template,body:job.reply?.body??job.welcome,reply:job.reply,intent:job.intent_key
    }):{kind:"permanent"};
  } catch {result={kind:"uncertain"};}
  const providerMs=Math.round(performance.now()-sending);
  const state=result.kind==="sent"?"sent":retry(result.kind,job.attempts+1);
  const key=result.kind==="sent"?digest(rt.key,job.connection_id+":"+result.id):null;
  await transaction(rt.pool,async db=>{
    const updated=await db.query(`UPDATE wa_outbox SET state=$2,error_code=$3,lease_until=NULL,
      next_attempt_at=now()+$4*interval '1 second' WHERE id=$1 AND state='sending' AND attempts=$5`,
      [job.id,state,key?null:result.kind,delay(job.attempts+1),job.attempts+1]);
    if(updated.rowCount) await db.query("UPDATE wa_messages SET provider_key=$2,status=$3 WHERE id=$1",
      [job.message_id,key,state==="pending"?"queued":state]);
  });
  console.info(JSON.stringify({component:"direct",correlation:job.correlation,state,
    ...(rt.shared?{claimMs:Math.round(sending-started),providerMs}:{})}));
  return true;
}

export function startWorker(rt:Runtime){
  let syncing=false;
  let busy=false,lastSweep=0;
  let requested=false;
  const deadlines=new Set<number>();
  function schedule(ms:number){
    if(!rt.shared||!Number.isFinite(ms)||ms<=0||ms>60000||deadlines.size>=32)return;
    const at=Math.ceil((Date.now()+ms)/25)*25;
    if(deadlines.has(at))return;
    deadlines.add(at);
    setTimeout(()=>{deadlines.delete(at);rt.wake?.();},Math.max(1,at-Date.now())).unref();
  }
  const drain=async()=>{
    for(let i=0;i<20;i++){
      const inbound=await consume(rt);
      if(!await dispatch(rt,undefined,schedule) && !inbound)break;
    }
  };
  const run=async()=>{
    if(busy || !rt.allowed()) return;
    busy=true;
    try {
      if(rt.shared)await rt.shared.refresh();
      // Process a queued chat before housekeeping. The claim still enforces
      // recipient slots, assignment, consent and current conversation version.
      if(rt.shared)await drain();
      if(Date.now()-lastSweep>30000){
        lastSweep=Date.now();
        if(!syncing && catalogEnabled(rt)){
          syncing=true;
          void syncOne(rt).catch(()=>console.warn("Direct catalog sync unavailable")).finally(()=>{syncing=false;});
        }
        await transaction(rt.pool,async db=>{
          const check=await db.query("UPDATE wa_settings SET heartbeat=now() WHERE environment=$1",[rt.env]);
          if(!check.rowCount) throw Error();
          // Retention and stale-lease recovery span hotels and belong to the normal worker.
          if(rt.verification)return;
          await db.query(`WITH stale AS (UPDATE wa_outbox SET state='uncertain',error_code='lease'
            WHERE state='sending' AND lease_until<now() RETURNING message_id)
            UPDATE wa_messages SET status='uncertain' WHERE id IN(SELECT message_id FROM stale)`);
          await db.query("UPDATE wa_conversations SET state='EXPIRED' WHERE state<>'EXPIRED' AND expires_at<=now()");
          if(rt.checkoutSchema)await db.query("DELETE FROM wa_checkouts WHERE order_id IS NULL AND expires_at<now()-interval '1 day'");
          if(rt.journey){
            await db.query(`UPDATE wa_conversations SET sealed_session=NULL,cart_units=0,quote_ref=NULL,quote_until=NULL,
              journey_state='SESSION_EXPIRED',assigned_partner=NULL WHERE sealed_session IS NOT NULL
              AND (state='EXPIRED' OR (cart_until<=now() AND journey_state<>'HUMAN_HANDOVER'))`);
            await db.query("UPDATE wa_outbox SET sealed_reply=NULL WHERE sealed_reply IS NOT NULL AND state IN ('sent','uncertain') AND created_at<now()-interval '24 hours'");
          }
          await db.query("DELETE FROM wa_inbox_events WHERE received_at<now()-interval '8 days' AND state<>'pending'");
          await db.query("DELETE FROM wa_outbox WHERE created_at<now()-interval '8 days' AND state IN ('sent','dead')");
          await db.query(`DELETE FROM wa_messages m WHERE created_at<now()-interval '8 days'
            AND NOT EXISTS(SELECT 1 FROM wa_outbox o WHERE o.message_id=m.id)`);
          await db.query(`DELETE FROM wa_conversations v WHERE expires_at<now()-interval '8 days'
            ${rt.checkoutSchema?"AND NOT EXISTS(SELECT 1 FROM wa_checkouts w WHERE w.conversation_id=v.id)":""}
            AND NOT EXISTS(SELECT 1 FROM wa_messages m WHERE m.conversation_id=v.id)`);
        });
      }
      if(rt.checkout){
        try{await (await import("./checkout")).projectNotice(rt);}
        catch{console.warn(JSON.stringify({component:"direct",state:"notice_unavailable"}));}
      }
      if(!rt.shared)await drain();
    } catch {console.warn(JSON.stringify({component:"direct",state:"worker_unavailable"}));}
    finally{
      busy=false;
      if(requested){requested=false;setImmediate(run);}
    }
  };
  const timer=setInterval(run,1500);
  if(rt.shared)rt.wake=()=>{
    if(busy)requested=true;
    else void run();
  };
  timer.unref();
  return timer;
}
