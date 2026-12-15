import { businessOn, managedChoices, onBusinessSetup } from "./businessSwitchState";
import { hostedRestricted } from "./hostedQaPolicy";
import type {Express,Request,Response,NextFunction} from 'express';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {pool} from '@shared/db';
import {requireUser,type AuthenticatedUserRequest} from './userAuth';
import {validMobileToken,mobileOrderMessage,mobileOrderEvent,mobilePushFailure,mobilePushRetry} from './mobilePushRules';
const enabled=()=>businessOn("push",process.env.MOBILE_PUSH_ENABLED==='true');
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const limits=new Map<string,{count:number;until:number}>();
function limit(req:Request,res:Response,next:NextFunction){
 const key=(req as AuthenticatedUserRequest).authenticatedUser?.userId||req.ip||'unknown',now=Date.now();
 for(const [id,v]of limits)if(v.until<now)limits.delete(id);
 const value=limits.get(key)||{count:0,until:now+60000};limits.set(key,value);
 if(++value.count>60){res.status(429).json({message:'Try again shortly.'});return;}next();
}
export function registerMobilePushRoutes(app:Express){
 app.get('/api/mobile/push/config',async(_req,res)=>{
  if(!enabled()){res.json({enabled:false});return;}
  try{const r=await pool.query("SELECT to_regclass('mobile_push_events') IS NOT NULL AS ready");res.json({enabled:!!r.rows[0]?.ready});}catch{res.json({enabled:false});}
 });
 app.post('/api/mobile/push/devices',requireUser(),limit,async(req:AuthenticatedUserRequest,res)=>{
  if(!enabled()){res.status(503).json({message:'Mobile notifications are not configured yet.'});return;}
  const {token,platform}=req.body||{};
  if(!validMobileToken(token)||!['android','ios'].includes(platform)){res.status(400).json({message:'Invalid mobile device registration.'});return;}
  const revocationSecret=randomBytes(32).toString('hex');
  // A registration can never outlive its login credential. Resume refreshes it.
  const exp=Number((req.authenticatedUser as any).exp);
  if(!Number.isFinite(exp)||exp*1000<=Date.now()){res.status(401).json({message:'Please sign in again.'});return;}
  try{
   await pool.query(`INSERT INTO mobile_push_devices(token,user_id,platform,revocation_hash,active_until)
   VALUES($1,$2,$3,$4,to_timestamp($5)) ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,
   platform=EXCLUDED.platform,revocation_hash=EXCLUDED.revocation_hash,active_until=EXCLUDED.active_until,active=true,updated_at=now()`,
   [token,req.authenticatedUser!.userId,platform,hash(revocationSecret),exp]);
   res.json({revocationSecret,userId:req.authenticatedUser!.userId});
  }catch{res.status(503).json({message:'Mobile registration is temporarily unavailable.'});}
 });
 // A random per-registration capability permits logout cleanup after JWT expiry.
 // It can only revoke this token, never register/read account data; rotation protects account switching.
 app.delete('/api/mobile/push/devices',(req:Request,res:Response,next:NextFunction)=>{
  if(typeof req.body?.revocationSecret==='string'&&/^[a-f0-9]{64}$/.test(req.body.revocationSecret))next();
  else requireUser()(req,res,next);
 },limit,async(req:AuthenticatedUserRequest,res)=>{
  const {token,revocationSecret}=req.body||{};
  if(!validMobileToken(token)){res.status(400).json({message:'Invalid mobile token.'});return;}
  try{
   if(revocationSecret)await pool.query('UPDATE mobile_push_devices SET active=false,updated_at=now() WHERE token=$1 AND revocation_hash=$2',[token,hash(revocationSecret)]);
   else await pool.query('UPDATE mobile_push_devices SET active=false,updated_at=now() WHERE token=$1 AND user_id=$2',[token,req.authenticatedUser!.userId]);
   res.status(204).end();
  }catch{res.status(503).json({message:'Could not unregister this device.'});}
 });
 app.get('/api/mobile/push/history',requireUser(),limit,async(req:AuthenticatedUserRequest,res)=>{
  const before=String(req.query.before||'9223372036854775807');
  if(!/^\d{1,19}$/.test(before)||BigInt(before)>9223372036854775807n){res.status(400).json({message:'Invalid cursor.'});return;}
  try{
   const result=await pool.query(`SELECT e.* FROM mobile_push_events e JOIN orders o ON o.id=e.order_id
    WHERE e.user_id=$1 AND o.user_id=$1 AND e.id<$2::bigint ORDER BY e.id DESC LIMIT 100`,[req.authenticatedUser!.userId,before]);
   const notices=result.rows.flatMap(row=>{const m=mobileOrderMessage({id:row.order_id,userId:row.user_id,status:row.status});
    return m?[{id:row.event_id,userId:row.user_id,orderId:row.order_id,title:m.title,message:m.body,createdAt:new Date(row.created_at).toISOString(),read:false}]:[];});
   res.json({notices,nextCursor:result.rows.length===100?String(result.rows[99].id):null});
  }catch{res.status(503).json({message:'Notification history is temporarily unavailable.'});}
 });
}

