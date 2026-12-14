import { createHash } from "node:crypto";
import type { Express } from "express";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { FinanceError, financeHandler, financePermission, financePilot } from "./businessFinanceAccess";

const sources = [
  { id:"restaurant-circular-167", document:"CBIC Circular 167/23/2021-GST", url:"https://cbic-gst.gov.in/pdf/Circular-167-17-12-2021-GST.pdf", published:"2021-12-17", effective:"2022-01-01", scope:"Restaurant services and ECO invoicing" },
  { id:"goods-2025-09", document:"Central Tax (Rate) 09/2025", url:"https://egazette.gov.in/WriteReadData/2025/266209.pdf", published:"2025-09-17", effective:"2025-09-22", scope:"Goods classification and rates" },
  { id:"delivery-2026-gazette", document:"27 October 2026 Gazette, including 06/2026 and 09/2026", url:"https://egazette.gov.in/WriteReadData/2026/277456.pdf", published:"2026-10-27", effective:"2026-11-01", scope:"Delivery rates, ITC and ECO liability" },
  { id:"council-updates", document:"GST Council press-release index", url:"https://gstcouncil.gov.in/press-release", scope:"Discovery only. New entries require legal review." },
  { id:"cbic-updates", document:"CBIC tax information index", url:"https://taxinformation.cbic.gov.in/", scope:"Discovery only. Review published notifications manually." },
] as const;

async function installed() {
  return (await db.execute(sql`SELECT to_regclass('public.business_gst_source_checks') IS NOT NULL AS ready`)).rows[0]?.ready === true;
}

async function sourceDigest(url:string) {
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(18_000)});
  if (!response.ok || !response.body) throw new Error("source unavailable");
  const reader=response.body.getReader();
  const digest=createHash("sha256");
  let length=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>12*1024*1024) throw new Error("source limit");
      digest.update(value);
    }
  } finally { await reader.cancel().catch(()=>{}); }
  if (!length) throw new Error("empty source");
  return digest.digest("hex");
}

async function checkSource(source:typeof sources[number], actor:string) {
  let contentHash:string|undefined;
  try { contentHash=await sourceDigest(source.url); } catch { /* Preserve the previous successful digest. */ }
  return db.transaction(async tx=>{
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"rotihai.gst.source."+source.id},0))`);
    const last=(await tx.execute(sql`SELECT content_sha256 FROM public.business_gst_source_checks
      WHERE source_key=${source.id} AND content_sha256 IS NOT NULL ORDER BY id DESC LIMIT 1`)).rows[0];
    const state=!contentHash ? "unavailable" : !last ? "baseline" : last.content_sha256===contentHash ? "unchanged" : "changed";
    await tx.execute(sql`INSERT INTO public.business_gst_source_checks(source_key,official_url,state,content_sha256,checked_by)
      VALUES(${source.id},${source.url},${state},${contentHash ?? null},${actor})`);
    if (state==="changed") await tx.execute(sql`INSERT INTO public.business_finance_exceptions(area,source_key,code)
      VALUES('gst',${"source:"+source.id},'Official source changed. Review the legal instrument before drafting rules.')
      ON CONFLICT(area,source_key,code) DO UPDATE SET updated_at=now()`);
    return {id:source.id,state};
  });
}

export function registerBusinessGstOfficialSources(app:Express) {
  const path="/api/admin/business-finance/official-sources";
  const authorize=requireAdminOrManager();
  app.get(path,authorize,financeHandler(async(_req,res)=>{
    const ready=await installed();
    const history=ready ? (await db.execute(sql`SELECT source_key,official_url,state,content_sha256,checked_at,checked_by FROM (
      SELECT *,row_number() OVER(PARTITION BY source_key ORDER BY id DESC) AS position
      FROM public.business_gst_source_checks) checks WHERE position<=12 ORDER BY checked_at DESC`)).rows : [];
    return res.json({sources,history,installed:ready,scheduled:financePilot()&&process.env.ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED==="true"});
  }));
  app.post(path+"/check",authorize,financeHandler(async(req,res)=>{
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    await db.transaction(tx=>financePermission(tx,actor,"tax_prepare"));
    if (!await installed()) throw new FinanceError(409,"Apply the reviewed official-source migration first.");
    return res.json({checks:await Promise.all(sources.map(source=>checkSource(source,actor)))});
  }));
}

export function startGstOfficialSourceChecks() {
  if (financePilot()&&process.env.ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED==="true") {
    const run=()=>void installed().then(async ready=>{if(ready) await Promise.all(sources.map(source=>checkSource(source,"scheduled-check")));})
      .catch(()=>console.warn("[gst-sources] Official-source check unavailable."));
    setTimeout(run,30_000).unref();
    setInterval(run,24*60*60*1000).unref();
  }
}
