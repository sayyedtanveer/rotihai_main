import { db, sql } from "@shared/db";
import type { CheckoutTaxes, CheckoutTaxLine } from "@shared/checkoutTaxContract";
import { calculateInvoiceLines } from "./businessInvoiceModel";
import { parseApprovedGstRule } from "./businessGstRegistry";
import { financePilot } from "./businessFinanceAccess";

const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const indiaGstDay = (time: Date) => calendar.format(time);
export const checkoutGstEnabled = () => financePilot() && process.env.ROTIHAI_CHECKOUT_GST_ENABLED === "true";
export class CheckoutTaxUnavailable extends Error {}

type QuoteLine = { id: string; variantId?: string; name: string; quantity: number; lineTotalPaise: number };
type TaxInput = {
  chefId: string; pincode: string; items: QuoteLine[]; deliveryFee: number; platformFee: number;
  discount: number; deferred: boolean; needsHybridFinanceReview: boolean; promoWithCoupon: boolean;
};

export async function calculateCheckoutTax(connection: Pick<typeof db, "execute">, input: TaxInput, now = new Date()): Promise<CheckoutTaxes> {
  if (input.deferred || input.needsHybridFinanceReview || input.promoWithCoupon) {
    throw new CheckoutTaxUnavailable("An independently verified tax policy is required for this scheduled order, delivery arrangement or promotion.");
  }
  const supplyDay = indiaGstDay(now);
  const { rows } = await connection.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,
    r.facts,a.approval_reference FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON r.id=a.rule_id
    WHERE r.facts->'checkout'->>'chefId'=${input.chefId} AND r.facts->'checkout'->'pincodes' ? ${input.pincode}
      AND r.valid_from<=${supplyDay}::date AND (r.valid_until IS NULL OR r.valid_until>${supplyDay}::date)
    ORDER BY r.supply_key,r.version`);
  const rules = rows.map(parseApprovedGstRule);
  function assigned(charge: CheckoutTaxLine["charge"], itemId?: string) {
    const matches = rules.filter(rule => rule.checkout?.charge === charge && (!itemId || rule.checkout.productIds.includes(itemId)));
    if (matches.length !== 1) throw new CheckoutTaxUnavailable("A product or charge needs exactly one approved GST classification for this delivery address.");
    const rule = matches[0];
    if (charge === "food" && rule.supplierId !== input.chefId) throw new CheckoutTaxUnavailable("The approved food supplier does not match this kitchen.");
    return { ...rule, checkout: rule.checkout! };
  }
  const sources = input.items.map((item,index) => ({
    id: "item-" + (index + 1), description: item.name, quantity: item.quantity, grossPaise: item.lineTotalPaise,
    rule: assigned("food", item.id), couponEligible: true,
  }));
  if (input.deliveryFee) sources.push({ id: "delivery", description: "Delivery", quantity: 1,
    grossPaise: input.deliveryFee, rule: assigned("delivery"), couponEligible: false });
  if (input.platformFee) sources.push({ id: "platform", description: "Platform fee", quantity: 1,
    grossPaise: input.platformFee, rule: assigned("platform"), couponEligible: false });
  const byRule = new Map(sources.map(source => [source.rule.id, source.rule]));
  let lines: CheckoutTaxLine[];
  try {
    lines = calculateInvoiceLines(sources, input.discount, rule => byRule.get(rule.id)!.checkout.jurisdiction, supplyDay)
      .map(line => {
        const rule = byRule.get(line.ruleId)!;
        return { ...line, charge: rule.checkout.charge, inclusive: rule.inclusive, treatment: rule.checkout.treatment,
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
  return { version: 1, supplyDay, lines, gstPaise, includedPaise, additionalPaise };
}
