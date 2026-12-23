import { attachProof, workspaceReady } from "./financeWorkspace";
import { businessOn } from "./businessSwitchState";
import { hostedFeatures } from "./hostedQaPolicy";
import { createHash, randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, orders } from "@shared/db";
import { buildBill, paise } from "@shared/billing";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { verifyToken, hasVerifiedCustomerPhone } from "./userAuth";
import { requirePartner, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { canUseOrderGateway, gatewayConfig } from "./services/orderGateway";
import { directLoopbackOtpRequest, isOperationsFixtureDatabase } from "./services/sharedDevOtp";
import { approvedGstRule, commissionForInvoice, gstin } from "./businessGstRegistry";
import { FinanceError, financeHandler, financePermission, type FinanceTransaction } from "./businessFinanceAccess";
import { checkoutTaxSchema } from "@shared/checkoutTaxSchema";
import { calculateInvoiceLines, creditInvoiceLines, invoiceFinancialYear, type InvoiceLine } from "./businessInvoiceModel";
import { renderInvoicePdf, type InvoicePrint } from "./businessInvoicePdf";
import { renderNewInvoice } from "./businessTaggedInvoicePdf";

type Snapshot=Omit<InvoicePrint,"title"|"number"|"issuedDay"> & {
  irnRequired:boolean; evidence:string; guestAccess:boolean; preparationHash?:string;
};
const savedBill=z.object({
  subtotalPaise:z.number().int().nonnegative().safe(),deliveryFeePaise:z.number().int().nonnegative().safe(),
  platformFeePaise:z.number().int().nonnegative().safe(),discountPaise:z.number().int().nonnegative().safe(),
  walletCreditPaise:z.number().int().nonnegative().safe(),bonusCreditPaise:z.number().int().nonnegative().safe(),
  payablePaise:z.number().int().nonnegative().safe(),gstAdditionalPaise:z.number().int().nonnegative().safe().optional(),
});
const savedSnapshot=z.object({
  bill:savedBill,
  tax:checkoutTaxSchema.optional(),
  items:z.array(z.object({name:z.string().min(1).max(250),quantity:z.number().int().positive(),
    lineTotalPaise:z.number().int().nonnegative().safe()})).min(1).max(120),
});
const inputSchema=z.object({
  orderId:z.string().trim().min(1).max(160),supplyDay:z.string().date(),placeOfSupply:z.string().regex(/^\d{2}$/),
  jurisdiction:z.enum(["igst","cgst_sgst","cgst_utgst"]),
  issuerJurisdictions:z.record(gstin,z.enum(["igst","cgst_sgst","cgst_utgst"])).optional(),
  foodRules:z.array(z.string().trim().min(1).max(100)).max(120).default([]),
  deliveryRule:z.string().max(100).optional(),platformRule:z.string().max(100).optional(),
  recipientGstin:gstin.optional(),
}).strict();
const idSchema=z.string().uuid();
const testPaymentProviders=["mock","cashfree_sandbox","development_simulator","fixture"];
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const title:Record<string,string>={customer:"Customer tax invoice",commission:"Partner commission invoice",credit:"GST credit note",debit:"GST debit note"};
const indiaDay=(value:Date|string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));

