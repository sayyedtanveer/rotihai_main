import type {PoolClient} from "pg";
import type {Runtime,Inbox} from "./store";
import {advance,wantsBot,configSchema,type Session,type Input,type Reply} from "./journey";
import {seal,unseal} from "./seal";
import {issueEntry} from "./webEntry";
import {storefrontPath} from "../../shared/storefront";
import {digest,openWindow} from "./protocol";

export async function journeyEvent(db:PoolClient,rt:Runtime,e:Inbox,revision:number){
  const c=e.connection_id;
  const {rows:[link]}=await db.query("SELECT chef_id,journey_config,journey_revision FROM wa_connections WHERE id=$1",[c]);
  if(!link.journey_config)return false;
  const cfg=configSchema.parse(link.journey_config);
  if(rt.commerce){
    const profile=await db.query("SELECT preferences FROM wa_commerce_profiles WHERE connection_id=$1",[c]);
    Object.assign(cfg,(await import("./schedule")).schedule(cfg,profile.rows[0]?.preferences));
  }
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[c+":"+e.sender_key]);
  const {rows:[old]}=await db.query(`SELECT * FROM wa_conversations WHERE connection_id=$1
    AND sender_key=$2 AND state<>'EXPIRED' FOR UPDATE`,[c,e.sender_key]);
  if(!openWindow(e.occurred_at) || (old && +old.last_inbound_at>+e.occurred_at))return true;
  if(old && (await db.query("SELECT 1 FROM wa_outbox WHERE conversation_id=$1 AND state='sending'",[old.id])).rowCount)
    throw Error("Dispatch in progress");
  if(old && +old.expires_at<=Date.now()){
    await db.query("UPDATE wa_conversations SET state='EXPIRED',assigned_partner=NULL,sealed_session=NULL WHERE id=$1",[old.id]);
  }
  const {rows:[v]}=await db.query(`INSERT INTO wa_conversations(connection_id,sender_key,last_inbound_at,expires_at)
    VALUES($1,$2,$3,$3::timestamptz+interval '24 hours')
    ON CONFLICT(connection_id,sender_key) WHERE state<>'EXPIRED' DO UPDATE SET
    last_inbound_at=excluded.last_inbound_at,expires_at=excluded.expires_at,version=wa_conversations.version+1 RETURNING *`,
    [c,e.sender_key,e.occurred_at]);
  await db.query(`INSERT INTO wa_messages(connection_id,conversation_id,direction,kind,provider_key,status,correlation)
    VALUES($1,$2,'in',$3,$4,'received',$5)`,[c,v.id,e.kind,e.message_key,e.correlation]);

  const scope=c+":"+v.id;
  const input=e.sealed_input?unseal<Input>(rt.key,c+":"+e.message_key,e.sealed_input):{};
  const previous=v.sealed_session?unseal<Session>(rt.key,scope,v.sealed_session):undefined;
  if(rt.env==="qa" && rt.shared && rt.pilot && input.token?.startsWith("login.")){
    if(previous && v.state==="OPEN" && v.journey_revision===link.journey_revision &&
       (await import("./browserLogin")).decideLogin(previous,input.token)){
      await db.query("UPDATE wa_conversations SET sealed_session=$2 WHERE id=$1",[v.id,seal(rt.key,scope,previous)]);
    }
    return true;
  }
  if(previous?.state==="HUMAN_HANDOVER" && !wantsBot(previous,input)){
    if(input.text){
      previous.question=input.text.slice(0,500);
      previous.questionRead=false;
      await db.query("UPDATE wa_conversations SET sealed_session=$2 WHERE id=$1",[v.id,seal(rt.key,scope,previous)]);
    }
    return true;
  }
  if(previous && previous.state!=="HUMAN_HANDOVER" && v.journey_revision!==link.journey_revision){
    previous.buttons={};previous.quote=undefined;previous.state="MAIN_MENU";
    if(!cfg.languages.includes(previous.lang))previous.lang=cfg.languages[0];
  }
  const {catalog}=await import("./catalog");
  const ctx=await catalog(link.chef_id,cfg,digest(rt.key,scope+":"+v.version),v.id);
  ctx.guided=!!rt.shared && rt.env==="qa";
  ctx.qaWeb=ctx.guided && cfg.orderingMode!=="chat";
  if(ctx.qaWeb)ctx.webPath=s=>storefrontPath(ctx.chef,ctx.storeName||cfg.name)+
    "#wa="+issueEntry(rt.key,ctx.chef,c,v.id,s,Date.now());
  if(rt.shared && process.env.DIRECT_META_CATALOG_QA==="true"){
    await db.query("SAVEPOINT optional_menu");
    try{await (await import("./catalogWorker")).nativeContext(db,rt,c,ctx);}
    catch{await db.query("ROLLBACK TO SAVEPOINT optional_menu");}
    await db.query("RELEASE SAVEPOINT optional_menu");
  }
  const {session:s,reply}=await advance(previous,input,+e.occurred_at,ctx);
  if(previous?.state==="HUMAN_HANDOVER" && !reply)return true;
  if(rt.checkout){
    if(s.rev<v.cart_revision || !previous || s.state==="CANCELLED" || input.text?.trim().toLowerCase()==="restart")
      s.rev=v.cart_revision+1;
    if(reply && s.state==="READY_FOR_CHECKOUT" && previous?.state==="CHECKOUT_QUOTE" && s.quote)
      await (await import("./checkout")).offer(db,rt,c,v.id,v.version,s,reply);
  }
  await db.query(`UPDATE wa_conversations SET state='OPEN',assigned_partner=NULL,journey_state=$2,sealed_session=$3,
    cart_units=$4,cart_revision=$5,cart_until=$6,last_problem=$7,quote_ref=$8,quote_until=$9,journey_revision=$10
    WHERE id=$1`,[v.id,s.state,seal(rt.key,scope,s),s.cart.reduce((n,l)=>n+l.quantity,0),
      s.rev,new Date(s.until),s.error,s.quote?.ref,s.quote?new Date(s.quote.expires):null,link.journey_revision]);
  if(s.state==="HUMAN_HANDOVER")await db.query(`INSERT INTO wa_audit(actor,connection_id,action,correlation,request_hash)
    VALUES('channel',$1,'handover_requested',gen_random_uuid(),$2)`,[c,e.message_key]);
  if(reply)await enqueue(db,rt,c,v.id,v.version,link.journey_revision,revision,e.correlation,reply,"bot");
  return true;
}

export async function enqueue(db:PoolClient,rt:Runtime,c:string,v:string,version:number,config:number,
  revision:number,correlation:string,reply:Reply,kind:"bot"|"staff"|"order",suffix=""){
  const {rows:[m]}=await db.query(`INSERT INTO wa_messages(connection_id,conversation_id,direction,kind,status,correlation)
    VALUES($1,$2,'out',$3,'queued',$4) RETURNING id`,[c,v,kind,correlation]);
  const intent=kind+":"+v+":"+version+suffix;
  await db.query(`INSERT INTO wa_outbox(connection_id,conversation_id,message_id,intent_key,correlation,settings_revision,
    sealed_reply,reply_revision,journey_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [c,v,m.id,intent,correlation,revision,seal(rt.key,c+":"+intent,reply),version,config]);
}
