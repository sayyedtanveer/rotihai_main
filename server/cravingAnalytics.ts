import { businessOn, managedChoices } from "./businessSwitchState";
import type {Express,Request,Response,NextFunction} from 'express';
import {pool} from '@shared/db';
import {verifyToken} from './userAuth';
import {requireAdmin,type AuthenticatedAdminRequest} from './adminAuth';
import {eventSchema,sanitizeEvent,reviewSchema,redact,csvCell,diagnosticReasons,type SearchEvent,type CatalogEvidence} from '../shared/cravingAnalytics';
import {analyticsQuery} from './cravingAnalyticsQuery';
import {CRAVING_VOCABULARY_KEY,reviewedVocabularySchema,emptyReviewedVocabulary,catalogValidatedVocabulary,type ReviewedVocabulary,type VocabularyTarget} from '../shared/cravingVocabulary';
const enabled=()=>businessOn("analytics",process.env.CRAVING_ANALYTICS_ENABLED==='true');
const retention=()=>Math.max(1,Math.min(365,Number(process.env.CRAVING_ANALYTICS_RETENTION_DAYS)||30));
const join=" FROM craving_search_events e LEFT JOIN users u ON u.id=e.user_id ";
const selection="e.*,COALESCE(u.name,CASE WHEN e.user_id IS NULL THEN 'Guest' ELSE 'Unknown User' END) AS customer_name";
type DB={query:(sql:string,values?:any[])=>Promise<any>;connect?:()=>Promise<any>};
const limits=new Map<string,{until:number;count:number}>();
function limit(req:Request,res:Response,next:NextFunction){
 const now=Date.now();for(const [key,v]of Array.from(limits))if(v.until<now)limits.delete(key);
 const key=req.ip||'unknown';if(!limits.has(key)&&limits.size>=2000){res.status(429).end();return;}
 const v=limits.get(key)||{until:now+60000,count:0};limits.set(key,v);
 if(++v.count>60){res.status(429).end();return;}next();
}
function configured(_req:Request,res:Response,next:NextFunction){if(!enabled() && !(managedChoices() && _req.path.startsWith("/api/admin/"))){res.status(503).json({message:'Search analytics is not enabled. Schema approval and configuration are required.'});return;}res.setHeader('Cache-Control','no-store');next();}
function handler(fn:(req:any,res:Response)=>Promise<unknown>){return(req:Request,res:Response)=>{void fn(req,res).catch(()=>{if(!res.headersSent)res.status(503).json({message:'Search analytics temporarily unavailable.'});else res.end();});};}
const bad=(res:Response,message:string)=>res.status(400).json({message});
async function audit(db:DB,admin:string,action:string,details:unknown){await db.query('INSERT INTO craving_analytics_admin_audit(admin_id,action,details) VALUES($1,$2,$3::jsonb)',[admin,action,JSON.stringify(details)]);}

/** Conservative: current-catalog evidence can suggest a miss, never prove a historical gap. */
export function classify(event:SearchEvent,products:{id:string;name:string;chef_id:string}[]){
 const evidence:any={snapshot:event.catalogVersion,scopeComplete:event.scope.complete,catalogBasis:'current catalog, not an archived historical snapshot'};
 if(event.outcome==='RESULTS_FOUND')return{failure:'UNKNOWN_OR_NEEDS_REVIEW',verification:'unknown',method:'discovered-not-reviewed',confidence:0,evidence:{...evidence,note:'Results found does not establish relevance or accuracy'}};
 if(event.outcome==='SEARCH_ERROR')return{failure:'TECHNICAL_ERROR',verification:'reported',method:'execution-state',confidence:.9,evidence:{...evidence,code:event.diagnostics.errorCode}};
 if(event.source==='VOICE'&&event.diagnostics.speechUncertain)return{failure:'SPEECH_RECOGNITION_UNCERTAIN',verification:'suspected',method:'recognizer-or-catalog-supported-suggestion',confidence:.5,evidence};
 const canonical=(v:string)=>v.normalize('NFKC').toLocaleLowerCase().replace(new RegExp('[^\\p{L}\\p{M}\\p{N}]+','gu'),' ').trim();
 const relevant=event.food?products.filter(p=>canonical(p.name)===canonical(event.food)):[];
 const constrained=!!event.constraints.diet||event.constraints.budget!==undefined||event.constraints.price!==undefined||event.constraints.requirements.length>0||event.constraints.excludedDishes.length>0;
 if(relevant.length&&!constrained&&event.scope.complete&&!event.category&&!event.restaurant&&event.outcome==='ZERO_RESULTS')return{failure:'ITEM_EXISTS_BUT_SEARCH_MISSED',verification:'suspected',method:'independent-exact-current-catalog',confidence:.6,evidence:{...evidence,productIds:relevant.slice(0,20).map(p=>p.id)}};
 return{failure:'UNKNOWN_OR_NEEDS_REVIEW',verification:'unknown',method:'insufficient-historical-evidence',confidence:0,evidence:{...evidence,note:constrained?'Explicit constraints may exclude products; compliance was not independently verified.':'No verified absence or independently established intended food identity.'}};
}

