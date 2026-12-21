import { registerFinanceWorkspace, workspaceReady, attachProof } from "./financeWorkspace";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Express } from "express";
import { db,sql } from "@shared/db";
import { requireAdminOrManager,type AuthenticatedAdminRequest } from "./adminAuth";
import { FinanceError,financeHandler,financePermission,type FinanceTransaction } from "./businessFinanceAccess";
import { resolveGstRule } from "./businessGstCalculation";

const description = z.string().trim().min(1).max(250);
const identity = z.string().trim().min(1).max(100);
export const gstin = z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
export const taxParty = z.object({
  name: description, address: description, gstin,
  fssai: z.string().regex(/^\d{14}$/).optional(),
}).strict();
const sourceUrl = z.string().url().max(500).refine(value => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    ["egazette.gov.in","cbic-gst.gov.in","taxinformation.cbic.gov.in","gstcouncil.gov.in","www.gstcouncil.gov.in","tutorial.gst.gov.in","www.pib.gov.in"].includes(url.hostname);
}, "Use a direct official GST document URL.");
const checkoutFacts = z.object({
  charge: z.enum(["food","delivery","platform"]), chefId: identity,
  productIds: z.array(identity).max(400).default([]),
  pincodes: z.array(z.string().regex(/^\d{6}$/)).min(1).max(400),
  placeOfSupply: z.string().regex(/^\d{2}$/),
  jurisdiction: z.enum(["cgst_sgst","cgst_utgst","igst"]),
  treatment: z.enum(["taxable","exempt","nil_rated","zero_rated","out_of_scope"]),
  sourceUrl, sourceEffectiveDate: z.string().date(), reportingCategory: description,
}).strict();
const facts = z.object({
  category: z.enum(["restaurant_service","delivery_service","packaged_goods","commission","platform_service"]),
  legalBasis: description, classificationCode:z.string().regex(/^\d{4,8}$/),
  supplierId:identity, issuerId:identity, liablePartyId:identity, issuer:taxParty,
  rateBps:z.number().int().min(0).max(10000), inclusive:z.boolean(),
  section95:z.boolean(),itcRestricted:z.boolean(),irnRequired:z.boolean(),
  discountTreatment:z.enum(["reduce_taxable_value","no_discount_allowed"]),
  checkout:checkoutFacts.optional(),
  documentation:z.object({template:z.enum(["food","commission","delivery","packaging","adjustment","other"]),
    revision:z.literal(1),sourceUrl,sourceDate:z.string().date(),reference:description,treatment:checkoutFacts.shape.treatment,
    placeOfSupply:checkoutFacts.shape.placeOfSupply,jurisdiction:checkoutFacts.shape.jurisdiction}).strict().optional(),
}).strict().superRefine((value,ctx) => {
  if (value.checkout) {
    const rule = value.checkout;
    const allowedCategories = { food:["restaurant_service","packaged_goods"], delivery:["delivery_service"], platform:["platform_service"] };
    const isLocal = value.issuer.gstin.slice(0,2) === rule.placeOfSupply;
    if (!allowedCategories[rule.charge].includes(value.category) ||
      (rule.charge === "food" ? !rule.productIds.length || rule.chefId !== value.supplierId : rule.productIds.length > 0) ||
      isLocal === (rule.jurisdiction === "igst") ||
      (rule.treatment === "taxable" ? value.rateBps === 0 : value.rateBps !== 0) ||
      (value.section95 && value.liablePartyId !== value.issuerId)) {
      ctx.addIssue({code:"custom",path:["checkout"],message:"Verify checkout scope, issuer, rate treatment and jurisdiction."});
    }
  }
  if (value.category === "restaurant_service" && !value.issuer.fssai) {
    ctx.addIssue({code:"custom",path:["issuer","fssai"],message:"Food document issuer requires an approved FSSAI reference."});
  }
});
const versionSchema = z.object({
  supplyKey:identity, version:z.number().int().positive(), from:z.string().date(),
  until:z.string().date().optional(), facts,
}).strict().refine(value=>!value.until || value.until>value.from)
  .refine(value=>!value.facts.checkout || value.facts.checkout.sourceEffectiveDate<=value.from);

export function parseApprovedGstRule(row: Record<string, unknown>) {
  return {
    ...facts.parse(row.facts), id:String(row.id), supplyKey:String(row.supply_key),
    version:Number(row.version), from:String(row.valid_from), until:row.valid_until ? String(row.valid_until) : undefined,
    status:"approved" as const, approvalReference:String(row.approval_reference),
  };
}

