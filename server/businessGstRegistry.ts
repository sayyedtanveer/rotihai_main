import {stateChoices} from "../shared/taxChoices";
import {openEvidence,sealEvidence} from "./onboardingPrivateData";
import { isDeepStrictEqual } from "node:util";
import { profiles, overview } from "./partnerFinance";
import { policyCriteria, adoption, checkProfile } from "./partnerTaxProfile";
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
const automatic = z.object({
  pincodes:z.array(z.string().regex(/^\d{6}$/)).min(1).max(400),
  provider:z.enum(["partner","company"]),
  match:z.enum(["fee","category","product","variant"]),
  ids:z.array(identity).max(400),
  allowedExceptions:z.array(z.string().uuid()).max(100),
  replaces:z.array(z.string().uuid()).min(1).max(100).optional(),
  document:z.enum(["tax_invoice","finance_review"])
}).strict();
const facts = z.object({
  automatic:automatic.optional(),
  category: z.enum(["restaurant_service","delivery_service","packaged_goods","commission","platform_service"]),
  legalBasis: description, classificationCode:z.string().regex(/^\d{4,8}$/),
  supplierId:identity, issuerId:identity, liablePartyId:identity, issuer:taxParty,
  rateBps:z.number().int().min(0).max(10000), inclusive:z.boolean(),
  section95:z.boolean(),itcRestricted:z.boolean(),irnRequired:z.boolean(),
  discountTreatment:z.enum(["reduce_taxable_value","no_discount_allowed"]),
  checkout:checkoutFacts.optional(),
  policy:policyCriteria.optional(), binding:adoption.optional(),
  documentation:z.object({template:z.enum(["food","commission","delivery","packaging","adjustment","other"]),
    revision:z.literal(1),sourceUrl,sourceDate:z.string().date(),reference:description,treatment:checkoutFacts.shape.treatment,
    placeOfSupply:checkoutFacts.shape.placeOfSupply,jurisdiction:checkoutFacts.shape.jurisdiction}).strict().optional(),
}).strict().superRefine((value,ctx) => {
  const a=value.automatic;
  if(a){
    const food=["restaurant_service","packaged_goods"].includes(value.category);
    if(a.replaces && (new Set(a.replaces).size!==a.replaces.length || a.replaces.some(id=>a.allowedExceptions.includes(id)) ||
       value.irnRequired || a.document!=="tax_invoice" || value.policy?.tcs!=="not_applicable"))
      ctx.addIssue({code:"custom",message:"A replacement needs distinct approved rules and a supported invoice decision."});
    if((a.provider==="partner" && value.supplierId!=="verified-partner") || !value.policy || !value.documentation || value.category==="commission" ||
       (food && a.provider!=="partner") || (value.category==="platform_service" && a.provider!=="company") ||
       (food ? a.match==="fee" || !a.ids.length : a.match!=="fee" || a.ids.length>0) ||
       (a.document==="tax_invoice" && value.documentation.treatment!=="taxable") ||
       (value.policy?.issuerRole==="partner" && a.provider!=="partner"))
      ctx.addIssue({code:"custom",message:"Check the service provider, approved classification scope and document mapping."});
  }
  if ((value.policy && (!value.documentation || value.checkout || value.binding)) ||
      (value.binding && (!value.checkout || !value.documentation))) {
    ctx.addIssue({code:"custom",message:"A shared policy is separate from an individual checkout application."});
  }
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

export async function currentTaxCompany(tx:Pick<FinanceTransaction,"execute">){
  const [row]=(await tx.execute(sql`SELECT revision,sealed FROM public.business_company_tax_profiles ORDER BY revision DESC LIMIT 1`)).rows;
  return row?companyTax.parse(JSON.parse(openEvidence(row.sealed as ReturnType<typeof sealEvidence>,"company-tax:"+row.revision).toString())):undefined;
}

export function parseApprovedGstRule(row: Record<string, unknown>) {
  return {
    ...facts.parse(row.facts), id:String(row.id), supplyKey:String(row.supply_key),
    version:Number(row.version), from:String(row.valid_from), until:row.valid_until ? String(row.valid_until) : undefined,
    status:"approved" as const, approvalReference:String(row.approval_reference),
  };
}

// Commission is an invoice supply. Never use a food policy or guess between issuer decisions.
export async function commissionForInvoice(tx:FinanceTransaction, day:string, place:string, jurisdiction:string){
  const company=await currentTaxCompany(tx);
  if(!company)throw new FinanceError(409,"Verify the company before selecting a commission rule.");
  const rows=await tx.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.facts->>'category'='commission' AND r.valid_from<=${day}::date
      AND (r.valid_until IS NULL OR r.valid_until>${day}::date)
      AND r.prepared_by<>a.approved_by AND r.facts->>'issuerId'=${company.entity}`);
  const eligible=rows.rows.map(parseApprovedGstRule).filter(r=>
    !r.policy&&!r.binding&&!r.checkout&&r.documentation?.template==="commission"&&
    r.documentation.placeOfSupply===place&&r.documentation.jurisdiction===jurisdiction);
  const rule=eligible[0];
  if(eligible.length!==1||!rule?.approvalReference||rule.rateBps<=0||rule.documentation?.treatment!=="taxable"||
    rule.issuer.gstin!==company.gstin||rule.issuer.name!==company.name||rule.issuer.address!==company.address||
    rule.supplierId!==company.entity||rule.liablePartyId!==company.entity||rule.section95||rule.irnRequired)
    throw new FinanceError(409,"Check the dated commission classification, supplier and invoice requirements in Tax Rules.");
  return rule;
}

export async function approvedGstRule(tx:FinanceTransaction, key:string, supplyDay:string) {
  const data = await tx.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text AS valid_from,
      r.valid_until::text AS valid_until,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON r.id=a.rule_id
    WHERE r.supply_key=${key} AND r.valid_from<=${supplyDay}::date
      AND (r.valid_until IS NULL OR r.valid_until>${supplyDay}::date)`);
  const rules = data.rows.map(parseApprovedGstRule).filter(rule=>!rule.policy&&!rule.binding);
  try {
    const resolved = resolveGstRule(rules,key,supplyDay);
    return rules.find(rule=>rule.id===resolved.id)!;
  } catch { throw new FinanceError(409,"Exactly one independently approved GST rule must cover the date and supply."); }
}

async function verifyBinding(tx:FinanceTransaction,document:z.infer<typeof facts>,from:string,until?:string){
  const {checkout,binding}=document;
  if(!binding||!checkout)return;
  const parent=(await tx.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text AS valid_from,
    r.valid_until::text AS valid_until,r.facts,a.approval_reference
    FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
    WHERE r.id=${binding.policyId} AND r.version=${binding.policyVersion}`)).rows[0];
  if(!parent)throw new FinanceError(409,"Select an independently approved policy version.");
  const policy=parseApprovedGstRule(parent);
  const fixed=["category","classificationCode","rateBps","inclusive","section95","itcRestricted","irnRequired","discountTreatment","documentation","legalBasis"] as const;
  if(policy.automatic||!policy.policy||from<policy.from||policy.until&&(!until||until>policy.until)||
    fixed.some(k=>!isDeepStrictEqual(document[k],policy[k]))||
    policy.policy.issuerRole!=="partner"&&(!isDeepStrictEqual(document.issuer,policy.issuer)||document.issuerId!==policy.issuerId)||
    (policy.liablePartyId===policy.issuerId?document.issuerId:policy.liablePartyId)!==document.liablePartyId||
    checkout.charge!=="food"&&policy.supplierId!==document.supplierId)
    throw new FinanceError(409,"The classification, responsibility or dates differ from the approved policy. Use a separately reviewed version.");
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const [profile]=await profiles(tx,from>today?from:today,checkout.chefId);
  if(!profile||profile.view.version!==binding.profileVersion||!checkProfile(profile,policy.policy,document))
    throw new FinanceError(409,"Verify current Partner registration, issuer, statutory treatment and profile revision before applying this policy.");
}

export const companyTax=taxParty.extend({entity:identity,constitution:identity,stateCode:z.string()}).strict()
  .refine(p=>Object.hasOwn(stateChoices,p.stateCode)&&p.gstin.startsWith(p.stateCode));
async function validateAutomatic(tx:FinanceTransaction,rule:z.infer<typeof facts>,from:string,until?:string){
  const a=rule.automatic;
  if(!a)return;
  const company=await currentTaxCompany(tx);
  if(!company||rule.issuerId!==company.entity||rule.issuer.name!==company.name||
    rule.issuer.gstin!==company.gstin||rule.issuer.address!==company.address||
    (rule.issuer.fssai&&rule.issuer.fssai!==company.fssai)||
    (a.provider==="company"&&rule.supplierId!==company.entity)||
    !["operator","platform"].includes(rule.policy!.issuerRole)||rule.liablePartyId!==company.entity)
    throw new FinanceError(409,"Verify the company roles and issuer against the registered profile. Use an individual rule for a Partner issuer.");
  if(new Set(a.ids).size!==a.ids.length||new Set(a.pincodes).size!==a.pincodes.length)
    throw new FinanceError(400,"Remove repeated classifications or PINs.");
  // Serialize decisions, including concurrent approvals prepared against the same coverage gap.
  const charge=rule.category==="restaurant_service"||rule.category==="packaged_goods"?"food":rule.category;
  await tx.execute(sql`SELECT pg_advisory_xact_lock(52712,hashtext(${charge}))`);
  const overlaps=await tx.execute(sql`SELECT r.facts FROM public.business_gst_rules r
    JOIN public.business_gst_approvals b ON b.rule_id=r.id
    WHERE r.facts ? 'automatic'
      AND r.facts->'automatic'->>'provider'=${a.provider}
      AND r.facts->'automatic'->'pincodes' ?| ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(a.pincodes)}::jsonb))
      AND daterange(r.valid_from,r.valid_until,'[)') && daterange(${from}::date,${until??null}::date,'[)')`);
  for(const row of overlaps.rows){
    const other=facts.parse(row.facts), x=other.automatic, p=other.policy, target=rule.policy!;
    if(!p||!x||x.match!==a.match||p.registration!==target.registration||
       p.stateCode!==target.stateCode||p.constitution!==target.constitution||
       (p.partnerType!=="both"&&target.partnerType!=="both"&&p.partnerType!==target.partnerType))continue;
    const sameCharge=charge==="food"?["restaurant_service","packaged_goods"].includes(other.category):other.category===charge;
    if(sameCharge&&(a.match==="fee"||x.ids.some(id=>a.ids.includes(id))))
      throw new FinanceError(409,"An approved automatic policy already covers this scope. Check Partner group, classifications, PINs and dates.");
  }
  if(a.replaces){
    // Validate the exact prior approvals at preparation and again at independent approval.
    const old=await tx.execute(sql`SELECT r.id FROM public.business_gst_rules r
      JOIN public.business_gst_approvals b ON b.rule_id=r.id
      WHERE r.id::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(a.replaces)}::jsonb))
        AND r.facts ? 'checkout' AND r.facts->>'category'=${rule.category}
        AND r.facts->'checkout'->>'placeOfSupply'=${rule.documentation!.placeOfSupply}
        AND r.facts->'checkout'->>'jurisdiction'=${rule.documentation!.jurisdiction}
        AND r.facts->'checkout'->'pincodes' ?| ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(a.pincodes)}::jsonb))
        AND daterange(r.valid_from,r.valid_until,'[)') && daterange(${from}::date,${until??null}::date,'[)')`);
    if(old.rows.length!==a.replaces.length)throw new FinanceError(409,"Select previously approved individual rules with matching charge, state, PIN and dates.");
  }
  if(a.allowedExceptions.length){
    const approved=await tx.execute(sql`SELECT r.id FROM public.business_gst_rules r
      JOIN public.business_gst_approvals a ON r.id=a.rule_id
      WHERE r.id::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(a.allowedExceptions)}::jsonb))
      AND r.facts ? 'checkout' AND r.facts->>'category'=${rule.category}
      AND r.facts->'checkout'->>'placeOfSupply'=${rule.documentation!.placeOfSupply}
      AND r.facts->'checkout'->'pincodes' ?| ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(a.pincodes)}::jsonb))`);
    if(approved.rows.length!==a.allowedExceptions.length)throw new FinanceError(409,"Check the approved exception scope and PIN coverage.");
  }
}

export function registerBusinessGstRoutes(app:Express) {
  registerFinanceWorkspace(app);
  const base="/api/admin/business-finance/tax-rules";
  const operator=requireAdminOrManager();
  const company="/api/admin/business-finance/company-tax";
  app.get(company,operator,financeHandler(async(req,res)=>{
    const admin=(req as AuthenticatedAdminRequest).admin!;
    const result=await db.transaction(async tx=>{
      await financePermission(tx,admin.adminId,"tax_prepare");
      const row=(await tx.execute(sql`SELECT revision,sealed FROM public.business_company_tax_profiles ORDER BY revision DESC LIMIT 1`)).rows[0];
      return row?{revision:row.revision,profile:companyTax.parse(JSON.parse(openEvidence(row.sealed as ReturnType<typeof sealEvidence>,"company-tax:"+row.revision).toString()))}:{revision:0};
    });
    return res.json({...result,editable:admin.role==="super_admin"});
  }));
  app.post(company,operator,financeHandler(async(req,res)=>{
    const admin=(req as AuthenticatedAdminRequest).admin!;
    if(admin.role!=="super_admin")throw new FinanceError(403,"Company changes require Super Admin.");
    const input=z.object({revision:z.number().int().nonnegative(),profile:companyTax}).strict().safeParse(req.body);
    if(!input.success)throw new FinanceError(400,"Check the GSTIN, state, registered details and FSSAI number.");
    await db.transaction(async tx=>{
      await financePermission(tx,admin.adminId,"tax_prepare");
      const revision=input.data.revision+1;
      const encrypted=sealEvidence(Buffer.from(JSON.stringify(input.data.profile)),"company-tax:"+revision);
      const result=await tx.execute(sql`INSERT INTO public.business_company_tax_profiles(revision,actor_id,sealed)
        SELECT ${revision},${admin.adminId},${JSON.stringify(encrypted)}::jsonb
        WHERE (SELECT coalesce(max(revision),0) FROM public.business_company_tax_profiles)=${revision-1} RETURNING revision`);
      if(!result.rows.length)throw new FinanceError(409,"Company profile changed. Reload before editing.");
    });
    return res.status(201).json({saved:true});
  }));
  app.get("/api/admin/business-finance/partner-overview",operator,financeHandler(async(req,res)=>{
    const result=await db.transaction(async tx=>{
      await financePermission(tx,(req as AuthenticatedAdminRequest).admin!.adminId,"invoice_read");
      const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      return overview(tx,day,req.query);
    });
    return res.json(result);
  }));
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
  app.get(base, operator, financeHandler(async (req,res)=>{
    const after=z.string().uuid().optional().safeParse(req.query?.after);
    if(!after.success)throw new FinanceError(400,"Invalid GST history cursor.");
    const extra=await workspaceReady()?sql`
      (SELECT id FROM public.business_finance_evidence WHERE rule_id=r.id) AS evidence,
      (SELECT json_agg(v ORDER BY v.created_at) FROM public.business_gst_reviews v WHERE rule_id=r.id) AS reviews,`:sql``;
    const result=await db.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,r.created_at,${extra}
      r.facts->>'category' AS category,r.facts->>'classificationCode' AS classification_code,
      r.facts->>'rateBps' AS rate_bps,r.facts->>'inclusive' AS inclusive,r.facts->>'liablePartyId' AS liable_party,
      r.facts->'issuer'->>'name' AS issuer_name,r.facts->'checkout' AS checkout,
      r.facts->>'legalBasis' AS legal_basis,a.approved_at,
      r.prepared_by,a.approved_by,a.approval_reference FROM public.business_gst_rules r
      LEFT JOIN public.business_gst_approvals a ON r.id=a.rule_id
      ${after.data?sql`WHERE (r.created_at,r.id)<(SELECT created_at,id FROM public.business_gst_rules WHERE id=${after.data}::uuid)`:sql``}
      ORDER BY r.created_at DESC,r.id DESC LIMIT 101`);
    return res.json({rows:result.rows.slice(0,100),next:result.rows.length>100?result.rows[99].id:undefined});
  }));
  // Business Admin submits coverage only. No client-supplied issuer, tax terms or approval.
  app.post("/api/admin/business-finance/tax-applications",operator,financeHandler(async(req,res)=>{
    const input=z.object({
      binding:adoption, chefId:identity, reportingCategory:description,
      productIds:z.array(identity).min(1).max(400), pincodes:checkoutFacts.shape.pincodes,
    }).strict().safeParse(req.body);
    if(!input.success)throw new FinanceError(400,"Select a current policy, kitchen, menu items and delivery PINs.");
    const {binding,chefId,reportingCategory,productIds,pincodes}=input.data;
    if(new Set(productIds).size!==productIds.length||new Set(pincodes).size!==pincodes.length)
      throw new FinanceError(400,"Remove duplicate items or PINs.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const id=randomUUID();
    await db.transaction(async tx=>{
      await financePermission(tx,actor,"tax_apply");
      const row=(await tx.execute(sql`SELECT r.id,r.version,r.supply_key,r.facts,r.valid_from::text,r.valid_until::text,
        a.approval_reference,(now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today
        FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
        WHERE r.id=${binding.policyId} AND r.version=${binding.policyVersion}`)).rows[0];
      if(!row)throw new FinanceError(409,"Select an approved policy.");
      if((row.facts as {automatic?:unknown}).automatic)throw new FinanceError(409,"Automatic policies are evaluated at checkout.");
      const {id:parentId,supplyKey,version,from,until,status,approvalReference,policy,...terms}=parseApprovedGstRule(row);
      const day=String(row.today),meta=terms.documentation;
      if(!policy||policy.issuerRole==="partner"||meta?.template!=="food"||from>day||until&&until<=day)
        throw new FinanceError(409,"Select an active shared food policy with a common issuer.");
      const items=await tx.execute(sql`SELECT id FROM public.products WHERE chef_id=${chefId}
        AND id::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb)) FOR SHARE`);
      if(items.rows.length!==productIds.length)throw new FinanceError(409,"Review menu ownership and try again.");
      const result=facts.safeParse({...terms,binding,supplierId:chefId,
        checkout:{charge:"food",chefId,productIds,pincodes,reportingCategory,placeOfSupply:meta.placeOfSupply,
          jurisdiction:meta.jurisdiction,treatment:meta.treatment,sourceUrl:meta.sourceUrl,sourceEffectiveDate:meta.sourceDate}});
      if(!result.success)throw new FinanceError(409,"Finance must review the source policy.");
      await verifyBinding(tx,result.data,day,until);
      await tx.execute(sql`INSERT INTO public.business_gst_rules(id,supply_key,version,valid_from,valid_until,facts,prepared_by)
        VALUES(${id},${"Food "+id},1,${day}::date,${until??null}::date,${JSON.stringify(result.data)}::jsonb,${actor})`);
    });
    return res.status(201).json({id});
  }));
  app.post(base, operator, financeHandler(async (req,res)=>{
    const {attachment,...values}=req.body??{};
    const input=versionSchema.safeParse(values);
    if(!input.success) throw new FinanceError(400,"Enter a complete dated GST rule and legal issuer.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const {supplyKey,version,from,until,facts:document}=input.data;
    const meta=document.documentation;
    if(document.policy&&document.section95&&(document.policy.issuerRole!=="operator"||document.issuerId!==document.liablePartyId))
      throw new FinanceError(400,"Section 9(5) requires E-commerce operator as invoice issuer and the same liable party. Check the issuer details.");
    if(document.policy?.issuerRole==="partner"&&document.policy.registration==="unregistered")
      throw new FinanceError(400,"An unregistered Partner cannot issue this GST invoice. Verify the responsible issuer before submission.");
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
      await validateAutomatic(tx,document,from,until);
      await verifyBinding(tx,document,from,until);
      await tx.execute(sql`INSERT INTO public.business_gst_rules(id,supply_key,version,valid_from,valid_until,facts,prepared_by)
        VALUES(${id},${supplyKey},${version},${from}::date,${until ?? null}::date,${JSON.stringify(document)}::jsonb,${actor})`);
      await attachProof(tx,actor,"rule",id,attachment);
    });
    return res.status(201).json({id});
  }));
  app.post(base+"/:id/approve",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    const input=z.union([
      z.object({remarks:z.string().trim().max(180).optional(),qaSelfTest:z.boolean().optional()}).strict(),
      z.object({reference:description}).strict()
    ]).safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Check the GST rule and limit reviewer remarks to 180 characters.");
    // One immutable approval per rule version. Retrying the same request returns the same reference.
    const legacy="reference" in input.data?input.data.reference:undefined;
    const selfTest=legacy?.startsWith("QA SELF TEST: ")||("qaSelfTest" in input.data&&input.data.qaSelfTest);
    const remarks="remarks" in input.data?input.data.remarks:undefined;
    const number="GST-"+id.data.toUpperCase();
    const decision=legacy??((selfTest?"QA SELF TEST: ":"")+number+(remarks?" | "+remarks:""));
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    let permitted=false;
    await db.transaction(async tx=>{
      await financePermission(tx,actor,"tax_approve");
      permitted=true;
      const rule=await tx.execute(sql`SELECT prepared_by,facts,valid_from::text,valid_until::text FROM public.business_gst_rules WHERE id=${id.data} FOR UPDATE`);
      if(!rule.rows.length) throw new FinanceError(404,"GST rule not found.");
      if(rule.rows[0].prepared_by===actor){
        if((req as AuthenticatedAdminRequest).admin!.role!=="super_admin" || !selfTest ||
          !(await import("./hostedQaPolicy")).hostedFeatures())
          throw new FinanceError(403,"A different Finance reviewer must approve this rule.");
        const allowed=await tx.execute(sql`SELECT 1 FROM public.business_gst_rules r JOIN public.business_onboarding_cases c
          ON c.chef_id=r.facts->'checkout'->>'chefId' WHERE r.id=${id.data} AND r.supply_key LIKE 'QA RH140 %'
          AND c.approval_state='active' AND c.id IN ('9a72877e-dbc2-4e5f-89fe-b1820247588d','f46cd14b-362e-4839-8403-07b9db488c00')`);
        if(!allowed.rows.length)throw new FinanceError(403,"Solo testing requires an active RH140 test kitchen and a QA RH140 rule.");
        await tx.execute(sql`SELECT set_config('rotihai.qa_gst_rule',${id.data},true)`);
      }
      const prior=await tx.execute(sql`SELECT approved_by,approval_reference FROM public.business_gst_approvals WHERE rule_id=${id.data}`);
      if(prior.rows.length){
        if(prior.rows[0].approved_by===actor&&prior.rows[0].approval_reference===decision) return;
        throw new FinanceError(409,"The approved rule already has a recorded decision.");
      }
      const current=rule.rows[0];
      const candidate=facts.parse(current.facts);
      await validateAutomatic(tx,candidate,String(current.valid_from),current.valid_until?String(current.valid_until):undefined);
      await verifyBinding(tx,candidate,String(current.valid_from),current.valid_until?String(current.valid_until):undefined);
      if(candidate.checkout){
        const scope=candidate.checkout;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(52711,hashtext(${scope.chefId}))`);
        const conflicts=await tx.execute(sql`SELECT 1 FROM public.business_gst_rules r
          JOIN public.business_gst_approvals a ON a.rule_id=r.id
          WHERE r.facts->'checkout'->>'chefId'=${scope.chefId} AND r.facts->'checkout'->>'charge'=${scope.charge}
          AND daterange(r.valid_from,r.valid_until,'[)') && daterange(${current.valid_from}::date,${current.valid_until}::date,'[)')
          AND r.facts->'checkout'->'pincodes' ?| ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(scope.pincodes)}::jsonb))
          AND (${scope.charge}<>'food' OR r.facts->'checkout'->'productIds' ?| ARRAY(
            SELECT jsonb_array_elements_text(${JSON.stringify(scope.productIds)}::jsonb))) LIMIT 1`);
        if(conflicts.rows.length)throw new FinanceError(409,"An approved rule already covers this Partner, charge, delivery PIN and period.");
      }
      await tx.execute(sql`INSERT INTO public.business_gst_approvals(rule_id,approved_by,approval_reference)
        VALUES(${id.data},${actor},${decision})`);
    }).catch(async(failure:unknown)=>{
      const code=(failure as {cause?:{code?:string};code?:string})?.cause?.code ?? (failure as {code?:string})?.code;
      if(permitted && (code==="23514" || code==="23505")){
        await db.execute(sql`INSERT INTO public.business_finance_exceptions(area,source_key,code)
          VALUES('gst',${id.data},'GST approval conflicts with an existing effective rule')
          ON CONFLICT(area,source_key,code) DO UPDATE SET updated_at=now()`);
      }
      throw failure;
    });
    return res.json({approved:true,approvalReference:legacy??number});
  }));
}
