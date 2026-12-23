import type { Values } from "./financeTemplates";

// Virtual proposals. Loading Finance or restarting the API must never write an approval or a draft.
export const chargeRows = [
  ["Prepared food", "food", "restaurant_service"],
  ["Delivery", "delivery", "delivery_service"],
  ["Platform fee", "packaging", "platform_service"],
  ["Partner commission", "commission", "commission"],
  ["Packaged food", "food", "packaged_goods"],
] as const;

const proposals: Record<string, { key: string; rate: string; hint: string }> = {
  restaurant_service: {key:"RH-FOOD", rate:"5", hint:"Qualifying prepared meals only. Confirm service classification, premises, ITC and operator liability."},
  delivery_service: {key:"RH-DELIVERY", rate:"18", hint:"Only separately taxable delivery. Verify supplier, applicable rate and whether the fee is part of the meal."},
  platform_service: {key:"RH-PLATFORM", rate:"18", hint:"Only when a customer fee applies. This does not enable that fee."},
  commission: {key:"RH-COMMISSION", rate:"18", hint:"Partner invoice only. Use the documented commission, never the menu price difference."},
};

type RecordRow = Record<string,unknown>;
export function gstSetup(category:string, rows:RecordRow[]) {
  const choices=rows.filter(r=>{
    const facts=r.facts as RecordRow|undefined;
    return r.category===category && !facts?.checkout && (facts?.policy || category==="commission");
  });
  // Retain pending, expired, rejected and withdrawn decisions in the operator's history.
  const entry=Object.hasOwn(proposals,category)?proposals[category]:undefined;
  const missing=entry && !choices.length && !rows.some(r=>r.supply_key===entry.key);
  return {choices, proposal:missing?entry:undefined, hint:entry?.hint??"Use a separately verified goods classification."};
}

export function newPolicy(template:string, category:string, rows:RecordRow[], customName:string):Values {
  const {proposal}=gstSetup(category,rows);
  const invoice=category==="commission";
  return {
    template,category,version:"1",supplyKey:proposal?.key??customName,
    ...(invoice?{scope:"billing"}:{scope:"global",assignment:"auto"}),
    ...(template==="food"?{mapping:"category"}:{}),
    ...(proposal?{proposed:proposal.key,rate:proposal.rate,treatment:"taxable",
      ...(!invoice?{documentModel:"tax_invoice",partnerType:"both"}:{})}:{}),
  };
}

export type SetupContext = {
  day:string;
  rows:Array<{
    active:boolean;version?:string;registration?:string;stateCode?:string;constitution?:string;
    coverage?:{servicePins?:string[];categoryIds?:string[];deliveryProvider?:string;platform?:boolean};
  }>;
};

// Project fresh drafts from existing verified sources. Never mutate resumed or custom work.
export function prepareDefaults(seed:Values,ctx?:SetupContext,company?:Values,approved:RecordRow[]=[]):Values {
  if(!seed.proposed||proposals[seed.category]?.key!==seed.proposed)return seed;
  const draft={...seed};
  const profiles=(ctx?.rows??[]).filter(p=>p.active&&p.version);
  const distinct=(xs:string[])=>[...new Set(xs)].sort();
  const shared=(xs:(string|undefined)[])=>xs.length&&xs.every(x=>x&&x===xs[0])?xs[0]:undefined;
  const invoice=seed.category==="commission";
  const platform=seed.category==="platform_service";
  if(!invoice){
    for(const field of ["registration","stateCode","constitution"] as const){
      const value=shared(profiles.map(p=>p[field]));
      if(value)draft[field]=value;
    }
    // Avoid creating a cross-state PIN union or assigning an unknown delivery supplier.
    if(draft.stateCode&&profiles.every(p=>p.coverage?.servicePins?.length)){
      draft.pincodes=distinct(profiles.flatMap(p=>p.coverage!.servicePins!)).join(",");
    }
    if(seed.category==="restaurant_service"){
      // Highlight available menu candidates. A menu category alone is not a tax classification.
      draft.candidateIds=distinct(profiles.flatMap(p=>p.coverage?.categoryIds??[])).join(",");
    }
    if(platform&&profiles.length&&profiles.every(p=>p.coverage?.platform===false))draft.feeDisabled="yes";
    if(seed.category==="delivery_service"&&shared(profiles.map(p=>p.coverage?.deliveryProvider))==="company")
      draft.provider="company";
  }
  if(company?.entity&&company.gstin&&company.name&&company.address){
    if(invoice||platform||draft.provider==="company")draft.supplierId=company.entity;
    if(invoice||platform){
      Object.assign(draft,{issuerId:company.entity,name:company.name,address:company.address,
        gstin:company.gstin,fssai:company.fssai??"",liablePartyId:company.entity});
      if(platform)Object.assign(draft,{issuerRole:"platform",reporterId:company.entity,payeeId:company.entity});
    }
  }
  // A prior, independently approved decision can suggest jurisdiction for the same
  // charge, issuer and service area only. A registration address is not a supply location.
  if(draft.pincodes&&company?.gstin){
    const pins=draft.pincodes.split(",");
    const decisions=approved.flatMap(row=>{
      const facts=row.facts as RecordRow|undefined;
      const scope=facts?.checkout as RecordRow|undefined;
      if(!row.approved_by||!row.prepared_by||row.approved_by===row.prepared_by||
        facts?.category!==seed.category||(facts.issuer as Values)?.gstin!==company.gstin||
        !Array.isArray(scope?.pincodes)||!scope.pincodes.some(pin=>pins.includes(pin)))return [];
      return [scope];
    });
    const place=shared(decisions.map(s=>s.placeOfSupply as string));
    const jurisdiction=shared(decisions.map(s=>s.jurisdiction as string));
    if(place&&jurisdiction&&pins.every(pin=>decisions.some(s=>(s.pincodes as string[]).includes(pin)))){
      draft.placeOfSupply=place;draft.jurisdiction=jurisdiction;
    }
  }
  return draft;
}