export async function approvedGstRule(tx:FinanceTransaction, key:string, supplyDay:string) {
  const data = await tx.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text AS valid_from,
      r.valid_until::text AS valid_until,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON r.id=a.rule_id
    WHERE r.supply_key=${key} AND r.valid_from<=${supplyDay}::date
      AND (r.valid_until IS NULL OR r.valid_until>${supplyDay}::date)`);
  const rules = data.rows.map(parseApprovedGstRule);
  try {
    const resolved = resolveGstRule(rules,key,supplyDay);
    return rules.find(rule=>rule.id===resolved.id)!;
  } catch { throw new FinanceError(409,"Exactly one independently approved GST rule must cover the date and supply."); }
}

export function registerBusinessGstRoutes(app:Express) {
  registerFinanceWorkspace(app);
  const base="/api/admin/business-finance/tax-rules";
  const operator=requireAdminOrManager();
  app.post("/api/admin/business-finance/checkout-preview",operator,financeHandler(async(req,res)=>{
    await db.transaction(tx=>financePermission(tx,(req as AuthenticatedAdminRequest).admin!.adminId,"invoice_read"));
    const {calculateQuote,BillingError}=await import("./billing");
    try {
      const {bill,tax,items,delivery,pricingVersion}=await calculateQuote(req.body,"guest");
      return res.json({bill,tax,items,delivery,pricingVersion,taxPilotEnabled:Boolean(tax)});
    } catch (error) {
      if(error instanceof BillingError) return res.status(error.status).json({code:error.code,message:error.message});
      throw error;
    }
  }));
  app.get(base, operator, financeHandler(async (_req,res)=>{
    const extra=await workspaceReady()?sql`
      (SELECT id FROM public.business_finance_evidence WHERE rule_id=r.id) AS evidence,
      (SELECT json_agg(v ORDER BY v.created_at) FROM public.business_gst_reviews v WHERE rule_id=r.id) AS reviews,`:sql``;
    const result=await db.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,r.created_at,${extra}
      r.facts->>'category' AS category,r.facts->>'classificationCode' AS classification_code,
      r.facts->>'rateBps' AS rate_bps,r.facts->>'inclusive' AS inclusive,r.facts->>'liablePartyId' AS liable_party,
      r.facts->'issuer'->>'name' AS issuer_name,r.facts->'checkout' AS checkout,
      r.facts->>'legalBasis' AS legal_basis,a.approved_at,
      r.prepared_by,a.approved_by,a.approval_reference FROM public.business_gst_rules r
      LEFT JOIN public.business_gst_approvals a ON r.id=a.rule_id ORDER BY r.created_at DESC LIMIT 100`);
    return res.json({rows:result.rows});
  }));
  app.post(base, operator, financeHandler(async (req,res)=>{
    const {attachment,...values}=req.body??{};
    const input=versionSchema.safeParse(values);
    if(!input.success) throw new FinanceError(400,"Enter a complete dated GST rule and legal issuer.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const {supplyKey,version,from,until,facts:document}=input.data;
    const meta=document.documentation;
    if(!meta&&!document.checkout)throw new FinanceError(400,"Add a verified notification and effective date before submitting.");
    if(meta && ((meta.template==="commission"&&document.category!=="commission") ||
      (meta.template==="delivery"&&document.category!=="delivery_service") ||
      (meta.template==="food"&&!["restaurant_service","packaged_goods"].includes(document.category)) ||
      (meta.template==="packaging"&&!["packaged_goods","platform_service"].includes(document.category)) ||
      (meta.template==="adjustment"&&document.checkout) || meta.sourceDate>from || (meta.treatment==="taxable")!==(document.rateBps>0) ||
      (document.issuer.gstin.slice(0,2)===meta.placeOfSupply)===(meta.jurisdiction==="igst") ||
      (document.checkout && (document.checkout.sourceUrl!==meta.sourceUrl || document.checkout.sourceEffectiveDate!==meta.sourceDate ||
        document.checkout.treatment!==meta.treatment || document.checkout.placeOfSupply!==meta.placeOfSupply || document.checkout.jurisdiction!==meta.jurisdiction))))
      throw new FinanceError(400,"Check the source date, tax treatment, issuer state and place of supply.");
    const id=randomUUID();
    await db.transaction(async tx=>{
      await financePermission(tx,actor,"tax_prepare");
      await tx.execute(sql`INSERT INTO public.business_gst_rules(id,supply_key,version,valid_from,valid_until,facts,prepared_by)
        VALUES(${id},${supplyKey},${version},${from}::date,${until ?? null}::date,${JSON.stringify(document)}::jsonb,${actor})`);
      await attachProof(tx,actor,"rule",id,attachment);
    });
    return res.status(201).json({id});
  }));
  app.post(base+"/:id/approve",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    const input=z.object({reference:description}).strict().safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Enter an approved tax decision reference.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    let permitted=false;
    await db.transaction(async tx=>{
      await financePermission(tx,actor,"tax_approve");
      permitted=true;
      const rule=await tx.execute(sql`SELECT prepared_by FROM public.business_gst_rules WHERE id=${id.data} FOR UPDATE`);
      if(!rule.rows.length) throw new FinanceError(404,"GST rule not found.");
      if(rule.rows[0].prepared_by===actor) throw new FinanceError(403,"A different Finance reviewer must approve this rule.");
      const prior=await tx.execute(sql`SELECT approved_by,approval_reference FROM public.business_gst_approvals WHERE rule_id=${id.data}`);
      if(prior.rows.length){
        if(prior.rows[0].approved_by===actor&&prior.rows[0].approval_reference===input.data.reference) return;
        throw new FinanceError(409,"The approved rule already has a recorded decision.");
      }
      await tx.execute(sql`INSERT INTO public.business_gst_approvals(rule_id,approved_by,approval_reference)
        VALUES(${id.data},${actor},${input.data.reference})`);
    }).catch(async(failure:unknown)=>{
      const code=(failure as {cause?:{code?:string};code?:string})?.cause?.code ?? (failure as {code?:string})?.code;
      if(permitted && (code==="23514" || code==="23505")){
        await db.execute(sql`INSERT INTO public.business_finance_exceptions(area,source_key,code)
          VALUES('gst',${id.data},'GST approval conflicts with an existing effective rule')
          ON CONFLICT(area,source_key,code) DO UPDATE SET updated_at=now()`);
      }
      throw failure;
    });
    return res.json({approved:true});
  }));
}
