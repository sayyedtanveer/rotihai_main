import { enforceTaxCoverage,resolveScope,type Item } from "./gstResolution";
import { db, sql } from "@shared/db";
import type { CheckoutTaxes, CheckoutTaxLine } from "@shared/checkoutTaxContract";
import { calculateInvoiceLines } from "./businessInvoiceModel";
import { parseApprovedGstRule } from "./businessGstRegistry";

const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const indiaGstDay = (time: Date) => calendar.format(time);
export class CheckoutTaxUnavailable extends Error {}
export class PendingFeeTax extends CheckoutTaxUnavailable {
  constructor(public estimate: {pendingCharges:string[];subtotalPaise:number; deliveryFeePaise:number; platformFeePaise:number; discountPaise:number; foodTax:CheckoutTaxes}) {
    super("We’re checking tax on fees. Please retry before paying.");
  }
}

type QuoteLine = Item & { id: string; variantId?: string; name: string; quantity: number; lineTotalPaise: number };
type TaxInput = {
  deliveryProvider?:"company"|"partner";
  chefId: string; pincode: string; items: QuoteLine[]; deliveryFee: number; platformFee: number;
  discount: number; deferred: boolean; needsHybridFinanceReview: boolean; promoWithCoupon: boolean;
};

export async function calculateCheckoutTax(connection: Pick<typeof db, "execute">, input: TaxInput, now = new Date()): Promise<CheckoutTaxes | undefined> {
  // Legacy installations may predate both tables. A partial install or read failure must block quoting.
  const schema = (await connection.execute(sql`SELECT to_regclass('public.business_gst_rules') IS NULL AND
    to_regclass('public.business_gst_approvals') IS NULL AS absent`)).rows[0];
  const strict=enforceTaxCoverage();
  if (schema?.absent === true) {
    if(strict)throw new CheckoutTaxUnavailable("Tax coverage unavailable.");
    return undefined;
  }
  const supplyDay = indiaGstDay(now);
  // Resolve kitchen participation and current coverage in one snapshot. An expired or
  // incomplete policy must never turn a participating kitchen back into legacy pricing.
  const { rows } = strict ? await connection.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON r.id=a.rule_id
    WHERE r.facts->'checkout'->>'chefId'=${input.chefId} OR r.facts ? 'automatic'`) : await connection.execute(sql`WITH approved AS (
    SELECT r.id,r.supply_key,r.version,r.valid_from,r.valid_until,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON r.id=a.rule_id
    WHERE r.facts->'checkout'->>'chefId'=${input.chefId}
  ) SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,r.approval_reference
    FROM (SELECT 1 WHERE EXISTS (SELECT 1 FROM approved)) configured LEFT JOIN approved r
    ON r.facts->'checkout'->'pincodes' ? ${input.pincode}
      AND r.valid_from<=${supplyDay}::date AND (r.valid_until IS NULL OR r.valid_until>${supplyDay}::date)
    ORDER BY r.supply_key,r.version`);
  if(!rows.length && strict)throw new CheckoutTaxUnavailable("Finance review required before checkout.");
  if (!rows.length) return undefined;
  if (!rows[0].id) throw new CheckoutTaxUnavailable("No approved GST coverage for this delivery address and date.");
  if (input.deferred || input.needsHybridFinanceReview || input.promoWithCoupon) {
    throw new CheckoutTaxUnavailable("An independently verified tax policy is required for this scheduled order, delivery arrangement or promotion.");
  }
  const rules = rows.map(parseApprovedGstRule);
  const context=strict?await Promise.all([
    (await import("./partnerFinance")).profiles(connection,supplyDay,input.chefId),
    (await import("./businessGstRegistry")).currentTaxCompany(connection)
  ]):undefined;
  function assigned(charge: CheckoutTaxLine["charge"], item?: Item) {
    const itemId=item?.id;
    if(context){
      const [[profile],company]=context;
      if(!profile)throw new CheckoutTaxUnavailable("Partner verification pending.");
      try{
        const rule=resolveScope(rules,profile,company,supplyDay,input.pincode,charge,item,input.deliveryProvider);
        return {...rule,checkout:rule.checkout!};
      }catch{throw new CheckoutTaxUnavailable("Tax coverage requires Finance review. Please try again later.")}
    }
    const matches = rules.filter(rule => rule.checkout?.charge === charge && (!itemId || rule.checkout.productIds.includes(itemId)));
    if (matches.length !== 1) throw new CheckoutTaxUnavailable("A product or charge needs exactly one approved GST classification for this delivery address.");
    const rule = matches[0];
    if (charge === "food" && rule.supplierId !== input.chefId) throw new CheckoutTaxUnavailable("The approved food supplier does not match this kitchen.");
    if(rule.checkout?.treatment!=="taxable"||rule.rateBps<=0)
      throw new CheckoutTaxUnavailable("Finance needs to confirm the document for this supply before payment.");
    return { ...rule, checkout: rule.checkout! };
  }
  const sources = input.items.map((item,index) => ({
    id: "item-" + (index + 1), description: item.name, quantity: item.quantity, grossPaise: item.lineTotalPaise,
    rule: assigned("food", item), couponEligible: true,
  }));
  // Reconcile food alone when fee coverage is incomplete. Never issue this as a payable quote.
  const pending=(charge:"delivery"|"platform")=>{
    try{assigned(charge);return false}catch(error){if(error instanceof CheckoutTaxUnavailable)return true;throw error}
  };
  const pendingCharges=(["delivery","platform"] as const).filter(charge=>
    (charge==="delivery"?input.deliveryFee:input.platformFee)>0&&pending(charge));
  const incomplete=pendingCharges.length>0;
  if (!incomplete && input.deliveryFee) sources.push({ id: "delivery", description: "Delivery", quantity: 1,
    grossPaise: input.deliveryFee, rule: assigned("delivery"), couponEligible: false });
  if (!incomplete && input.platformFee) sources.push({ id: "platform", description: "Platform fee", quantity: 1,
    grossPaise: input.platformFee, rule: assigned("platform"), couponEligible: false });
  const byRule = new Map(sources.map(source => [source.rule.id, source.rule]));
  const linked=sources.filter(s=>s.rule.binding);
  if(linked.length&&!context){
    const {profiles}=await import("./partnerFinance");
    const [profile]=await profiles(connection,supplyDay,input.chefId);
    if(!profile?.view.version||linked.some(s=>s.rule.binding!.profileVersion!==profile.view.version)){
      throw new CheckoutTaxUnavailable("The Partner tax profile changed or expired. Finance review is required.");
    }
  }
  let lines: CheckoutTaxLine[];
  try {
    lines = calculateInvoiceLines(sources, input.discount, rule => byRule.get(rule.id)!.checkout.jurisdiction, supplyDay)
      .map(line => {
        const rule = byRule.get(line.ruleId)!;
        return { ...line, ...(rule.binding||strict?{policy:rule.binding,issuerId:rule.issuerId,supplierId:rule.supplierId}:{}), charge: rule.checkout.charge, inclusive: rule.inclusive, treatment: rule.checkout.treatment,
          sourceUrl: rule.checkout.sourceUrl, liablePartyId: rule.liablePartyId, section95: rule.section95,
          ruleVersion: rule.version, placeOfSupply: rule.checkout.placeOfSupply, issuer: rule.issuer,
          irnRequired: rule.irnRequired, gstPaise: line.cgstPaise + line.sgstPaise + line.utgstPaise + line.igstPaise };
      });
  } catch { throw new CheckoutTaxUnavailable("The approved rules cannot reconcile the current discount and tax basis."); }
  const includedPaise = lines.reduce((sum,line) => sum + (line.inclusive ? line.gstPaise : 0), 0);
  const additionalPaise = lines.reduce((sum,line) => sum + (line.inclusive ? 0 : line.gstPaise), 0);
  const gstPaise = includedPaise + additionalPaise;
  if (![includedPaise, additionalPaise, gstPaise].every(Number.isSafeInteger) ||
      lines.reduce((sum,line) => sum + line.totalPaise, 0) !==
      sources.reduce((sum,line) => sum + line.grossPaise, 0) - input.discount + additionalPaise) {
    throw new CheckoutTaxUnavailable("GST could not be reconciled to this order.");
  }
  const tax: CheckoutTaxes = { version: 1, supplyDay, lines, gstPaise, includedPaise, additionalPaise };
  if(incomplete) throw new PendingFeeTax({pendingCharges,
    subtotalPaise:input.items.reduce((sum,item)=>sum+item.lineTotalPaise,0),
    deliveryFeePaise:input.deliveryFee, platformFeePaise:input.platformFee, discountPaise:input.discount, foodTax:tax
  });
  return tax;
}
