import { allocateGstDiscount, calculateGstLine, type GstRuleVersion } from "./businessGstCalculation";

export type InvoiceTaxRule = GstRuleVersion & {
  category: string;
  issuer: {name:string;address:string;gstin:string;fssai?:string};
  irnRequired:boolean;
  discountTreatment:"reduce_taxable_value"|"no_discount_allowed";
};
export type InvoiceLine = {
  id:string; description:string; quantity:number; code:string; ruleId:string; rateBps:number;
  grossPaise:number; discountPaise:number; taxablePaise:number; cgstPaise:number;
  sgstPaise:number; utgstPaise:number; igstPaise:number; totalPaise:number;
};
type SourceLine={id:string;description:string;quantity:number;grossPaise:number;rule:InvoiceTaxRule;couponEligible:boolean};
export type InvoiceJurisdiction="cgst_sgst"|"cgst_utgst"|"igst";
export function calculateInvoiceLines(
  sources: SourceLine[], discount: number, jurisdiction:InvoiceJurisdiction | ((rule: InvoiceTaxRule) => InvoiceJurisdiction), supplyDay:string,
) {
  if (!sources.length) throw new Error("A saved supply line is required.");
  const allocated=allocateGstDiscount(sources.map(line=>({
    id:line.id,grossPaise:line.grossPaise,
    eligible:line.couponEligible && line.rule.discountTreatment==="reduce_taxable_value",
  })),discount);
  return sources.map(({rule,description,quantity,id,grossPaise})=>{
    const result=calculateGstLine({rules:[rule],supplyKey:rule.supplyKey,supplyDay,grossPaise,
      eligibleDiscountPaise:allocated.get(id)!,jurisdiction:typeof jurisdiction==="string" ? jurisdiction : jurisdiction(rule)});
    return {
      id, description, quantity, code:rule.classificationCode, ruleId:rule.id, rateBps:rule.rateBps,
      grossPaise, discountPaise:result.eligibleDiscountPaise, taxablePaise:result.taxablePaise,
      cgstPaise:result.cgstPaise, sgstPaise:result.sgstPaise, utgstPaise:result.utgstPaise,
      igstPaise:result.igstPaise, totalPaise:result.totalPaise,
    };
  });
}

export function creditInvoiceLines(original:InvoiceLine[], previous:InvoiceLine[], refundPaise:number) {
  const grossFields=["taxablePaise","cgstPaise","sgstPaise","utgstPaise","igstPaise"] as const;
  const remaining = original.map(line=>({
    line,
    available: grossFields.map(field=>{
      const value=line[field]-previous.filter(prior=>prior.id===line.id).reduce((sum,prior)=>sum+prior[field],0);
      if(!Number.isSafeInteger(value)||value<0) throw new Error("Prior adjustments exceed the original tax basis.");
      return {field,value};
    }),
  }));
  const weights=remaining.flatMap(({line,available})=>available.map(({field,value})=>({
    id:line.id+":"+field,grossPaise:value,eligible:true,
  })));
  const allocated=allocateGstDiscount(weights,refundPaise);
  return remaining.map(({line})=>{
    const amounts=Object.fromEntries(grossFields.map(field=>[field,allocated.get(line.id+":"+field) ?? 0])) as Pick<InvoiceLine,typeof grossFields[number]>;
    const totalPaise=Object.values(amounts).reduce((sum,value)=>sum+value,0);
    return {...line,...amounts,...("gstPaise" in line?{gstPaise:totalPaise-amounts.taxablePaise}:{}),grossPaise:totalPaise,discountPaise:0,totalPaise};
  }).filter(line=>line.totalPaise>0);
}

export function invoiceFinancialYear(day:string) {
  const [year,month]=day.split("-").map(Number);
  return month>=4 ? year : year-1;
}