async function orderSnapshot(tx:FinanceTransaction,input:z.infer<typeof inputSchema>) {
  const [order]=await tx.select().from(orders).where(eq(orders.id,input.orderId)).for("share");
  if(!order) throw new FinanceError(404,"Order not found.");
  const parsed=savedSnapshot.safeParse(order.billingSnapshot);
  if(!parsed.success) throw new FinanceError(409,"A complete saved bill is required.");
  const {bill,items,tax}=parsed.data;
  const rebuilt=buildBill(bill.subtotalPaise,bill.deliveryFeePaise,bill.platformFeePaise,bill.discountPaise,
    bill.walletCreditPaise,bill.bonusCreditPaise,bill.gstAdditionalPaise);
  if(rebuilt.payablePaise!==bill.payablePaise || paise(order.total)!==bill.payablePaise || bill.bonusCreditPaise!==0 ||
    items.reduce((sum,item)=>sum+item.lineTotalPaise,0)!==bill.subtotalPaise || (!tax && (items.length!==input.foodRules.length || !!bill.gstAdditionalPaise))) {
    throw new FinanceError(409,"The saved charges, tax classifications or promotional treatment require reconciliation.");
  }
  if (!["paid","confirmed"].includes(order.paymentStatus) || !order.deliveredAt || indiaDay(order.deliveredAt)!==input.supplyDay) {
    throw new FinanceError(409,"A paid order and reviewed supply date matching its saved delivery event are required.");
  }
  const receipt=(await tx.execute(sql`SELECT provider,transaction_id,amount_paise FROM public.payment_receipts
    WHERE order_id=${order.id} AND currency='INR' AND outcome='confirmed' FOR SHARE`)).rows[0];
  if(!receipt && bill.payablePaise===0 && bill.walletCreditPaise>0){
    throw new FinanceError(409,"Wallet-funded order requires verified settlement evidence before issuance.");
  }
  if(!receipt || Number(receipt.amount_paise)!==bill.payablePaise) {
    throw new FinanceError(409,"Confirmed payment evidence must reconcile to the saved payable amount.");
  }
  if (tax) {
    if(tax.supplyDay!==input.supplyDay)throw new FinanceError(409,"Checkout and delivery fall on different supply days. Finance must confirm the tax point.");
    if (tax.additionalPaise!==(bill.gstAdditionalPaise ?? 0) ||
      tax.lines.reduce((sum,line)=>sum+line.totalPaise,0)!==bill.payablePaise+bill.walletCreditPaise ||
      tax.lines.some(line=>line.treatment!=="taxable")) {
      throw new FinanceError(409,"The frozen tax point, bill of supply or mixed tax adjustment needs Finance review.");
    }
    const owner=order.billingSnapshot as {owner?:string;guestPaymentHash?:string};
    const byIssuer=new Map<string, typeof tax.lines>();
    for (const line of tax.lines) {
      if (input.recipientGstin && input.recipientGstin.slice(0,2)!==line.placeOfSupply) {
        throw new FinanceError(409,"The recipient's verified GSTIN does not match the frozen place of supply.");
      }
      const group=byIssuer.get(line.issuer.gstin) ?? [];
      const first=group[0];
      if (first && (first.placeOfSupply!==line.placeOfSupply || first.issuer.name!==line.issuer.name ||
        first.issuer.address!==line.issuer.address || (first.issuer.fssai && line.issuer.fssai && first.issuer.fssai!==line.issuer.fssai))) {
        throw new FinanceError(409,"The frozen issuer details or places of supply need Finance review.");
      }
      group.push(line);
      byIssuer.set(line.issuer.gstin,group);
    }
    return [...byIssuer.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,lines])=>({
      issuer:lines.find(line=>line.issuer.fssai)?.issuer ?? lines[0].issuer,
      recipient:{name:order.customerName,address:order.address,gstin:input.recipientGstin},
      supplyDay:tax.supplyDay,placeOfSupply:lines[0].placeOfSupply,lines,
      evidence:String(receipt.provider)+":"+String(receipt.transaction_id),irnRequired:lines.some(line=>line.irnRequired),
      guestAccess:owner.owner==="guest"&&!!owner.guestPaymentHash,
    } satisfies Snapshot));
  }
  const keys=[...input.foodRules,...(input.deliveryRule?[input.deliveryRule]:[]),...(input.platformRule?[input.platformRule]:[])];
  const rules=new Map<string,Awaited<ReturnType<typeof approvedGstRule>>>();
  for(const key of new Set(keys)) rules.set(key,await approvedGstRule(tx,key,input.supplyDay));
  const sources=items.map((item,index)=>{
    const rule=rules.get(input.foodRules[index])!;
    if(!["restaurant_service","packaged_goods"].includes(rule.category) ||
      rule.supplierId!==order.chefId) throw new FinanceError(409,"Food classifications must match the order's actual supplier.");
    return {id:"item-"+(index+1),description:item.name,quantity:item.quantity,grossPaise:item.lineTotalPaise,rule,couponEligible:true};
  });
  for(const charge of [
    {id:"delivery",title:"Delivery service",amount:bill.deliveryFeePaise,key:input.deliveryRule,category:"delivery_service"},
    {id:"platform",title:"Platform service",amount:bill.platformFeePaise,key:input.platformRule,category:"platform_service"},
  ]){
    if(!charge.amount) continue;
    const rule=charge.key ? rules.get(charge.key) : undefined;
    if(!rule || rule.category!==charge.category) throw new FinanceError(409,"Assign an independently approved rule for each charged service.");
    sources.push({id:charge.id,description:charge.title,quantity:1,grossPaise:charge.amount,rule,couponEligible:false});
  }
  const jurisdictionFor=(rule:{issuer:{gstin:string}})=>input.issuerJurisdictions?.[rule.issuer.gstin]??input.jurisdiction;
  const issuerRules=new Map<string,typeof sources[number]["rule"]>();
  for(const {rule} of sources){
    const authority=issuerRules.get(rule.issuer.gstin);
    if(authority && (authority.issuerId!==rule.issuerId || authority.issuer.name!==rule.issuer.name ||
      authority.issuer.address!==rule.issuer.address ||
      (authority.issuer.fssai && rule.issuer.fssai && authority.issuer.fssai!==rule.issuer.fssai))){
      throw new FinanceError(409,"Approved issuer details conflict across supply rules.");
    }
    if(!authority || rule.issuer.fssai) issuerRules.set(rule.issuer.gstin,rule);
  }
  if (sources.some(({rule})=>(rule.issuer.gstin.slice(0,2)===input.placeOfSupply)===(jurisdictionFor(rule)==="igst")) ||
    (input.recipientGstin && input.recipientGstin.slice(0,2)!==input.placeOfSupply)) {
    throw new FinanceError(409,"The reviewed place of supply and tax components do not agree.");
  }
  let lines:InvoiceLine[];
  try {lines=calculateInvoiceLines(sources,bill.discountPaise,jurisdictionFor,input.supplyDay);}
  catch {throw new FinanceError(409,"The approved rules cannot allocate the saved discount.");}
  if(lines.reduce((sum,line)=>sum+line.totalPaise,0)!==bill.payablePaise+bill.walletCreditPaise) {
    throw new FinanceError(409,"Tax under the approved rules would change the saved charge. Route this order to Finance review.");
  }
  const owner=(order.billingSnapshot as {owner?:string;guestPaymentHash?:string}|null);
  return [...issuerRules].sort(([a],[b])=>a.localeCompare(b)).map(([key,rule])=>{
    const supplied=sources.filter(source=>source.rule.issuer.gstin===key);
    const issuer=supplied.find(source=>source.rule.issuer.fssai)?.rule.issuer??rule.issuer;
    const lineIds=new Set(supplied.map(source=>source.id));
    return {issuer,recipient:{name:order.customerName,address:order.address,gstin:input.recipientGstin},
      supplyDay:input.supplyDay,placeOfSupply:input.placeOfSupply,lines:lines.filter(line=>lineIds.has(line.id)),
      evidence:String(receipt.provider)+":"+String(receipt.transaction_id),irnRequired:supplied.some(source=>source.rule.irnRequired),
      guestAccess:owner?.owner==="guest"&&!!owner.guestPaymentHash} satisfies Snapshot;
  });
}

