import { z } from "zod";

const paise = z.number().int().nonnegative().safe();
const line = z.object({
  id: z.string().min(1), description: z.string().min(1), quantity: z.number().int().positive(),
  charge: z.enum(["food","delivery","platform"]), code: z.string().regex(/^\d{4,8}$/),
  rateBps: z.number().int().min(0).max(10000), inclusive: z.boolean(),
  treatment: z.enum(["taxable","exempt","nil_rated","zero_rated","out_of_scope"]),
  policy:z.object({policyId:z.string().uuid(),policyVersion:z.number().int().positive(),profileVersion:z.string().regex(/^[a-f0-9]{64}$/)}).optional(),
  issuerId:z.string().min(1).optional(),supplierId:z.string().min(1).optional(),
  ruleId: z.string().uuid(), ruleVersion: z.number().int().positive(),
  placeOfSupply: z.string().regex(/^\d{2}$/), liablePartyId: z.string().min(1), section95: z.boolean(),
  sourceUrl: z.string().url(), grossPaise: paise, discountPaise: paise, taxablePaise: paise, totalPaise: paise,
  cgstPaise: paise, sgstPaise: paise, utgstPaise: paise, igstPaise: paise, gstPaise: paise,
  issuer: z.object({name:z.string().min(1),address:z.string().min(1),gstin:z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/),fssai:z.string().regex(/^\d{14}$/).optional()}),
  irnRequired: z.boolean(),
}).refine(value =>
  value.gstPaise === value.cgstPaise + value.sgstPaise + value.utgstPaise + value.igstPaise &&
  value.totalPaise === value.taxablePaise + value.gstPaise &&
  value.grossPaise - value.discountPaise === value.taxablePaise + (value.inclusive ? value.gstPaise : 0)
);

export const checkoutTaxSchema = z.object({
  version: z.literal(1), supplyDay: z.string().date(), lines: z.array(line).min(1).max(102),
  gstPaise: paise, includedPaise: paise, additionalPaise: paise,
}).refine(value =>
  new Set(value.lines.map(item=>item.id)).size === value.lines.length &&
  value.includedPaise === value.lines.reduce((sum,item)=>sum+(item.inclusive?item.gstPaise:0),0) &&
  value.additionalPaise === value.lines.reduce((sum,item)=>sum+(item.inclusive?0:item.gstPaise),0) &&
  value.gstPaise === value.includedPaise + value.additionalPaise
);
