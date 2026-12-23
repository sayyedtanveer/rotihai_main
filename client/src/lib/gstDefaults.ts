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