function summary(row: Record<string, unknown>) {
  const snapshot=row.snapshot as Snapshot;
  const totals=snapshot.lines.reduce((sum,line)=>({
    taxablePaise:sum.taxablePaise+line.taxablePaise,
    cgstPaise:sum.cgstPaise+line.cgstPaise,sgstPaise:sum.sgstPaise+line.sgstPaise,
    utgstPaise:sum.utgstPaise+line.utgstPaise,igstPaise:sum.igstPaise+line.igstPaise,totalPaise:sum.totalPaise+line.totalPaise,
  }),{taxablePaise:0,cgstPaise:0,sgstPaise:0,utgstPaise:0,igstPaise:0,totalPaise:0});
  return {id:row.id,order_id:row.order_id,kind:row.kind,invoice_number:row.invoice_number,issued_at:row.issued_at,
    issuer:{name:snapshot.issuer.name,gstin:snapshot.issuer.gstin},...(row.refund_id ? {refundId:row.refund_id} : {}),
    ...totals,gstPaise:totals.cgstPaise+totals.sgstPaise+totals.utgstPaise+totals.igstPaise};
}

function pdf(row:Record<string,unknown>,res:Response) {
  const document=row.snapshot as Snapshot;
  const number=String(row.invoice_number);
  res.set("X-Content-Type-Options","nosniff");
  const bytes=Buffer.isBuffer(row.pdf_bytes)?row.pdf_bytes:renderInvoicePdf({
    ...document,title:title[String(row.kind)],number,issuedDay:indiaDay(String(row.issued_at)),
  });
  if(row.pdf_sha256 && row.pdf_sha256!==createHash("sha256").update(bytes).digest("hex")) {
    throw new FinanceError(503,"The archived invoice PDF requires reconciliation.");
  }
  return res.attachment("rotihai-"+number.replace(/[^A-Za-z0-9-]/g,"-")+".pdf").type("application/pdf").send(bytes);
}

