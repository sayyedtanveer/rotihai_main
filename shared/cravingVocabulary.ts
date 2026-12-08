import {z} from 'zod';
export const CRAVING_VOCABULARY_KEY='cravingBuddyVocabularyV1';
const operators=new Set('otp password passcode pin token cvv address phone mobile email allergy allergen safe healthy noAddedSugar noAddedOil not no without with and or except excluding include under below above over minimum maximum less more only strict strictly veg vegetarian nonveg vegan jain halal spicy sweet sour salt sugar oil free low high rs rupee rupees budget nahi nahin bina sirf aur ya kam zyada se ke ki ka mein me chahiye चाहिए नहीं बिना सिर्फ और या कम ज्यादा रुपये चीनी नमक तेल पासवर्ड पता एलर्जी केवल शाकाहारी मांसाहारी'.split(' '));
export function canonicalVocabularyTerm(value:string){return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');}
export function safeVocabularyTerm(value:string){const term=canonicalVocabularyTerm(value),words=term.split(' ');return value===value.trim()&&value.length>=3&&value.length<=80&&/^[\p{L}\p{M} ]+$/u.test(value)&&term.length>=3&&words.length<=8&&words.every(word=>word.length>1&&!operators.has(word));}
export const reviewedVocabularySchema=z.object({version:z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),aliases:z.array(z.object({term:z.string().refine(safeVocabularyTerm,'Use a food-name alias without constraints, operators, numbers or personal details'),kind:z.enum(['product','category','restaurant']),targetIds:z.array(z.string().min(1).max(128).regex(/^[\w.-]+$/)).min(1).max(20).refine(ids=>new Set(ids).size===ids.length)}).strict()).max(200)}).strict().superRefine((value,context)=>{const terms=value.aliases.map(alias=>canonicalVocabularyTerm(alias.term));if(new Set(terms).size!==terms.length)context.addIssue({code:z.ZodIssueCode.custom,message:'Duplicate or ambiguous aliases'});});
export type ReviewedVocabulary=z.infer<typeof reviewedVocabularySchema>;
export const emptyReviewedVocabulary:ReviewedVocabulary={version:'builtin',aliases:[]};
export type VocabularyTarget={kind:'product'|'category'|'restaurant';id:string;name:string};
export function catalogValidatedVocabulary(config:ReviewedVocabulary,targets:VocabularyTarget[]):ReviewedVocabulary{
 const known=new Map(targets.map(target=>[target.kind+':'+target.id,target]));
 const aliases=config.aliases.filter(alias=>{const resolved=alias.targetIds.map(id=>known.get(alias.kind+':'+id));return resolved.every(Boolean)&&new Set(resolved.map(target=>canonicalVocabularyTerm(target!.name))).size===1;});
 return {...config,aliases};
}
