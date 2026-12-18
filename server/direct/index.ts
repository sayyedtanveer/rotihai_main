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
  const runtime:Runtime={env,pool,key,allowed};
  installWebhook(app,{sign,verify},allowed,(events,id)=>accept(runtime,events,id));
  return async()=>{
    const result=await pool.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='wa_connections' AND column_name='journey_config') AS installed");
    runtime.journey=result.rows[0].installed===true;
    installControls(app,runtime,requireSuperAdmin(),requirePartner());
    startWorker(runtime);
  };
}
