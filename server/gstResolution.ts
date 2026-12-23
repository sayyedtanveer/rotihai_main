import type {parseApprovedGstRule} from "./businessGstRegistry";
import {checkProfile,type partnerTaxProfile} from "./partnerTaxProfile";

type Rule=ReturnType<typeof parseApprovedGstRule>;
type Profile=ReturnType<typeof partnerTaxProfile>;
export type Company={fssai?:string;entity:string;name:string;gstin:string;address:string};
export type Item={id:string;categoryId?:string;variantId?:string};
export type Charge="food"|"delivery"|"platform";
export function enforceTaxCoverage(){return process.env.ROTIHAI_TAX_RESOLUTION==="enforce"}
export function resolveScope(rules:Rule[],profile:Profile,company:Company|undefined,day:string,
  pin:string,charge:Charge,item?:Item,delivery?:"company"|"partner"){
 const {chefId,version}=profile.view;
 if(!version || !profile.issuer)throw Error("Verify Partner tax profile");
 const provider=charge==="food"?"partner":charge==="platform"?"company":delivery;
 if(!provider)throw Error("Confirm delivery supplier");
 const scoped:Rule[]=[],defaults:Rule[]=[];
 let expired=false,scheduled=false;
 for(const r of rules){
  if(!r.approvalReference||r.status!=="approved")continue;
  const a=r.automatic,c=r.checkout,p=r.policy,m=r.documentation;
  if(c){
   if(c.chefId!==chefId||c.charge!==charge||!c.pincodes.includes(pin)||
     (charge==="food"&&(!item||!c.productIds.includes(item.id))))continue;
  }else{
   if(!a||!p||!m||!a.pincodes.includes(pin)||a.provider!==provider)continue;
   const kind=r.category==="delivery_service"?"delivery":r.category==="platform_service"?"platform":"food";
   if(kind!==charge)continue;
   if(charge==="food"){
    const key=a.match==="variant"?item?.variantId:a.match==="product"?item?.id:item?.categoryId;
    if(!key||!a.ids.includes(key))continue;
   }
   if(!checkProfile(profile,p,r))continue;
   if(p.issuerRole==="partner"&&r.issuerId!==chefId)throw Error("Partner issuer mismatch");
   if(a.provider==="partner"&&r.supplierId!=="verified-partner")throw Error("Verify Partner supplier");
  }
  if(r.from>day){scheduled=true;continue}
  if(r.until&&r.until<=day){expired=true;continue}
  if(c){
   if(r.binding&&r.binding.profileVersion!==version)throw Error("Reapprove changed Partner profile");
   scoped.push(r);continue;
  }
  if(!a||!p||!m)continue;
  if(a.document!=="tax_invoice"||m.treatment!=="taxable"||r.irnRequired)throw Error("Finance review required for document treatment");
  if(!company||r.liablePartyId!==company.entity||r.issuerId!==company.entity||!["operator","platform"].includes(p.issuerRole))throw Error("Verify issuer authority");
  defaults.push({...r,supplierId:provider==="partner"?chefId:r.supplierId,
   binding:{policyId:r.id,policyVersion:r.version,profileVersion:version},
   checkout:{charge,chefId,productIds:item?[item.id]:[],pincodes:[pin],placeOfSupply:m.placeOfSupply,
    jurisdiction:m.jurisdiction,treatment:m.treatment,sourceUrl:m.sourceUrl,sourceEffectiveDate:m.sourceDate,reportingCategory:r.category}});
 }
 if(scoped.length>1||defaults.length>1)throw Error("Conflicting approved "+charge+" rules");
 // Only a matching approved default can replace a named individual rule.
 // For every other item, date and Partner the original decision remains in force.
 const prior=scoped[0],shared=defaults[0];
 const replace=prior&&shared?.automatic?.replaces?.includes(prior.id);
 if(prior&&shared){
   if(replace){
     if(shared.automatic?.allowedExceptions.includes(prior.id)||prior.category!==shared.category||
       prior.checkout?.jurisdiction!==shared.checkout?.jurisdiction||prior.supplierId!==shared.supplierId)
       throw Error("Review replacement classification and supplier");
   }else if(!shared.automatic?.allowedExceptions.includes(prior.id))
     throw Error("Unapproved exception to shared "+charge+" policy");
 }
 const selected=replace?shared:prior??shared;
 if(!selected)throw Error((expired?"Expired ":scheduled?"Future ":"Missing ")+charge+" classification for PIN "+pin);
 if(!selected.checkout||selected.checkout.treatment!=="taxable"||selected.rateBps<=0||selected.irnRequired)
   throw Error("Finance review required for document treatment");
 const supplier=provider==="partner"?chefId:company?.entity;
 if(!supplier||selected.supplierId!==supplier)throw Error("Verify "+charge+" supplier");
 if(defaults.length&&scoped.length&&defaults[0].checkout?.placeOfSupply!==selected.checkout.placeOfSupply)throw Error("Review exception jurisdiction");
 if(selected.issuerId===chefId){
   if(selected.issuer.gstin!==profile.issuer.gstin||selected.issuer.name!==profile.issuer.name||(selected.issuer.fssai&&selected.issuer.fssai!==profile.issuer.fssai))throw Error("Verify Partner issuer");
 }else if(!company||selected.issuerId!==company.entity||selected.issuer.gstin!==company.gstin||
    selected.issuer.name!==company.name||selected.issuer.address!==company.address||(selected.issuer.fssai&&selected.issuer.fssai!==company.fssai))throw Error("Verify company issuer");
 if(selected.liablePartyId!==chefId&&selected.liablePartyId!==company?.entity)throw Error("Verify tax responsibility");
 return selected;
}
