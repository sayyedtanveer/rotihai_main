import {z} from 'zod';

export const outcomes=['RESULTS_FOUND','ZERO_RESULTS','CLARIFICATION_REQUIRED','SEARCH_ERROR','SEARCH_CANCELLED'] as const;
export const failures=['ITEM_NOT_IN_CATALOG','ITEM_EXISTS_BUT_SEARCH_MISSED','SPEECH_RECOGNITION_UNCERTAIN','NORMALIZATION_OR_TRANSLITERATION_FAILURE','CATEGORY_OR_SCOPE_MISMATCH','EXPLICIT_CONSTRAINT_EXCLUSION','TECHNICAL_ERROR','UNKNOWN_OR_NEEDS_REVIEW'] as const;
export const verdicts=['CORRECT_RESULT','RELEVANT_PRODUCT_MISSED','ITEM_NOT_IN_CATALOG','SPEECH_RECOGNITION_ISSUE','WRONG_INTERPRETATION','CONSTRAINT_HANDLING_ISSUE','UNKNOWN'] as const;
export const availability=['AVAILABLE','OUT_OF_STOCK','RESTAURANT_CLOSED','RESTAURANT_INACTIVE','PRODUCT_UNAVAILABLE','UNVERIFIED'] as const;
export const diagnosticReasons=['POSSIBLE_CATALOG_GAP','POSSIBLE_ENGINE_MISS','MISSING_METADATA','ASR_UNCERTAIN','LOCATION_EXCLUDED','UNAVAILABLE','RESTRICTION_UNVERIFIED','INFRASTRUCTURE','AMBIGUOUS','NO_MATCH','NONE'] as const;
const short=z.string().max(160),text=z.string().max(1000),ids=z.array(short).max(200),count=z.number().int().nonnegative().max(100000);
const references=z.object({productIds:z.array(short).max(20),categoryIds:z.array(short).max(20),restaurantIds:z.array(short).max(50)}).strict();
const diagnosticsSchema=z.object({candidateCount:count.optional(),rejections:z.record(count).refine(v=>Object.keys(v).length<=20).optional(),speechUncertain:z.boolean().optional(),errorCode:z.enum(['CATALOG_REFRESH','SEARCH_EXECUTION','CANCELLED']).optional(),
 vocabularyVersion:short.optional(),primaryReason:z.enum(diagnosticReasons).optional(),contributingReasons:z.array(z.enum(diagnosticReasons)).max(11).optional(),stages:z.object({catalogCount:count,eligibleCount:count,indexCandidateCount:count,recoveryCandidateCount:count,retainedCount:count,scopedCandidateCount:count.optional(),missingFactCount:count.optional(),nonCompliantCount:count.optional()}).strict().optional(),
 catalog:z.object({completeness:z.enum(['complete','partial','unknown']),scope:z.enum(['area','global']),revision:short,fresh:z.boolean()}).strict().optional(),recognition:z.object({uncertain:z.boolean(),final:z.boolean().optional(),ended:z.boolean().optional()}).strict().optional(),catalogReferences:references.optional(),
 correction:z.object({suggestedIdentity:short.optional(),method:short,confidence:z.number().min(0).max(1),requiresConfirmation:z.boolean(),productIds:z.array(short).max(20),categoryIds:z.array(short).max(20).optional()}).strict().optional(),recoveryTruncated:z.boolean().optional(),privacy:z.literal('structured-v2').optional(),omittedConstraintValues:count.optional()
}).strict();
export const eventSchema=z.object({
 eventId:z.string().uuid(),attemptId:z.string().uuid(),occurredAt:z.string().datetime(),consentVersion:z.literal('search-analytics-v1'),
 source:z.enum(['TEXT','VOICE']),originalQuery:text,normalizedQuery:text,food:short.default(''),category:short.default(''),restaurant:short.default(''),
 intent:short.default(''),constraints:z.object({price:z.object({min:z.number().finite().nonnegative().optional(),max:z.number().finite().nonnegative().optional(),minInclusive:z.boolean().optional(),maxInclusive:z.boolean().optional()}).strict().optional(),diet:z.enum(['veg','nonveg']).optional(),budget:z.number().finite().nonnegative().optional(),requirements:z.array(z.object({kind:short,value:short}).strict()).max(30).default([]),excludedDishes:z.array(short).max(30).default([])}).strict(),
 outcome:z.enum(outcomes),productCount:z.number().int().min(0).max(100000),restaurantCount:z.number().int().min(0).max(100000),
 products:z.array(z.object({id:short,name:short,restaurantId:short,availability:z.array(z.enum(availability)).max(6)}).strict()).max(20),
 durationMs:z.number().finite().min(0).max(300000),engineDurationMs:z.number().finite().min(0).max(300000).optional(),searchVersion:short,appVersion:short,platform:z.enum(['android','ios','web','unknown']),
 catalogVersion:short.default('unavailable'),scope:z.object({restaurantIds:ids,categoryIds:ids,complete:z.boolean()}).strict(),
 clarification:text.default(''),diagnostics:diagnosticsSchema.default({}),
}).strict().superRefine((v,c)=>{
 if((v.outcome==='RESULTS_FOUND')!==(v.productCount>0))c.addIssue({code:z.ZodIssueCode.custom,message:'Outcome must agree with discovered products'});
 if(v.restaurantCount>v.productCount||v.products.length>v.productCount)c.addIssue({code:z.ZodIssueCode.custom,message:'Invalid result counts'});
});
export type SearchEvent=z.infer<typeof eventSchema>;
/** Redaction remains for authorized review notes; search utterances are never retained. */
export function redact(value:string){return value
 .replace(/\b(?:bearer\s+)[A-Za-z0-9._~-]+/gi,'[REDACTED TOKEN]')
 .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[REDACTED TOKEN]')
 .replace(/\b(?:otp|password|passcode|pin|token|cvv|upi\s*pin)\s*(?:is|hai|[:=])?\s*\S+/gi,'[REDACTED SECRET]')
 .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[REDACTED EMAIL]')
 .replace(/(?:\+?\d[\s-]*){10,19}/g,'[REDACTED NUMBER]');}