export function registerBusinessInvoiceRoutes(app:Express) {
  const base="/api/admin/business-finance/invoices";
  const operator=requireAdminOrManager();
  app.get(base,operator,financeHandler(async(req,res)=>{
    const kind=z.enum(["customer","commission","credit","debit","notes"]).optional().safeParse(req.query.kind);
    if(!kind.success) throw new FinanceError(400,"Choose an invoice type.");
    const value=kind.data ?? "";
    const extra=await workspaceReady()?sql`(SELECT id FROM public.business_finance_evidence WHERE invoice_id=business_invoices.id) AS evidence,`:sql``;
    const rows=await db.execute(sql`SELECT id,order_id,kind,invoice_number,issued_at,issuer_gstin,created_at,${extra}
      (SELECT sum((line->>'totalPaise')::bigint) FROM jsonb_array_elements(snapshot->'lines') line) AS total_paise,
      prepared_by,snapshot->>'irnRequired' AS irn_required FROM public.business_invoices
      WHERE ${value}='' OR kind=${value} OR (${value}='notes' AND kind IN ('credit','debit'))
      ORDER BY created_at DESC,id DESC LIMIT 100`);
    return res.json({rows:rows.rows});
  }));
  app.post(base,operator,financeHandler(async(req,res)=>{
    const parsed=inputSchema.safeParse(req.body);
    if(!parsed.success) throw new FinanceError(400,"Select the saved order, supply date, place of supply and approved classification keys.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const sourceKey="customer:"+parsed.data.orderId;
    let authorized=false;
    const documents=await db.transaction(async tx=>{
      await financePermission(tx,actor,"invoice_prepare");
      authorized=true;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(52711,hashtext(${sourceKey}))`);
      const prior=(await tx.execute(sql`SELECT id,issuer_gstin,snapshot->>'preparationHash' AS preparation_hash FROM public.business_invoices
        WHERE order_id=${parsed.data.orderId} AND kind='customer' ORDER BY issuer_gstin`)).rows;
      const preparationHash=digest(parsed.data);
      if(prior.length){
        if(prior.some(row=>row.preparation_hash!==preparationHash)) throw new FinanceError(409,"This order already has a different preparation record.");
        return prior.map(row=>({id:row.id,issuerGstin:row.issuer_gstin}));
      }
      const snapshots=await orderSnapshot(tx,parsed.data);
      const created=[];
      for(const [index,document] of snapshots.entries()){
        const snapshot={...document,preparationHash};
        const id=randomUUID();
        const key=index===0 ? sourceKey : sourceKey+":"+snapshot.issuer.gstin;
        await tx.execute(sql`INSERT INTO public.business_invoices(id,order_id,kind,source_key,issuer_gstin,snapshot,prepared_by)
          VALUES(${id},${parsed.data.orderId},'customer',${key},${snapshot.issuer.gstin},${JSON.stringify(snapshot)}::jsonb,${actor})`);
        created.push({id,issuerGstin:snapshot.issuer.gstin});
      }
      return created;
    }).catch(async(error:unknown)=>{
      if(authorized && error instanceof FinanceError && error.status===409){
        await db.execute(sql`INSERT INTO public.business_finance_exceptions(area,source_key,code)
          VALUES('invoice',${sourceKey},${error.message}) ON CONFLICT(area,source_key,code) DO UPDATE SET updated_at=now()`);
      }
      throw error;
    });
    await db.execute(sql`DELETE FROM public.business_finance_exceptions WHERE area='invoice' AND source_key=${sourceKey}`);
    return res.status(201).json({id:documents[0].id,documents});
  }));
  app.post(base+"/commercial-adjustment",operator,financeHandler(async(req,res)=>{
    const {attachment,...values}=req.body??{};
    const input=z.object({kind:z.enum(["commission","debit"]),orderId:z.string().trim().min(1).max(160),
      originalId:idSchema.optional(),supplyDay:z.string().date(), placeOfSupply:z.string().regex(/^\d{2}$/),
      jurisdiction:z.enum(["igst","cgst_sgst","cgst_utgst"]),supplyKey:z.string().trim().min(1).max(100).optional(),
      sourceReference:z.string().trim().regex(/^[A-Za-z0-9:_-]{8,120}$/),evidenceDigest:z.string().regex(/^[0-9a-f]{64}$/),
      description:z.string().trim().min(3).max(160),amountPaise:z.number().int().positive().safe(),
      partner:z.object({name:z.string().min(1).max(150),address:z.string().min(1).max(250),gstin}).strict().optional(),
    }).strict().safeParse(values);
    if(!input.success||(!input.data.supplyKey&&input.data.kind!=="commission")) throw new FinanceError(400,"Enter the source order, approved supply and verifiable commercial evidence.");
    const data=input.data,actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const id=await db.transaction(async tx=>{
      await financePermission(tx,actor,"invoice_prepare");
      const sourceKey=data.kind+":"+data.orderId+":"+data.sourceReference;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(52711,hashtext(${sourceKey}))`);
      const prior=(await tx.execute(sql`SELECT id,snapshot->>'preparationHash' AS preparation_hash FROM public.business_invoices WHERE source_key=${sourceKey}`)).rows[0];
      const preparationHash=digest(data);
      if(prior){
        if(prior.preparation_hash!==preparationHash) throw new FinanceError(409,"This financial evidence is already bound to different facts.");
        return prior.id;
      }
      const [order]=await tx.select().from(orders).where(eq(orders.id,data.orderId)).for("share");
      if(!order||!order.chefId||!order.deliveredAt||!["confirmed","paid"].includes(order.paymentStatus)) {
        throw new FinanceError(409,"An eligible completed order and its saved collection are required.");
      }
      const evidence=(await tx.execute(sql`SELECT 1 FROM public.payment_receipts WHERE order_id=${data.orderId}
        AND currency='INR' AND outcome='confirmed'`)).rows[0];
      if(!evidence)throw new FinanceError(409,"Confirmed saved payment evidence is required.");
      const rule=data.supplyKey
        ?await approvedGstRule(tx,data.supplyKey,data.supplyDay)
        :await commissionForInvoice(tx,data.supplyDay,data.placeOfSupply,data.jurisdiction);
      if(!data.supplyKey){
        const {profiles}=await import("./partnerFinance");
        const [profile]=await profiles(tx,data.supplyDay,order.chefId);
        if(!profile?.view.version||!profile.issuer?.gstin||!data.partner||
          data.partner.gstin!==profile.issuer.gstin||data.partner.name!==profile.issuer.name||
          profile.view.stateCode!==data.placeOfSupply)
          throw new FinanceError(409,"Review the verified Partner recipient and place of supply before automatic commission invoicing.");
      }
      if((rule.issuer.gstin.slice(0,2)===data.placeOfSupply)===(data.jurisdiction==="igst")) {
        throw new FinanceError(409,"The reviewed place of supply and jurisdiction do not agree.");
      }
      let recipient:Snapshot["recipient"],originalNumber:string|undefined,guestAccess=false;
      if(data.kind==="commission"){
        if(rule.category!=="commission" || !data.partner || data.originalId || indiaDay(order.deliveredAt)!==data.supplyDay) {
          throw new FinanceError(409,"A separate commission rule and verified Partner recipient are required.");
        }
        recipient=data.partner;
      }else{
        if(!data.originalId || rule.category==="commission" || data.partner)throw new FinanceError(409,"Select the original issued customer invoice.");
        const reference=(await tx.execute(sql`SELECT invoice_number,snapshot FROM public.business_invoices
          WHERE id=${data.originalId} AND order_id=${order.id} AND issuer_gstin=${rule.issuer.gstin}
            AND kind='customer' AND issued_at IS NOT NULL FOR SHARE`)).rows[0];
        if(!reference)throw new FinanceError(409,"The source invoice does not match the issuer or order.");
        const original=reference.snapshot as Snapshot;
        if(original.supplyDay!==data.supplyDay||original.placeOfSupply!==data.placeOfSupply){
          throw new FinanceError(409,"A debit note must use the original documented supply date and place.");
        }
        recipient=original.recipient;originalNumber=String(reference.invoice_number);guestAccess=original.guestAccess;
      }
      const lines=calculateInvoiceLines([{id:"adjustment",description:data.description,quantity:1,grossPaise:data.amountPaise,rule,couponEligible:false}],0,data.jurisdiction,data.supplyDay);
      const snapshot={issuer:rule.issuer,recipient,supplyDay:data.supplyDay,placeOfSupply:data.placeOfSupply,lines,
        evidence:data.sourceReference+":"+data.evidenceDigest,irnRequired:rule.irnRequired,guestAccess,originalNumber,preparationHash};
      const id=randomUUID();
      await tx.execute(sql`INSERT INTO public.business_invoices(id,order_id,kind,source_key,original_id,issuer_gstin,snapshot,prepared_by)
        VALUES(${id},${order.id},${data.kind},${sourceKey},${data.originalId ?? null},${rule.issuer.gstin},${JSON.stringify(snapshot)}::jsonb,${actor})`);
      await attachProof(tx,actor,"invoice",id,attachment,data.evidenceDigest);
      return id;
    });
    return res.status(201).json({id});
  }));

  app.post(base+"/:id/credit-note",operator,financeHandler(async(req,res)=>{
    const original=idSchema.safeParse(req.params.id);
    const input=z.object({refundId:idSchema}).strict().safeParse(req.body);
    if(!original.success||!input.success) throw new FinanceError(400,"Enter an issued invoice and confirmed refund ID.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const id=await db.transaction(async tx=>{
      await financePermission(tx,actor,"invoice_prepare");
      const invoice=(await tx.execute(sql`SELECT * FROM public.business_invoices WHERE id=${original.data} AND kind='customer'
        AND issued_at IS NOT NULL FOR UPDATE`)).rows[0];
      if(!invoice) throw new FinanceError(404,"Issued source invoice unavailable.");
      const issuerCount=(await tx.execute(sql`SELECT count(*)::int AS count FROM public.business_invoices
        WHERE order_id=${invoice.order_id} AND kind='customer'`)).rows[0];
      if(Number(issuerCount.count)>1) throw new FinanceError(409,"This refund requires verified allocation between issuers.");
      if (Number(issuerCount.count)!==1) throw new FinanceError(409,"Allocate this refund to its original issuer documents before issuing a credit note.");
      const key="refund:"+input.data.refundId;
      const prior=(await tx.execute(sql`SELECT id,original_id FROM public.business_invoices WHERE source_key=${key}`)).rows[0];
      if(prior){
        if(prior.original_id!==original.data) throw new FinanceError(409,"This refund already belongs to another invoice.");
        return prior.id;
      }
      const refund=(await tx.execute(sql`SELECT amount_paise,provider_refund_id FROM public.order_gateway_refunds
        WHERE refund_id=${input.data.refundId} AND order_id=${invoice.order_id} AND state='success'
          AND provider_refund_id IS NOT NULL FOR SHARE`)).rows[0];
      if(!refund) throw new FinanceError(409,"Confirmed order-scoped gateway refund evidence is required.");
      const historical=await tx.execute(sql`SELECT snapshot FROM public.business_invoices WHERE original_id=${original.data} AND kind='credit'`);
      const saved=invoice.snapshot as Snapshot;
      let lines:InvoiceLine[];
      try {lines=creditInvoiceLines(saved.lines,historical.rows.flatMap(row=>(row.snapshot as Snapshot).lines),Number(refund.amount_paise));}
      catch {throw new FinanceError(409,"The refund exceeds the unadjusted invoice amount.");}
      const snapshot={...saved,lines,originalNumber:String(invoice.invoice_number),evidence:"gateway refund:"+String(refund.provider_refund_id)};
      const id=randomUUID();
      await tx.execute(sql`INSERT INTO public.business_invoices(id,order_id,kind,source_key,original_id,issuer_gstin,snapshot,prepared_by)
        VALUES(${id},${invoice.order_id},'credit',${key},${original.data},${invoice.issuer_gstin},${JSON.stringify(snapshot)}::jsonb,${actor})`);
      return id;
    });
    return res.status(201).json({id});
  }));
  app.post(base+"/:id/issue",operator,financeHandler(async(req,res)=>{
    const id=idSchema.safeParse(req.params.id);
    const input=z.object({series:z.string().regex(/^[A-Z0-9]{1,5}$/)}).strict().safeParse(req.body);
    if(!id.success||!input.success) throw new FinanceError(400,"Choose an approved invoice series.");
    if(!businessOn("invoices",process.env.ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED==="true")) throw new FinanceError(409,"Invoice issuance is disabled.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const issued=await db.transaction(async tx=>{
      await financePermission(tx,actor,"invoice_issue");
      const entry=(await tx.execute(sql`SELECT * FROM public.business_invoices WHERE id=${id.data} FOR UPDATE`)).rows[0];
      if(!entry) throw new FinanceError(404,"Invoice preparation record unavailable.");
      if(entry.issued_at) return {number:entry.invoice_number,replayed:true};
      if(entry.prepared_by===actor) throw new FinanceError(403,"A different Finance operator must issue the document.");
      const snapshot=entry.snapshot as Snapshot;
      if(snapshot.irnRequired) throw new FinanceError(409,"A genuine authorized IRP response is required for this document.");
      const day=indiaDay(new Date());
      const year=invoiceFinancialYear(day),series=input.data.series;
      const approved=await tx.execute(sql`SELECT 1 FROM public.business_invoice_series_authorizations
        WHERE issuer_gstin=${entry.issuer_gstin} AND financial_year=${year} AND series=${series} FOR SHARE`);
      if(!approved.rows.length) throw new FinanceError(409,"This issuer and financial year require an approved invoice series.");
      const numbered=(await tx.execute(sql`INSERT INTO public.business_invoice_series(issuer_gstin,financial_year,series,last_number)
        VALUES(${entry.issuer_gstin},${year},${series},1)
        ON CONFLICT(issuer_gstin,financial_year,series) DO UPDATE SET last_number=business_invoice_series.last_number+1
        WHERE business_invoice_series.last_number<999999 RETURNING last_number`)).rows[0];
      if(!numbered) throw new FinanceError(409,"This invoice series is exhausted.");
      const number=series+"/"+String(year).slice(-2)+"/"+String(numbered.last_number).padStart(6,"0");
      let bytes:Buffer;
      try {
        bytes=await renderNewInvoice({...snapshot,title:title[String(entry.kind)],number,issuedDay:day});
      } catch {
        throw new FinanceError(409,"The approved PDF renderer and fonts must be available before issuing.");
      }
      const hash=createHash("sha256").update(bytes).digest("hex");
      await tx.execute(sql`UPDATE public.business_invoices SET invoice_number=${number},financial_year=${year},
        issued_by=${actor},issued_at=now() WHERE id=${id.data}`);
      await tx.execute(sql`INSERT INTO public.business_invoice_artifacts(invoice_id,pdf_bytes,pdf_sha256)
        VALUES(${id.data},${bytes},${hash})`);
      return {number,replayed:false};
    });
    return res.json(issued);
  }));
  app.get(base+"/:id/pdf",operator,financeHandler(async(req,res)=>{
    const id=idSchema.safeParse(req.params.id);
    if(!id.success) throw new FinanceError(404,"Invoice unavailable.");
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const record=await db.transaction(async tx=>{
      await financePermission(tx,actor,"invoice_read");
      return (await tx.execute(sql`SELECT kind,invoice_number,issued_at,snapshot,pdf_bytes,pdf_sha256 FROM public.business_invoices i
        LEFT JOIN public.business_invoice_artifacts a ON a.invoice_id=i.id WHERE i.id=${id.data} AND issued_at IS NOT NULL`)).rows[0];
    });
    if(!record) throw new FinanceError(404,"Issued invoice unavailable.");
    return pdf(record,res);
  }));
  app.get("/api/orders/:id/business-invoices",financeHandler(async(req,res)=>{
    const testOrder=await authorizeCustomerInvoice(req);
    const result=await db.execute(sql`SELECT id,order_id,kind,invoice_number,issued_at,snapshot,
      CASE WHEN kind='credit' AND source_key LIKE 'refund:%' THEN substr(source_key,8) END AS refund_id
      FROM public.business_invoices
      WHERE order_id=${req.params.id} AND kind IN ('customer','credit','debit')
        AND issued_at IS NOT NULL AND invoice_number IS NOT NULL ORDER BY issued_at,id`);
    const testMode=verifyCustomerInvoiceScope(req,testOrder || result.rows.some(hasTestInvoiceEvidence));
    const compact=req.query.view==="compact";
    const rows=result.rows.map(row=>compact ? {id:row.id,kind:row.kind,issued_at:row.issued_at} : summary(row));
    const installed=(await db.execute(sql`SELECT to_regclass('public.order_gateway_refunds') IS NOT NULL AS ready`)).rows[0]?.ready;
    const refunds=installed ? (await db.execute(sql`SELECT refund_id AS id,amount_paise::text,state FROM public.order_gateway_refunds
      WHERE order_id=${req.params.id} AND state='success' ORDER BY refund_id`)).rows.map(row=>({id:row.id,amountPaise:Number(row.amount_paise)})) : [];
    return res.json({
      rows,
      ...(compact ? {refundTotalPaise:refunds.reduce((sum,refund)=>sum+refund.amountPaise,0)} : {refunds}),
      ...(testMode ? {testMode:true} : {}),
    });
  }));
  app.get("/api/orders/:id/business-invoices/:invoiceId/pdf",financeHandler(async(req,res)=>{
    const testOrder=await authorizeCustomerInvoice(req);
    const id=idSchema.safeParse(req.params.invoiceId);
    if(!id.success) throw new FinanceError(404,"Invoice unavailable.");
    const record=(await db.execute(sql`SELECT kind,invoice_number,issued_at,snapshot,pdf_bytes,pdf_sha256 FROM public.business_invoices i
      LEFT JOIN public.business_invoice_artifacts a ON a.invoice_id=i.id
      WHERE i.id=${id.data} AND order_id=${req.params.id} AND kind IN ('customer','credit','debit')
        AND issued_at IS NOT NULL AND invoice_number IS NOT NULL`)).rows[0];
    if(!record) throw new FinanceError(404,"Invoice unavailable.");
    verifyCustomerInvoiceScope(req,testOrder || hasTestInvoiceEvidence(record));
    return pdf(record,res);
  }));
  const partnerPath="/api/partner/business-invoices";
  app.get(partnerPath, requirePartner(), financeHandler(async(req,res)=>{
    const {chefId}=(req as AuthenticatedPartnerRequest).partner!;
    const rows=await db.execute(sql`SELECT i.id,i.order_id,i.kind,i.invoice_number,i.issued_at,i.snapshot
      FROM public.business_invoices i JOIN public.orders o ON o.id=i.order_id
      WHERE o.chef_id=${chefId} AND i.kind='commission' AND i.issued_at IS NOT NULL ORDER BY i.issued_at DESC,i.id LIMIT 100`);
    return res.json({rows:rows.rows.map(summary)});
  }));
  app.get(partnerPath+"/:invoiceId/pdf", requirePartner(), financeHandler(async(req,res)=>{
    const id=idSchema.safeParse(req.params.invoiceId);
    if (!id.success) throw new FinanceError(404,"Invoice unavailable.");
    const {chefId}=(req as AuthenticatedPartnerRequest).partner!;
    const record=(await db.execute(sql`SELECT i.kind,i.invoice_number,i.issued_at,i.snapshot,a.pdf_bytes,a.pdf_sha256
      FROM public.business_invoices i JOIN public.orders o ON o.id=i.order_id
      LEFT JOIN public.business_invoice_artifacts a ON a.invoice_id=i.id
      WHERE o.chef_id=${chefId} AND i.id=${id.data} AND i.kind='commission' AND i.issued_at IS NOT NULL`)).rows[0];
    if (!record) throw new FinanceError(404,"Invoice unavailable.");
    return pdf(record,res);
  }));

}

