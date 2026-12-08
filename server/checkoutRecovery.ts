import type {Express} from 'express';
import {createHash} from 'node:crypto';
import {pool} from '@shared/db';
import {storage} from './storage';
import {billingOwner,BillingError,billingFailure} from './billing';

const active=new Set(['pending','confirmed','accepted_by_chef','preparing','prepared','accepted_by_delivery','out_for_delivery']);
const phone=(value:unknown)=>typeof value==='string'?value.replace(/\D/g,'').replace(/^91(?=\d{10}$)/,''):'';
function itemSignature(items:any):string {
 if(!Array.isArray(items)||!items.length||items.length>100)throw new BillingError(400,'INVALID_RECOVERY','The saved basket could not be read.');
 return items.map((i:any)=>{
  if(typeof i?.id!=='string'||!i.id||i.id.length>160||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>1000||(i.variantId!=null&&typeof i.variantId!=='string'))throw new BillingError(400,'INVALID_RECOVERY','The saved basket could not be read.');
  return JSON.stringify([i.id,i.variantId||'',i.quantity]);
 }).sort().join('|');
}
function owns(order:any,owner:string,contact:string){
 return owner==='guest'?/^[6-9]\d{9}$/.test(contact)&&phone(order.phone)===contact:order.user_id===owner;
}
/** Resolve/retire a submitted quote under the same quote lock used by insertion.
 * No order is created, paid, cancelled or otherwise updated here.
 */
export async function recoverOrderAttempt(owner:string,input:any,database:{connect:()=>Promise<any>}=pool){
 const modern=input?.requestKey!==undefined||input?.quoteId!==undefined,contact=phone(input?.phone);
 if(modern){
  if(typeof input.requestKey!=='string'||!/^[a-zA-Z0-9:_-]{8,160}$/.test(input.requestKey)||input.requestKey!==input.quoteId)throw new BillingError(400,'INVALID_RECOVERY','The saved request reference is invalid.');
  if(owner==='guest'&&!/^[6-9]\d{9}$/.test(contact))throw new BillingError(403,'RECOVERY_OWNER','Verify the delivery number before continuing.');
 }else{
  if(owner==='guest')throw new BillingError(403,'LEGACY_RECOVERY_OWNER','This older guest request needs support verification. Your basket is saved.');
  if(typeof input?.cartKey!=='string'||!input.cartKey||input.cartKey.length>330)throw new BillingError(400,'INVALID_RECOVERY','The saved basket reference is invalid.');
  itemSignature(input.items);
 }
 const client=await database.connect();
 try{
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='8s'");
  let ids:string[]=[];
  if(modern){
   const key=createHash('sha256').update(JSON.stringify({owner,key:input.requestKey})).digest('hex');
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
   const existing=await client.query('SELECT id,user_id,phone FROM orders WHERE billing_idempotency_key=$1',[key]);
   if(existing.rows.length){
    if(existing.rows.some((o:any)=>!owns(o,owner,contact)))throw new BillingError(403,'RECOVERY_OWNER','This request belongs to another account.');
    ids=existing.rows.map((o:any)=>o.id);
   }else{
    const quotes=await client.query('SELECT id,owner FROM checkout_quotes WHERE id=$1 FOR UPDATE',[input.quoteId]);
    if(quotes.rows.length&&quotes.rows[0].owner!==owner)throw new BillingError(403,'RECOVERY_OWNER','This quote belongs to another account.');
    const consumed=await client.query('SELECT id,user_id,phone FROM orders WHERE billing_quote_id=$1',[input.quoteId]);
    if(consumed.rows.some((o:any)=>!owns(o,owner,contact)))throw new BillingError(403,'RECOVERY_OWNER','This request belongs to another account.');
    ids=consumed.rows.map((o:any)=>o.id);
    if(!ids.length&&quotes.rows.length)await client.query('UPDATE checkout_quotes SET expires_at=to_timestamp(0) WHERE id=$1 AND owner=$2',[input.quoteId,owner]);
   }
  }else{
   // An old mobile marker lacks its quote key. Lock the full owned matching
   // quote set, including expired quotes; never guess from a client timestamp.
   const quotes=await client.query(`SELECT id,data FROM checkout_quotes WHERE owner=$1
    AND (data->'input'->>'chefId')||':'||(data->'items'->0->>'categoryId')=$2
    ORDER BY id FOR UPDATE`,[owner,input.cartKey]);
   const wanted=itemSignature(input.items),matching=quotes.rows.filter((q:any)=>itemSignature(q.data?.input?.items)===wanted),quoteIds=matching.map((q:any)=>q.id);
   if(quoteIds.length){
    const records=await client.query('SELECT id,user_id,phone,status,payment_status,expires_at,billing_quote_id FROM orders WHERE billing_quote_id=ANY($1::varchar[])',[quoteIds]);
    if(records.rows.some((o:any)=>!owns(o,owner,contact)))throw new BillingError(403,'RECOVERY_OWNER','This request belongs to another account.');
    const consumed=new Set(records.rows.map((o:any)=>o.billing_quote_id));
    const unused=quoteIds.filter((id:string)=>!consumed.has(id));
    if(unused.length)await client.query('UPDATE checkout_quotes SET expires_at=to_timestamp(0) WHERE id=ANY($1::varchar[]) AND owner=$2',[unused,owner]);
    ids=records.rows.filter((o:any)=>active.has(o.status)&&!(o.status==='pending'&&o.payment_status==='pending'&&o.expires_at&&new Date(o.expires_at).getTime()<=Date.now())).map((o:any)=>o.id);
   }
  }
  await client.query('COMMIT');
  return {ids,legacy:!modern};
 }catch(error){await client.query('ROLLBACK').catch(()=>{});if(['55P03','57014'].includes((error as any)?.code))throw new BillingError(503,'RECOVERY_BUSY','Your checkout is still processing. Tap Continue to payment again shortly.');throw error;}
 finally{client.release();}
}
export function registerCheckoutRecoveryRoute(app:Express){
 app.post('/api/orders/recover-attempt',async(req,res)=>{
  try{
   const owner=billingOwner(req),result=await recoverOrderAttempt(owner,req.body);
   const records=await Promise.all(result.ids.map(id=>storage.getOrderById(id)));
   if(records.some(o=>!o))throw new BillingError(409,'RECOVERY_CHANGED','The order changed. Please retry recovery.');
   for(const order of records)if(!owns({user_id:order!.userId,phone:order!.phone},owner,phone(req.body?.phone)))throw new BillingError(403,'RECOVERY_OWNER','This request belongs to another account.');
   res.json({resolved:true,legacy:result.legacy,orders:records});
  }catch(error){billingFailure(res,error,req);}
 });
}