// Privacy allowlist, not a search dictionary: unknown values remain counted and are omitted.
const safeValues=new Set('onion garlic peanut nuts dairy milk egg gluten wheat soy sesame potato tomato okra eggplant curd veg nonveg vegan jain halal sweet sour savoury spicy chatpata mild medium hot soft crispy crunchy creamy steamed fried grilled baked breakfast lunch dinner snack chinese indian italian mexican small medium large regular'.split(' '));
const safeKinds=new Set('taste spice cuisine style dietary exclusion dishType ingredient texture portion'.split(' '));
const safeRejections=new Set('constraint-not-met scope offer variant-identity invalid-price identity diet budget price requirement unverified availability stock-or-variant-scope restaurant location category excluded-dish'.split(' '));
export type CatalogEvidence={products:{id:string;name:string;restaurantId:string;categoryId:string}[];categories:{id:string;name:string}[];restaurants:{id:string;name:string}[]};
export function sanitizeEvent(event:SearchEvent,trusted:CatalogEvidence={products:[],categories:[],restaurants:[]}):SearchEvent{
 const p=new Map(trusted.products.map(x=>[x.id,x])),c=new Map(trusted.categories.map(x=>[x.id,x])),k=new Map(trusted.restaurants.map(x=>[x.id,x]));
 const d=event.diagnostics,refs=d.catalogReferences,knownIds=(values:string[],known:Map<string,unknown>,max:number)=>Array.from(new Set(values.filter(id=>known.has(id)))).slice(0,max);
 const productIds=knownIds(refs?.productIds||event.products.map(x=>x.id),p,20),categoryIds=knownIds(refs?.categoryIds||event.scope.categoryIds,c,20),restaurantIds=knownIds(refs?.restaurantIds||event.scope.restaurantIds,k,50);
 let omitted=0;
 const requirements=event.constraints.requirements.map(x=>{const known=safeValues.has(x.value)&&safeKinds.has(x.kind);if(!known)omitted++;return{kind:safeKinds.has(x.kind)?x.kind:'unresolved',value:known?x.value:'[not collected]'};});
 const revision=(v:string)=>/^(?:catalog-)?[a-f0-9]{1,64}$/i.test(v)?v:'unknown';
 const correction=d.correction?{...d.correction,method:['exact','partial','plural','fuzzy','phonetic','bounded-fuzzy','catalog-fuzzy','catalog-spelling','bounded-catalog-spelling','bounded-catalog-phrase-spelling','controlled-preference-spelling'].includes(d.correction.method)?d.correction.method:'catalog-supported',suggestedIdentity:undefined,productIds:knownIds(d.correction.productIds,p,20),categoryIds:knownIds(d.correction.categoryIds||[],c,20)}:undefined;
 return {...event,originalQuery:'',normalizedQuery:'',food:productIds.length?redact(p.get(productIds[0])!.name).slice(0,160):'',category:categoryIds.length?redact(c.get(categoryIds[0])!.name).slice(0,160):'',restaurant:restaurantIds.length?redact(k.get(restaurantIds[0])!.name).slice(0,160):'',
 intent:['DISH_SEARCH','CATEGORY_DISCOVERY','RESTAURANT_DISCOVERY','RESTAURANT_BY_DISH','BROWSE_ALL','CLARIFICATION_REQUIRED'].includes(event.intent)?event.intent:'',clarification:'',
 constraints:{...event.constraints,requirements,excludedDishes:event.constraints.excludedDishes.map(()=> '[not collected]')},
 products:event.products.filter(x=>p.has(x.id)).map(x=>({...x,name:redact(p.get(x.id)!.name).slice(0,160),restaurantId:p.get(x.id)!.restaurantId})),
 searchVersion:/^craving-buddy-[\d.]+-\d{8}$/.test(event.searchVersion)?event.searchVersion:'legacy',appVersion:/^\d+(?:\.\d+){0,3}(?:[-+]\d+)?$/.test(event.appVersion)?event.appVersion:'unknown',catalogVersion:revision(event.catalogVersion),
 scope:{restaurantIds:knownIds(event.scope.restaurantIds,k,200),categoryIds:knownIds(event.scope.categoryIds,c,200),complete:event.scope.complete&&d.catalog?.completeness==='complete'},
 diagnostics:{...d,vocabularyVersion:/^(?:builtin|reviewed-\d{10,16})$/.test(d.vocabularyVersion||'')?d.vocabularyVersion:'unknown',rejections:d.rejections?Object.fromEntries(Object.entries(d.rejections).filter(([key])=>safeRejections.has(key))):undefined,speechUncertain:d.speechUncertain||d.recognition?.uncertain||false,catalog:d.catalog?{...d.catalog,revision:revision(d.catalog.revision)}:undefined,catalogReferences:{productIds,categoryIds,restaurantIds},correction,privacy:'structured-v2',omittedConstraintValues:Math.max(omitted+event.constraints.excludedDishes.length,d.omittedConstraintValues||0)}};
}
export function csvCell(value:unknown){const s=String(value??'');return '"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';}
export const reviewSchema=z.object({verdict:z.enum(verdicts),notes:z.string().max(2000).default(''),expectedRevision:z.number().int().nonnegative(),evidence:z.string().max(2000).default(''),diagnosticFailure:z.enum(['SPEECH_RECOGNITION_UNCERTAIN','NORMALIZATION_OR_TRANSLITERATION_FAILURE','CATEGORY_OR_SCOPE_MISMATCH','EXPLICIT_CONSTRAINT_EXCLUSION','TECHNICAL_ERROR','UNKNOWN_OR_NEEDS_REVIEW']).optional(),verifiedSnapshotScope:z.boolean().default(false),productIds:z.array(short).max(20).default([])}).strict().superRefine((v,c)=>{
 if(v.diagnosticFailure&&v.diagnosticFailure!=='UNKNOWN_OR_NEEDS_REVIEW'&&v.evidence.trim().length<20)c.addIssue({code:z.ZodIssueCode.custom,message:'Diagnostic classification requires supporting evidence'});
 if(['RELEVANT_PRODUCT_MISSED','ITEM_NOT_IN_CATALOG'].includes(v.verdict)&&(!v.verifiedSnapshotScope||v.evidence.trim().length<20||v.verdict==='RELEVANT_PRODUCT_MISSED'&&!v.productIds.length))c.addIssue({code:z.ZodIssueCode.custom,message:'Catalog verdict requires snapshot/scope evidence and missed product IDs where applicable'});
});
