import { randomUUID } from "node:crypto";
import type { Express, Request } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { FinanceError, financeHandler, financePermission, type FinanceTransaction } from "./businessFinanceAccess";
import { digest, openEvidence, sealEvidence, validateEvidenceUpload } from "./onboardingPrivateData";
import { DocumentError, processDocument } from "./documentProcessing";

const actor=(req:Request)=>(req as AuthenticatedAdminRequest).admin!.adminId;
const root="/api/admin/business-finance";
const permission:Record<string,string>={tax:"tax_prepare",customer:"invoice_prepare",commission:"invoice_prepare",
  debit:"invoice_prepare",credit:"invoice_prepare",partner:"settlement_prepare",rider:"settlement_prepare",runs:"settlement_prepare"};
const draft=z.object({revision:z.number().int().nonnegative(),values:z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,48}$/),z.string().max(30000))}).strict();
const context=(who:string,key:string)=>JSON.stringify(["finance",who,key]);
export async function workspaceReady(){
  return (await db.execute(sql`SELECT to_regclass('public.business_gst_reviews') IS NOT NULL AS ready`)).rows[0].ready===true;
}
export async function attachProof(tx:FinanceTransaction,who:string,kind:"rule"|"invoice",id:string,file:unknown,expected?:string){
  if(file===undefined)return;
  const bytes=typeof file==="string"&&file.length<2800000&&validateEvidenceUpload(file,"application/pdf");
  if(!bytes||expected&&digest(bytes)!==expected)throw new FinanceError(400,"Choose the same valid PDF, up to 2 MB, and try again.");
  try { await processDocument("agreement",{bytes,mediaType:"application/pdf"}); }
  catch(e){if(e instanceof DocumentError)throw new FinanceError(e.status,e.message);throw e;}
  const key=randomUUID();
  const sealed=sealEvidence(bytes,context(who,key));
  await tx.execute(sql`INSERT INTO public.business_finance_evidence(id,rule_id,invoice_id,actor_id,sha256,sealed)
    VALUES(${key},${kind==="rule"?id:null},${kind==="invoice"?id:null},${who},${digest(bytes)},${JSON.stringify(sealed)}::jsonb)`);
}
export function registerFinanceWorkspace(app:Express){
  const operator=requireAdminOrManager();
  const drafts=root+"/drafts/:operation";
  app.get(drafts,operator,financeHandler(async(req,res)=>{
    const key=String(req.params.operation),who=actor(req);
    if(!Object.hasOwn(permission,key))throw new FinanceError(400,"Choose a preparation form.");
    const row=await db.transaction(async tx=>{
      await financePermission(tx,who,permission[key]);
      return (await tx.execute(sql`SELECT revision,sealed,updated_at FROM public.business_finance_drafts WHERE actor_id=${who} AND operation=${key}`)).rows[0];
    });
    return res.json(row?{revision:row.revision,updated:row.updated_at,values:JSON.parse(openEvidence(row.sealed as ReturnType<typeof sealEvidence>,context(who,key)).toString())}:{revision:0});
  }));
  app.post(drafts,operator,financeHandler(async(req,res)=>{
    const key=String(req.params.operation),who=actor(req),parsed=draft.safeParse(req.body);
    if(!Object.hasOwn(permission,key)||!parsed.success||JSON.stringify(req.body).length>65000)throw new FinanceError(400,"Check draft fields and length.");
    const {revision,values}=parsed.data;
    const result=await db.transaction(async tx=>{
      await financePermission(tx,who,permission[key]);
      const body=JSON.stringify(sealEvidence(Buffer.from(JSON.stringify(values)),context(who,key)));
      const saved=revision===0?await tx.execute(sql`INSERT INTO public.business_finance_drafts(actor_id,operation,revision,sealed)
        VALUES(${who},${key},1,${body}::jsonb) ON CONFLICT DO NOTHING RETURNING revision`):
        await tx.execute(sql`UPDATE public.business_finance_drafts SET revision=revision+1,updated_at=now(),sealed=${body}::jsonb
        WHERE actor_id=${who} AND operation=${key} AND revision=${revision} RETURNING revision`);
      if(!saved.rows.length)throw new FinanceError(409,"A newer draft exists. Reload before editing.");
      return saved.rows[0];
    });
    return res.json(result);
  }));
  for(const action of ["review","cancel"]){
    app.post(root+"/tax-rules/:id/"+action,operator,financeHandler(async(req,res)=>{
      const who=actor(req),id=z.string().uuid().safeParse(req.params.id);
      const data=z.object({reason:z.string().trim().min(3).max(250),decision:z.enum(["reviewing","rejected","cancelled"])}).strict().safeParse(req.body);
      if(!id.success||!data.success||(action==="cancel")!==(data.data.decision==="cancelled"))throw new FinanceError(400,"Select a rule and enter a decision with a reason.");
      const {decision,reason}=data.data;
      await db.transaction(async tx=>{
        await financePermission(tx,who,action==="cancel"?"tax_prepare":"tax_approve");
        const rule=(await tx.execute(sql`SELECT prepared_by FROM public.business_gst_rules WHERE id=${id.data} FOR UPDATE`)).rows[0];
        if(!rule|| (who===rule.prepared_by)!==(action==="cancel"))throw new FinanceError(403,"Only the author can withdraw a submission. A different person must review it.");
        await tx.execute(sql`INSERT INTO public.business_gst_reviews(rule_id,actor_id,decision,reason) VALUES(${id.data},${who},${decision},${reason})`);
      });
      return res.json({decision});
    }));
  }
  app.get(root+"/evidence/:id",operator,financeHandler(async(req,res)=>{
    const id=z.string().uuid().safeParse(req.params.id);
    if(!id.success)throw new FinanceError(400,"Select a valid document.");
    const file=await db.transaction(async tx=>{
      await financePermission(tx,actor(req),"invoice_read");
      return (await tx.execute(sql`SELECT actor_id,sealed,sha256 FROM public.business_finance_evidence WHERE id=${id.data}`)).rows[0];
    });
    if(!file)throw new FinanceError(404,"Evidence unavailable.");
    const bytes=openEvidence(file.sealed as ReturnType<typeof sealEvidence>,context(String(file.actor_id),id.data));
    if(digest(bytes)!==file.sha256)throw new FinanceError(409,"Evidence integrity check failed.");
    return res.set("X-Content-Type-Options","nosniff").attachment("finance-evidence.pdf").type("application/pdf").send(bytes);
  }));
}
