import {readRun,localRequest} from "./localProfile";
import type {Express} from "express";
import {pool} from "@shared/db";
import {requireSuperAdmin} from "../adminAuth";
import {requirePartner} from "../partnerAuth";
import {businessOn} from "../businessSwitchState";
import {hostedFeatures} from "../hostedQaPolicy";
import {scope} from "./protocol";
import {installControls,installWebhook} from "./routes";
import {startWorker,accept,type Runtime} from "./store";

export function directFoundation(app:Express){
  const env=scope(process.env);
  const {DIRECT_MOCK_SIGNING_SECRET:sign,DIRECT_MOCK_VERIFY_TOKEN:verify,
    DIRECT_SUBJECT_KEY:key,JWT_SECRET:jwt}=process.env;
  if(!env || !sign || !verify || !key || !jwt ||
    [sign,verify,key,jwt].some(v=>v.length<32) || new Set([sign,verify,key,jwt]).size!==4) return;
  const allowed=()=>scope(process.env)===env && (env==="local" || (hostedFeatures() && businessOn("whatsapp",false)));
  const verification=readRun();
  const runtime:Runtime={env,pool,key,verification,allowed:()=>allowed()&&(!verification||verification.until>Date.now())};
  if(verification)app.use("/api",(req,res,next)=>{
    if(!localRequest(req)||!runtime.allowed())return res.sendStatus(403);
    next();
  });
  installWebhook(app,{sign,verify},allowed,(events,id)=>accept(runtime,events,id));
  return async()=>{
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
    installControls(app,runtime,requireSuperAdmin(),requirePartner());
    startWorker(runtime);
  };
}