export function startMobilePushWorker() {
 if(!enabled() && !managedChoices()){onBusinessSetup(startMobilePushWorker);return;}
 if(enabled() || managedChoices()){const timer=setInterval(()=>void runMobilePushOnce(),15000);timer.unref();}
}
// Existing broadcast hook remains nonblocking; reread persisted state, never trust caller payload.
export async function queueMobileOrder(order:{id:string;userId?:string|null;status:string}){
 if(!enabled())return;
 await pool.query(`INSERT INTO mobile_push_events(event_id,user_id,order_id,status)
 SELECT 'order:'||id||':'||user_id||':'||mobile_push_event_kind(status),user_id,id,status FROM orders
 WHERE id=$1 AND user_id IS NOT NULL AND mobile_push_event_kind(status) IS NOT NULL
 ON CONFLICT(event_id) DO NOTHING`,[order.id]);
}
export async function sendExpoPush(path:string,body:unknown,accessToken?:string){
 if((path==="send" && !businessOn("push")) || hostedRestricted()) throw new Error("Push delivery is disabled in hosted QA");
 const response=await fetch('https://exp.host/--/api/v2/push/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(accessToken?{Authorization:'Bearer '+accessToken}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Object.assign(Error('Provider unavailable'),{code:'PROVIDER_UNAVAILABLE'});
 return await response.json() as any;
}
const expo=(path:string,body:unknown)=>sendExpoPush(path,body,process.env.EXPO_ACCESS_TOKEN);
type DB={query:(sql:string,params?:any[])=>Promise<any>};
export async function reconcileMobilePush(db:DB=pool){
 // Repair missed current events for orders created after migration or already captured.
 // No historical order backfill and no business writes.
 await db.query(`INSERT INTO mobile_push_events(event_id,user_id,order_id,status)
 SELECT 'order:'||o.id||':'||o.user_id||':'||mobile_push_event_kind(o.status),o.user_id,o.id,o.status
 FROM orders o WHERE o.user_id IS NOT NULL AND mobile_push_event_kind(o.status) IS NOT NULL
 AND (o.created_at >= (SELECT since FROM mobile_push_capture_config WHERE singleton)
 OR EXISTS(SELECT 1 FROM mobile_push_events e WHERE e.order_id=o.id)) ON CONFLICT(event_id) DO NOTHING`);
 await db.query(`INSERT INTO mobile_push_deliveries(token,user_id,order_id,status,payload,event_id,created_at)
 SELECT d.token,e.user_id,e.order_id,e.status,'{}'::jsonb,e.event_id,e.created_at
 FROM mobile_push_events e JOIN mobile_push_devices d ON d.user_id=e.user_id AND d.active AND d.active_until>now()
 JOIN orders o ON o.id=e.order_id AND o.user_id=e.user_id
 WHERE e.created_at>now()-interval '1 hour' AND mobile_push_event_kind(o.status)=mobile_push_event_kind(e.status)
 ON CONFLICT DO NOTHING`);
}
// One row is leased just before its bounded HTTP call; no batch can outlive a shared lease.
export async function deliverMobilePush(db:DB=pool,send:typeof expo=expo){
 const lease=randomUUID();
 const result=await db.query(`UPDATE mobile_push_deliveries SET lease_owner=$1,lease_until=now()+interval '2 minutes'
 WHERE id=(SELECT id FROM mobile_push_deliveries WHERE state IN ('queued','receipt') ${businessOn('push')?'':"AND state='receipt'"} AND next_attempt<=now()
 AND (lease_until IS NULL OR lease_until<now()) ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,[lease]);
 const row=result.rows[0];if(!row)return false;
 const finish=async(state:string,error:string|null=null,ticket:string|null=null,delay=0,increment=0)=>db.query(`UPDATE mobile_push_deliveries
 SET state=$3,last_error=$4,ticket=COALESCE($5,ticket),next_attempt=now()+($6*interval '1 second'),attempts=attempts+$7,
 lease_owner=NULL,lease_until=NULL WHERE id=$1 AND lease_owner=$2`,[row.id,lease,state,error,ticket,delay,increment]);
 try{
  const valid=await db.query(`SELECT o.status FROM mobile_push_devices d JOIN orders o ON o.id=$3 AND o.user_id=d.user_id
   WHERE d.token=$1 AND d.user_id=$2 AND d.active AND d.active_until>now()`,[row.token,row.user_id,row.order_id]);
  if(!valid.rows.length){await finish('cancelled','REGISTRATION_INACTIVE');return true;}
  if(row.state==='receipt'){
   const response=await send('getReceipts',{ids:[row.ticket]}),receipt=response.data?.[row.ticket];
   if(!receipt){if(Date.now()-new Date(row.created_at).getTime()<86400000)await finish('receipt',null,null,120);else await finish('failed','RECEIPT_TIMEOUT');return true;}
   if(receipt.status!=='ok')throw Object.assign(Error('Receipt rejected'),{code:receipt.details?.error});
   await finish('sent');return true;
  }
  if(Date.now()-new Date(row.created_at).getTime()>3600000){await finish('expired','TTL_EXPIRED');return true;}
  if(mobileOrderEvent(valid.rows[0].status)?.event!==mobileOrderEvent(row.status)?.event){await finish('superseded','NEWER_ORDER_STATE');return true;}
  const message=mobileOrderMessage({id:row.order_id,userId:row.user_id,status:row.status});
  if(!message){await finish('cancelled','UNKNOWN_EVENT');return true;}
  const response=await send('send',{to:row.token,...message}),ticket=response.data;
  if(ticket?.status!=='ok'||!ticket.id)throw Object.assign(Error('Ticket rejected'),{code:ticket?.details?.error});
  await finish('receipt',null,ticket.id,900);
 }catch(error){
  const code=mobilePushFailure(error);
  if(code==='DeviceNotRegistered'){
   // A failed old attempt must not deactivate a token now owned by another account.
   await db.query('UPDATE mobile_push_devices SET active=false WHERE token=$1 AND user_id=$2',[row.token,row.user_id]);
  }
  const terminal=['DeviceNotRegistered','MessageTooBig','InvalidCredentials','MismatchSenderId'].includes(code)||row.attempts>=4;
  await finish(terminal?'failed':row.state,code,null,mobilePushRetry(row.attempts),1);
 }
 return true;
}
let running=false;
export async function runMobilePushOnce(){
 if(running||(!managedChoices()&&!enabled()))return;running=true;
 try{if(enabled()) await reconcileMobilePush();for(let n=0;n<20;n++)if(!await deliverMobilePush())break;}
 catch{console.warn('[mobile-push] Worker unavailable; check migration/configuration and queue health.');}
 finally{running=false;}
}
