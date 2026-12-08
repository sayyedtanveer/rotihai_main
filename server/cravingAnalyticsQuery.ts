import {outcomes,failures,verdicts,availability,diagnosticReasons} from '../shared/cravingAnalytics';
const sorts:Record<string,string>={date:'e.created_at',customer:'COALESCE(u.name,\'Guest\')',source:'e.source',outcome:'e.outcome',results:'e.product_count',duration:'e.duration_ms',failure:'e.failure',reviewed:'e.review_revision'};
const fields:Record<string,string>={customerId:'e.user_id',source:'e.source',outcome:'e.outcome',failure:'e.failure',food:'e.food',category:'e.category',restaurant:'e.restaurant',searchVersion:'e.search_version',appVersion:'e.app_version',verdict:'e.review_verdict'};
export function analyticsQuery(q:Record<string,unknown>){
 const value=(k:string)=>{if(q[k]===undefined)return '';if(typeof q[k]!=='string'||String(q[k]).length>1000)throw Error('Invalid '+k);return q[k] as string;};
 const page=Number(value('page')||1),size=Number(value('size')||25),sort=value('sort')||'date',direction=value('direction')||'desc',tab=value('tab')||'all';
 if(!Number.isSafeInteger(page)||page<1||page>10000||![10,25,50,100].includes(size)||!Object.hasOwn(sorts,sort)||!['asc','desc'].includes(direction)||!['all','zero','misses','gaps','voice','review','foods','not-found'].includes(tab))throw Error('Invalid pagination or sort');
 const params:unknown[]=[],where=['e.expires_at > now()','e.created_at >= $1'];params.push(value('from')||new Date(Date.now()-30*86400000).toISOString());
 const from=new Date(String(params[0])),to=new Date(value('to')||new Date().toISOString());if(!Number.isFinite(+from)||!Number.isFinite(+to)||from>to||+to-+from>366*86400000)throw Error('Choose a valid range of at most 366 days');
 params[0]=from.toISOString();params.push(to.toISOString());where.push('e.created_at <= $2');
 const bind=(v:unknown)=>{params.push(v);return '$'+params.length;};
 for(const [k,column]of Object.entries(fields)){const v=value(k);if(!v)continue;const allowed=k==='source'?['TEXT','VOICE']:k==='outcome'?outcomes:k==='failure'?failures:k==='verdict'?verdicts:null;if(allowed&&!(allowed as readonly string[]).includes(v))throw Error('Invalid '+k);where.push(column+' = '+bind(v));}
 const like=(s:string)=>'%'+s.replace(/[\\%_]/g,'\\$&')+'%';
 if(value('customer'))where.push("COALESCE(u.name,'Guest') ILIKE "+bind(like(value('customer')))+" ESCAPE '\\'");
 if(value('query'))where.push('(e.original_query ILIKE '+bind(like(value('query')))+" ESCAPE '\\' OR e.normalized_query ILIKE "+bind(like(value('query')))+" ESCAPE '\\' OR e.food ILIKE "+bind(like(value('query')))+" ESCAPE '\\' OR e.category ILIKE "+bind(like(value('query')))+" ESCAPE '\\')");
 if(value('diagnosticReason')){if(!(diagnosticReasons as readonly string[]).includes(value('diagnosticReason')))throw Error('Invalid diagnostic reason');where.push("(e.payload->'diagnostics'->>'primaryReason'="+bind(value('diagnosticReason'))+" OR e.payload->'diagnostics'->'contributingReasons' @> "+bind(JSON.stringify([value('diagnosticReason')]))+"::jsonb)");}
 if(value('term'))where.push("COALESCE(NULLIF(e.food,''),NULLIF(e.normalized_query,''),'[unrecognized]') = "+bind(value('term')));
 if(value('availability')){if(!(availability as readonly string[]).includes(value('availability')))throw Error('Invalid availability');where.push('e.availability @> '+bind(JSON.stringify([value('availability')]))+'::jsonb');}
 if(value('reviewed')){if(!['yes','no'].includes(value('reviewed')))throw Error('Invalid review state');where.push(value('reviewed')==='yes'?'e.review_revision>0':'e.review_revision=0');}
 if(tab==='zero')where.push("e.outcome='ZERO_RESULTS'");
 if(tab==='misses')where.push("e.failure='ITEM_EXISTS_BUT_SEARCH_MISSED'");
 if(tab==='gaps')where.push("e.failure='ITEM_NOT_IN_CATALOG' AND e.verification='verified'");
 if(tab==='voice')where.push("e.source='VOICE' AND (e.failure IN ('SPEECH_RECOGNITION_UNCERTAIN','NORMALIZATION_OR_TRANSLITERATION_FAILURE') OR e.payload->'diagnostics'->>'speechUncertain'='true')");
 if(tab==='review')where.push('e.review_revision=0');
 if(tab==='not-found')where.push("e.outcome IN ('ZERO_RESULTS','CLARIFICATION_REQUIRED')");
 return {params,where:where.join(' AND '),order:`${sorts[sort]} ${direction} NULLS LAST, e.created_at ${direction}, e.event_id ${direction}`,page,size,offset:(page-1)*size,tab,sort,direction};
}