async function vocabularyTargets(db:DB,config:ReviewedVocabulary):Promise<VocabularyTarget[]>{
 const ids=(kind:string)=>Array.from(new Set(config.aliases.filter(alias=>alias.kind===kind).flatMap(alias=>alias.targetIds)));
 if(!config.aliases.length)return [];
 const result=await db.query("SELECT 'product' AS kind,id::text,name FROM products WHERE id::text=ANY($1::text[]) UNION ALL SELECT 'category',id::text,name FROM categories WHERE id::text=ANY($2::text[]) UNION ALL SELECT 'restaurant',id::text,name FROM chefs WHERE id::text=ANY($3::text[])",[ids('product'),ids('category'),ids('restaurant')]);return result.rows;
}
async function readVocabulary(db:DB):Promise<ReviewedVocabulary>{
 const result=await db.query('SELECT value FROM admin_settings WHERE key=$1',[CRAVING_VOCABULARY_KEY]);if(!result.rows.length)return emptyReviewedVocabulary;
 let parsed;try{parsed=reviewedVocabularySchema.safeParse(JSON.parse(result.rows[0].value));}catch{return emptyReviewedVocabulary;}if(!parsed.success)return emptyReviewedVocabulary;
 return catalogValidatedVocabulary(parsed.data,await vocabularyTargets(db,parsed.data));
}
export function registerCravingAnalytics(app:Express,db:DB=pool,auth= requireAdmin){
 app.get('/api/craving-analytics/config',(_req,res)=>res.json({enabled:enabled(),consentVersion:'search-analytics-v1',retentionDays:retention()}));
 app.post('/api/craving-analytics/events',configured,limit,handler(async(req,res)=>{
  // Caller identity is never taken from telemetry. Reject invalid credentials rather than silently assigning a guest.
  let userId:string|null=null;
  if(req.headers.authorization){const header=String(req.headers.authorization),token=header.startsWith('Bearer ')?verifyToken(header.slice(7)):null;if(!token||typeof token.userId!=='string'){res.status(401).end();return;}
   const identity=await db.query('SELECT id FROM users WHERE id=$1',[token.userId]);if(!identity.rows.length){res.status(401).end();return;}userId=identity.rows[0].id;}
  if(JSON.stringify(req.body||{}).length>24000){res.status(413).end();return;}
  const parsed=eventSchema.safeParse(req.body);if(!parsed.success){bad(res,'Invalid search event');return;}
  // Resolve caller references against catalog IDs; never trust a client's labels as a safe term.
  const input=parsed.data,refs=input.diagnostics.catalogReferences;
  const productIds=Array.from(new Set([...(refs?.productIds||[]),...input.products.map(p=>p.id),...(input.diagnostics.correction?.productIds||[])])).slice(0,60);
  const categoryIds=Array.from(new Set([...(refs?.categoryIds||[]),...input.scope.categoryIds])).slice(0,200),restaurantIds=Array.from(new Set([...(refs?.restaurantIds||[]),...input.scope.restaurantIds])).slice(0,200);
  const trusted:CatalogEvidence={products:[],categories:[],restaurants:[]};
  if(productIds.length||categoryIds.length||restaurantIds.length){
   const catalog=await db.query(`SELECT 'dish' AS kind,id::text,name,chef_id AS restaurant_id,category_id::text FROM products WHERE id::text=ANY($1::text[])
    UNION ALL SELECT 'category',id::text,name,NULL,NULL FROM categories WHERE id::text=ANY($2::text[])
    UNION ALL SELECT 'restaurant',id::text,name,NULL,NULL FROM chefs WHERE id::text=ANY($3::text[])`,[productIds,categoryIds,restaurantIds]);
   for(const row of catalog.rows){if(row.kind==='dish')trusted.products.push({id:row.id,name:row.name,restaurantId:row.restaurant_id,categoryId:row.category_id});else if(row.kind==='category')trusted.categories.push({id:row.id,name:row.name});else if(row.kind==='restaurant')trusted.restaurants.push({id:row.id,name:row.name});}
  }
  const e=sanitizeEvent(input,trusted);
  await db.query(`INSERT INTO craving_search_events(event_id,attempt_id,occurred_at,user_id,source,original_query,normalized_query,food,category,restaurant,outcome,product_count,restaurant_count,duration_ms,search_version,app_version,availability,payload,expires_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::jsonb,now()+$19*interval '1 day') ON CONFLICT DO NOTHING`,
   [e.eventId,e.attemptId,e.occurredAt,userId,e.source,e.originalQuery,e.normalizedQuery,e.food,e.category,e.restaurant,e.outcome,e.productCount,e.restaurantCount,e.durationMs,e.searchVersion,e.appVersion,JSON.stringify(Array.from(new Set(e.products.flatMap(p=>p.availability)))),JSON.stringify(e),retention()]);
  res.status(202).json({status:'accepted',eventId:e.eventId});
 }));
 const read=auth(['super_admin','manager']),write=auth(['super_admin','manager']),superOnly=auth(['super_admin']);
 // Reviewed vocabulary is separate from analytics collection and contains no customer utterances.
 app.get('/api/craving-analytics/vocabulary',handler(async(_req,res)=>{res.setHeader('Cache-Control','public, max-age=60');res.json(await readVocabulary(db));}));
 app.get('/api/admin/craving-analytics/vocabulary',read,handler(async(req,res)=>{res.setHeader('Cache-Control','no-store');res.json({...await readVocabulary(db),canPublish:req.admin?.role==='super_admin'});}));
 app.put('/api/admin/craving-analytics/vocabulary',superOnly,handler(async(req,res)=>{
  if(JSON.stringify(req.body||{}).length>48000){res.status(413).end();return;}
  const parsed=reviewedVocabularySchema.safeParse(req.body);if(!parsed.success){bad(res,'Invalid reviewed vocabulary. Use food-name aliases, catalog IDs and no personal details or constraints.');return;}
  const config=parsed.data,validated=catalogValidatedVocabulary(config,await vocabularyTargets(db,config));
  if(validated.aliases.length!==config.aliases.length){bad(res,'Every target must exist and every alias must map to one canonical catalog identity.');return;}
  const published={...validated,version:'reviewed-'+Date.now()},client=await db.connect!();
  try{await client.query('BEGIN');await client.query('INSERT INTO admin_settings(key,value,description) VALUES($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[CRAVING_VOCABULARY_KEY,JSON.stringify(published),'Reviewed Craving Buddy catalog aliases; publish through authorized vocabulary endpoint only']);
   await audit(client,req.admin!.adminId,'VOCABULARY_PUBLISHED',{version:published.version,aliasCount:published.aliases.length});await client.query('COMMIT');res.json(published);
  }catch(error){await client.query('ROLLBACK');if((error as {code?:string})?.code==='QV001'){
    res.status(409).json({message:'QA vocabulary publishing is paused. Keep your draft and retry after review.'});return;
   }throw error;}finally{client.release();}
 }));
 // Sensitive analytics are deliberately unavailable to the general viewer role.
 app.get('/api/admin/craving-analytics/events',read,configured,handler(async(req,res)=>{
  let q;try{q=analyticsQuery(req.query);}catch(e){bad(res,(e as Error).message);return;}
  const where=join+' WHERE '+q.where;
  const count=await db.query('SELECT count(*)::int AS total'+where,q.params);
  const rows=await db.query('SELECT '+selection+where+' ORDER BY '+q.order+` LIMIT $${q.params.length+1} OFFSET $${q.params.length+2}`,[...q.params,q.size,q.offset]);
  res.json({rows:rows.rows,total:count.rows[0].total,page:q.page,size:q.size});
 }));
 app.get('/api/admin/craving-analytics/metrics',read,configured,handler(async(req,res)=>{
  let q;try{q=analyticsQuery(req.query);}catch(e){bad(res,(e as Error).message);return;}
  const r=await db.query(`SELECT count(*)::int AS total,count(DISTINCT e.user_id)::int AS customers,
   count(*) FILTER(WHERE source='VOICE')::int AS voice,count(*) FILTER(WHERE source='TEXT')::int AS text,
   count(*) FILTER(WHERE outcome='RESULTS_FOUND')::int AS found,count(*) FILTER(WHERE outcome='ZERO_RESULTS')::int AS zero,
   count(*) FILTER(WHERE outcome='CLARIFICATION_REQUIRED')::int AS clarification,count(*) FILTER(WHERE outcome='SEARCH_ERROR')::int AS errors,
   count(*) FILTER(WHERE failure='ITEM_NOT_IN_CATALOG' AND verification='verified')::int AS gaps,
   count(*) FILTER(WHERE failure='ITEM_EXISTS_BUT_SEARCH_MISSED' AND verification='verified')::int AS misses,
   count(*) FILTER(WHERE failure='ITEM_EXISTS_BUT_SEARCH_MISSED' AND verification='suspected')::int AS suspected,
   coalesce(avg(duration_ms),0) AS average,coalesce(percentile_cont(.95) WITHIN GROUP(ORDER BY duration_ms),0) AS p95,
   count(*) FILTER(WHERE review_revision>0)::int AS reviewed,
   count(*) FILTER(WHERE review_verdict IN ('CORRECT_RESULT','ITEM_NOT_IN_CATALOG','RELEVANT_PRODUCT_MISSED','WRONG_INTERPRETATION','CONSTRAINT_HANDLING_ISSUE'))::int AS assessable,
   count(*) FILTER(WHERE review_verdict='CORRECT_RESULT' OR (review_verdict='ITEM_NOT_IN_CATALOG' AND outcome='ZERO_RESULTS'))::int AS correct,
   count(*) FILTER(WHERE source='VOICE' AND outcome='RESULTS_FOUND')::int AS voice_found,
   count(*) FILTER(WHERE source='TEXT' AND outcome='RESULTS_FOUND')::int AS text_found`+join+' WHERE '+q.where,q.params);
  const reasons=await db.query(`SELECT CASE WHEN e.payload->'diagnostics'->>'primaryReason'=ANY($${q.params.length+1}::text[]) THEN e.payload->'diagnostics'->>'primaryReason' ELSE 'LEGACY_OR_UNSPECIFIED' END AS reason,count(*)::int AS count`+join+' WHERE '+q.where+' GROUP BY 1 ORDER BY count DESC,reason ASC',[...q.params,diagnosticReasons]);
  res.json({...r.rows[0],primaryReasonBreakdown:reasons.rows});
 }));
 app.get('/api/admin/craving-analytics/terms',read,configured,handler(async(req,res)=>{
  let q;try{q=analyticsQuery(req.query);}catch(e){bad(res,(e as Error).message);return;}
  const term="COALESCE(NULLIF(e.food,''),NULLIF(e.normalized_query,''),'[unrecognized]')",base=join+' WHERE '+q.where;
  const count=await db.query('SELECT count(*)::int AS total FROM (SELECT '+term+base+' GROUP BY 1) t',q.params);
  const termSort:Record<string,string>={date:'last_seen',customer:'term',source:'voice',outcome:'attempts',results:'attempts',duration:'average',failure:'gaps',reviewed:'unknown'};
  const r=await db.query(`SELECT ${term} AS term,count(*)::int AS attempts,count(DISTINCT e.user_id)::int AS customers,
   count(*) FILTER(WHERE source='VOICE')::int AS voice,count(*) FILTER(WHERE source='TEXT')::int AS text,
   min(e.created_at) AS first_seen,max(e.created_at) AS last_seen,avg(duration_ms) AS average,
   count(*) FILTER(WHERE failure='ITEM_NOT_IN_CATALOG' AND verification='verified')::int AS gaps,
   count(*) FILTER(WHERE failure='ITEM_EXISTS_BUT_SEARCH_MISSED')::int AS misses,
   count(*) FILTER(WHERE failure='UNKNOWN_OR_NEEDS_REVIEW')::int AS unknown`+base+` GROUP BY 1 ORDER BY ${termSort[q.sort]} ${q.direction},term ASC LIMIT $${q.params.length+1} OFFSET $${q.params.length+2}`,[...q.params,q.size,q.offset]);
  res.json({rows:r.rows,total:count.rows[0].total,page:q.page,size:q.size});
 }));
 app.get('/api/admin/craving-analytics/export',superOnly,configured,handler(async(req,res)=>{
  let q;try{q=analyticsQuery(req.query);}catch(e){bad(res,(e as Error).message);return;}
  // Bounded batched streaming, no entire history in server or browser memory. Export has an immutable upper time bound.
  await audit(db,req.admin!.adminId,'EXPORT_STARTED',{filters:redact(JSON.stringify(req.query)),limit:10000});
  res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename="craving-searches-'+new Date().toISOString().slice(0,10)+'.csv"');
  res.write('\uFEFF'+['Exported UTC','Filters','Event ID','Created UTC','Customer','User ID','Source','Original','Normalized','Food','Outcome','Products','Failure','Verification','Duration ms','Review'].map(csvCell).join(',')+'\r\n');
  const exportTime=new Date().toISOString(),filters=redact(JSON.stringify(req.query));let exported=0;
  // Use a stable event-id keyset for the export, independent of the interactive table's sort.
  let cursor='';
  while(exported<10000&&!res.destroyed){const params=[...q.params];let extra='';if(cursor){params.push(cursor);extra=' AND e.event_id > $'+params.length+'::uuid';}
   const batch=await db.query('SELECT '+selection+join+' WHERE '+q.where+extra+' ORDER BY e.event_id ASC LIMIT 250',params);if(!batch.rows.length)break;
   for(const e of batch.rows){const line=[exportTime,filters,e.event_id,new Date(e.created_at).toISOString(),e.customer_name,e.user_id,e.source,e.original_query,e.normalized_query,e.food,e.outcome,e.product_count,e.failure,e.verification,e.duration_ms,e.review_verdict].map(csvCell).join(',')+'\r\n';if(!res.write(line))await new Promise<void>(resolve=>{const done=()=>{res.off('drain',done);res.off('close',done);resolve();};res.once('drain',done);res.once('close',done);});if(res.destroyed)break;exported++;}cursor=batch.rows.at(-1).event_id;
  }
  res.end();await audit(db,req.admin!.adminId,'EXPORT_FINISHED',{exported,limit:10000});
 }));
 app.get('/api/admin/craving-analytics/events/:id',read,configured,handler(async(req,res)=>{
  if(!/^[0-9a-f-]{36}$/i.test(req.params.id)){bad(res,'Invalid event ID');return;}
  const r=await db.query('SELECT '+selection+join+' WHERE e.event_id=$1',[req.params.id]);if(!r.rows.length){res.status(404).end();return;}
  const reviews=await db.query('SELECT id,revision,reviewer_id,created_at,verdict,notes,evidence FROM craving_search_reviews WHERE event_id=$1 ORDER BY revision DESC LIMIT 25',[req.params.id]);
  await audit(db,req.admin!.adminId,'DETAIL_VIEW',{eventId:req.params.id});res.json({...r.rows[0],reviews:reviews.rows,reviewHistoryLimit:25});
 }));
 app.get('/api/admin/craving-analytics/events/:id/reviews',read,configured,handler(async(req,res)=>{
  const page=Number(req.query.page||1),size=Number(req.query.size||25);if(!/^[0-9a-f-]{36}$/i.test(req.params.id)||!Number.isInteger(page)||page<1||page>10000||![10,25,50,100].includes(size)){bad(res,'Invalid review pagination');return;}
  const count=await db.query('SELECT count(*)::int AS total FROM craving_search_reviews WHERE event_id=$1',[req.params.id]);
  const r=await db.query('SELECT * FROM craving_search_reviews WHERE event_id=$1 ORDER BY revision DESC LIMIT $2 OFFSET $3',[req.params.id,size,(page-1)*size]);res.json({rows:r.rows,total:count.rows[0].total,page,size});
 }));
 app.post('/api/admin/craving-analytics/events/:id/reviews',write,configured,handler(async(req,res)=>{
  const parsed=reviewSchema.safeParse(req.body);if(!parsed.success||!/^[0-9a-f-]{36}$/i.test(req.params.id)){bad(res,'Invalid review or missing snapshot/scope evidence');return;}
  const v=parsed.data,client=await db.connect!();
  try{await client.query('BEGIN');const locked=await client.query('SELECT * FROM craving_search_events WHERE event_id=$1 FOR UPDATE',[req.params.id]);const e=locked.rows[0];if(!e){await client.query('ROLLBACK');res.status(404).end();return;}if(e.review_revision!==v.expectedRevision){await client.query('ROLLBACK');res.status(409).json({message:'Another reviewer changed this event. Reload before reviewing.'});return;}
   const failure=v.verdict==='RELEVANT_PRODUCT_MISSED'?'ITEM_EXISTS_BUT_SEARCH_MISSED':v.verdict==='ITEM_NOT_IN_CATALOG'?'ITEM_NOT_IN_CATALOG':v.diagnosticFailure&&v.diagnosticFailure!=='UNKNOWN_OR_NEEDS_REVIEW'?v.diagnosticFailure:v.verdict==='SPEECH_RECOGNITION_ISSUE'?'SPEECH_RECOGNITION_UNCERTAIN':'UNKNOWN_OR_NEEDS_REVIEW';
   const evidence={statement:redact(v.evidence),snapshotScopeConfirmed:v.verifiedSnapshotScope,productIds:v.productIds,catalogVersion:e.payload.catalogVersion,method:'authorized-human-review'};
   await client.query('INSERT INTO craving_search_reviews(event_id,revision,reviewer_id,verdict,notes,evidence) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[e.event_id,e.review_revision+1,req.admin!.adminId,v.verdict,redact(v.notes),JSON.stringify(evidence)]);
   await client.query('UPDATE craving_search_events SET review_revision=review_revision+1,review_verdict=$2,failure=$3,verification=$4,classification=$5::jsonb WHERE event_id=$1',[e.event_id,v.verdict,failure,['RELEVANT_PRODUCT_MISSED','ITEM_NOT_IN_CATALOG'].includes(v.verdict)?'verified':'reviewed',JSON.stringify({method:'authorized-human-review',confidence:null,evidence})]);
   await audit(client,req.admin!.adminId,'REVIEW',{eventId:e.event_id,revision:e.review_revision+1,verdict:v.verdict});await client.query('COMMIT');res.status(201).json({revision:e.review_revision+1});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }));
 app.delete('/api/admin/craving-analytics/customers/:id',superOnly,configured,handler(async(req,res)=>{
  if(typeof req.params.id!=='string'||req.params.id.length>160){bad(res,'Invalid customer ID');return;}
  // Delete query text, payloads, and dependent review records, not just the identity link.
  const client=await db.connect!();try{await client.query('BEGIN');const r=await client.query('DELETE FROM craving_search_events WHERE user_id=$1',[req.params.id]);await audit(client,req.admin!.adminId,'CUSTOMER_ERASURE',{count:r.rowCount});await client.query('COMMIT');res.json({deleted:r.rowCount});}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }));
}

export function startCravingAnalyticsMaintenance() {
 const timer=setInterval(()=>void analyticsMaintenance(pool).catch(()=>{}),60000);timer.unref();
}
let working=false;
export async function analyticsMaintenance(db:DB){
 if(working)return;working=true;
 try{
  await db.query('DELETE FROM craving_search_events WHERE event_id IN (SELECT event_id FROM craving_search_events WHERE expires_at<now() ORDER BY expires_at LIMIT 500)');
  await db.query("DELETE FROM craving_analytics_admin_audit WHERE id IN (SELECT id FROM craving_analytics_admin_audit WHERE created_at<now()-$1*interval '1 day' LIMIT 500)",[retention()]);
  // Expiry applies even when new collection has been disabled.
  if(!enabled())return;
  const r=await db.query('SELECT event_id,payload FROM craving_search_events WHERE analyzed_at IS NULL AND review_revision=0 ORDER BY created_at LIMIT 10');
  for(const row of r.rows){const e=row.payload as SearchEvent;let products:any[]=[];
   if(e.food&&e.scope.complete&&e.scope.restaurantIds.length){const result=await db.query('SELECT id,name,chef_id FROM products WHERE lower(name)=lower($1) AND chef_id=ANY($2::varchar[]) LIMIT 21',[e.food,e.scope.restaurantIds]);products=result.rows;}
   const c=classify(e,products);await db.query('UPDATE craving_search_events SET failure=$2,verification=$3,classification=$4::jsonb,analyzed_at=now() WHERE event_id=$1 AND review_revision=0 AND analyzed_at IS NULL',[row.event_id,c.failure,c.verification,JSON.stringify(c)]);
  }
 }finally{working=false;}
}
