import {readRun,localRequest} from "./localProfile";
import type {Express} from "express";
import {pool} from "@shared/db";
import {requireSuperAdmin} from "../adminAuth";
import {requirePartner} from "../partnerAuth";
import {directQaEnabled} from "./qaGate";
import {hostedFeatures} from "../hostedQaPolicy";
import {createPilot,type Pilot} from "./pilot";
import {sharedQaSender} from "./sharedQa";
import {scope} from "./protocol";
import {installControls,installWebhook} from "./routes";
import {startWorker,accept,type Runtime} from "./store";

export function directFoundation(app:Express){
  const env=scope(process.env);
  const meta=process.env.DIRECT_META_QA==="true";
  if(meta && env!=="qa")return;
  const sign=meta?process.env.DIRECT_META_APP_SECRET:process.env.DIRECT_MOCK_SIGNING_SECRET;
  const verify=meta?process.env.DIRECT_META_VERIFY_TOKEN:process.env.DIRECT_MOCK_VERIFY_TOKEN;
  const {
    DIRECT_SUBJECT_KEY:key,JWT_SECRET:jwt}=process.env;
  if(!env || !sign || !verify || !key || !jwt ||
    [sign,verify,key,jwt].some(v=>v.length<32) || new Set([sign,verify,key,jwt]).size!==4) return;
  let pilot:Pilot|undefined;
  let shared:Runtime["shared"];
  if(meta){
    try {
      if(process.env.DIRECT_META_SHARED_QA_SENDER) shared=sharedQaSender(pool,key,process.env,fetch);
      else pilot=createPilot(process.env,key,fetch);
    }
    catch {console.warn("Direct QA provider configuration rejected");return;}
  }
  let ready=!shared;
  const allowed=()=>ready && (!pilot || pilot.enabled()) && scope(process.env)===env && (env==="local" || directQaEnabled(hostedFeatures(),meta));
  const verification=readRun();
  const runtime:Runtime={env,pool,key,shared,get pilot(){return shared?.pilot??pilot;},verification,allowed:()=>allowed()&&(!verification||verification.until>Date.now())};
  if(verification)app.use("/api",(req,res,next)=>{
    if(!localRequest(req)||!runtime.allowed())return res.sendStatus(403);
    next();
  });
  installWebhook(app,{sign,verify},allowed,(events,id)=>accept(runtime,events,id),()=>runtime.pilot,shared?.refresh);
  return async()=>{
    if(shared){
      try {await shared.refresh(true);ready=true;}
      catch {console.warn("Direct shared QA sender schema or configuration unavailable");return;}
    }
    const result=await pool.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wa_connections' AND column_name='journey_config') AS installed");
    runtime.journey=result.rows[0].installed===true;
    if(runtime.journey)runtime.hybridSchema=(await pool.query("SELECT to_regclass('public.hybrid_delivery_executions') IS NOT NULL AS installed")).rows[0].installed;
    if(runtime.journey)runtime.checkoutSchema=(await pool.query("SELECT to_regclass('public.wa_checkouts') IS NOT NULL AS installed")).rows[0].installed;
    if(runtime.journey && ((env==="local" && process.env.DIRECT_LOCAL_CHECKOUT==="true") ||
      (env==="qa" && process.env.DIRECT_QA_SANDBOX_CHECKOUT==="true" && runtime.allowed() &&
       process.env.ROTIHAI_ORDER_PAYMENT_PROVIDER==="cashfree_sandbox"))){
      const check=await pool.query("SELECT to_regclass('public.wa_checkouts') IS NOT NULL AND to_regclass('public.order_gateway_attempts') IS NOT NULL AND to_regclass('public.order_gateway_refunds') IS NOT NULL AND to_regclass('public.payment_receipts') IS NOT NULL AS installed");
      if(check.rows[0].installed){
        runtime.checkout=true;
        (await import("./checkout")).installCheckout(app,runtime);
      }
    }
    if(verification){
      const local=await import("./localVerification");
      await local.assertFixtures(runtime,verification);
      local.installVerification(app,runtime,requireSuperAdmin());
      (await import("./simulator")).installSimulator(app,runtime,requireSuperAdmin());
    }
    runtime.commerce=runtime.checkoutSchema && (await pool.query("SELECT to_regclass('public.wa_usage') IS NOT NULL AND to_regclass('public.wa_invoice_previews') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wa_commerce_profiles' AND column_name='recipient_slots') AND to_regprocedure('public.wa_capture_usage()') IS NOT NULL AS installed")).rows[0].installed;
    if(runtime.commerce)await (await import("./invoicePreview")).registerPreview(app,runtime);
    installControls(app,runtime,requireSuperAdmin(),requirePartner());
    startWorker(runtime);
  };
}