async function authorizeCustomerInvoice(req:Request) {
  const [order]=await db.select().from(orders).where(eq(orders.id,req.params.id)).limit(1);
  const header=req.get("authorization");
  const user=header?.startsWith("Bearer ") ? verifyToken(header.slice(7)) : null;
  const guest=(order?.billingSnapshot as {owner?:string}|null)?.owner==="guest";
  const owner=order && !guest && user && hasVerifiedCustomerPhone(user) && user.userId===order.userId;
  const guestOwner=order && guest && canUseOrderGateway(order,undefined,req.get("X-RotiHai-Payment-Proof"));
  if(!order || (!owner && !guestOwner)) throw new FinanceError(404,"Invoice unavailable for this session.");

  if(testPaymentProviders.includes(order.paymentSource ?? "")) return true;
  const exists=(await db.execute(sql`SELECT to_regclass('public.payment_receipts') IS NOT NULL AS installed`)).rows[0];
  if(!exists?.installed) return false;
  const providers=sql.join(testPaymentProviders.map(provider=>sql`${provider}`),sql`, `);
  return (await db.execute(sql`SELECT 1 FROM public.payment_receipts
    WHERE order_id=${order.id} AND provider IN (${providers}) LIMIT 1`)).rows.length>0;
}

function hasTestInvoiceEvidence(record: Record<string, unknown>) {
  const evidence=(record.snapshot as {evidence?:unknown}|null)?.evidence;
  return typeof evidence==="string" && testPaymentProviders.includes(evidence.split(":",1)[0]);
}

function verifyCustomerInvoiceScope(req:Request, testOrder:boolean) {
  if(!testOrder) return false;
  if (hostedFeatures()) return true;
  if(directLoopbackOtpRequest(req)) {
    if(process.env.NODE_ENV==="test" && isOperationsFixtureDatabase()) return true;
    try {
      // The gateway configuration checks the isolated database and development/test environment.
      gatewayConfig();
      return true;
    } catch { /* Keep test documents private when the sandbox is unavailable. */ }
  }
  throw new FinanceError(404,"Invoice unavailable for this session.");
}
