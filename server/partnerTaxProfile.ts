import { z } from "zod";
import { digest, openEvidence } from "./onboardingPrivateData";
import { stepData } from "@shared/onboardingFields";

export const profileSteps = ["legal_identity","business_profile","confirmed_kitchen","tax_profile","fssai_standing"] as const;
type Step = typeof profileSteps[number];
export type ProfileSource = {
  chefId:string; name:string; kind:string|null; active:boolean; caseId:string|null; approval:string|null; state:string|null;
  steps:Partial<Record<Step,{revision:number;outcome:string|null;proof:string|null;data:Parameters<typeof openEvidence>[0]}>>;
};
export type PartnerTaxProfile = {
  chefId:string; name:string; active:boolean; partnerType:"HOME_CHEF"|"RESTAURANT"|"UNKNOWN"; status:string;
  version?:string; registration?:string; stateCode?:string; constitution?:string;
};
export function partnerTaxProfile(row:ProfileSource,day:string,previewActivation=false) {
  const view:PartnerTaxProfile={chefId:row.chefId,name:row.name,active:row.active,partnerType:row.kind==="home"?"HOME_CHEF":row.kind==="restaurant"?"RESTAURANT":"UNKNOWN",status:"Missing"};
  function stop(status:string){view.status=status;return {view,issuer:undefined};}
  if(!row.caseId)return stop("Missing");
  if(row.approval==="suspended")return stop("Suspended");
  if(view.partnerType==="UNKNOWN")return stop("Check Partner type");
  const values:Partial<Record<Step,Record<string,any>>>={};
  const versions:number[]=[];
  for(const key of profileSteps){
    const step=row.steps[key];
    if(!step)return stop("Missing "+key.replaceAll("_"," "));
    if(step.outcome!=="verified")return stop(step.outcome? "Correction needed":"Verification pending");
    if((step.proof || ["legal_identity","fssai_standing"].includes(key))&&step.proof!=="clean")return stop("Evidence pending");
    try {
      const bytes=openEvidence(step.data,"step:"+row.caseId+":"+key+":"+step.revision);
      values[key]=stepData[key].parse(JSON.parse(bytes.toString("utf8")));
    }catch{return stop("Check protected details");}
    versions.push(step.revision);
  }
  const tax=values.tax_profile!, legal=values.legal_identity!, licence=values.fssai_standing!;
  if(!legal.constitution)return stop("Add legal constitution");
  if(!legal.authorizedName)return stop("Add authorized signatory");
  if(!tax.stateCode)return stop("Add business state code");
  view.constitution=legal.constitution; view.stateCode=tax.stateCode;
  view.registration=tax.gstRegistered?tax.registrationType:"unregistered";
  if(tax.gstRegistered && (!tax.registrationType||!tax.registeredFrom||row.steps.tax_profile?.proof!=="clean"||
    !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(tax.gstin)))return stop("Check registration proof");
  if(tax.registeredFrom>day)return stop("Scheduled");
  if(tax.registrationUntil<=day||licence.expiryDate<day)return stop("Expired");
  view.status="Verified";
  if(!row.active||row.approval!=="active"){
    const status=row.approval==="approved"?"Approved":"Activation pending";
    if(!previewActivation||!["approved","pending"].includes(row.approval??""))return stop(status);
    view.status=status;
  }
  view.version=digest(JSON.stringify([row.chefId,row.kind,row.caseId,versions]));
  return {view,pickupPin:values.confirmed_kitchen?.kitchenAddress?.pincode as string|undefined,issuer:{name:legal.legalName as string,gstin:tax.gstin as string|undefined,fssai:licence.number as string|undefined}};
}

const reference=z.string().trim().min(1).max(100);
export const policyCriteria=z.object({
  partnerType:z.enum(["HOME_CHEF","RESTAURANT","both"]),constitution:reference,
  registration:z.enum(["unregistered","regular","composition","other"]),stateCode:z.string().regex(/^\d{2}$/),
  issuerRole:z.enum(["partner","platform","operator","other"]),reporterId:reference,payeeId:reference,
  tcs:z.enum(["not_applicable","review_required"])
}).strict();
export const adoption=z.object({policyId:z.string().uuid(),policyVersion:z.number().int().positive(),
  profileVersion:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export function checkProfile(profile:ReturnType<typeof partnerTaxProfile>,policy:z.infer<typeof policyCriteria>,
  input:{issuerId:string;issuer:{name:string;gstin:string;fssai?:string};section95:boolean;liablePartyId:string}) {
  const {view,issuer}=profile;
  if(!issuer||!view.version||view.registration!==policy.registration||view.stateCode!==policy.stateCode||
    view.constitution!==policy.constitution||!(policy.partnerType==="both"||policy.partnerType===view.partnerType))return false;
  if(policy.tcs!=="not_applicable"||input.section95&&(policy.issuerRole!=="operator"||input.issuerId!==input.liablePartyId))return false;
  if(policy.issuerRole==="partner")return input.issuerId===view.chefId&&issuer.gstin===input.issuer.gstin&&
    issuer.name===input.issuer.name&&(!input.issuer.fssai||issuer.fssai===input.issuer.fssai);
  return input.issuerId!==view.chefId;
}

/** Finance uses the same verified inputs before and after activation. */
export function partnerBillingBlocker(approval: string, status: string) {
  if (approval !== "pending" && approval !== "approved") return;
  const expected = approval === "pending" ? "Activation pending" : "Approved";
  if (status !== expected) return "Partner billing - " + status + ". Check the verified onboarding details.";
}
