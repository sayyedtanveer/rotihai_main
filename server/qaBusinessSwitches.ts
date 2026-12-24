import type {Express,RequestHandler} from "express";
import type {Pool} from "pg";
import {z} from "zod";
import type {AuthenticatedAdminRequest} from "./adminAuth";
import {validateHostedQa,hostedFeatures} from "./hostedQaPolicy";
import {choices,type Choice} from "../shared/businessChoices";
import {replaceChoices,managedChoices,businessOn} from "./businessSwitchState";
import { qaApplicantWhatsAppConfigured, whatsappOtpConfigured, smsOtpConfigured } from "./services/customerOtpPolicy";

const path="/api/admin/business-switches";
const ids=choices.map(([id])=>id);
const input=z.object({
  enabled:z.boolean(),revision:z.number().int().min(0).max(2147483646),
  requestId:z.string().uuid()
}).strict();
type Row={id:Choice;enabled:boolean;revision:number};
function verified(env:NodeJS.ProcessEnv) {
  if(env.RENDER!=="true" || env.NODE_ENV!=="production" || env.ROTIHAI_HOSTED_QA!=="true") return false;
  try { validateHostedQa(env);return true; } catch {return false;}
}
function reason(id:Choice,env:NodeJS.ProcessEnv,rows:Row[]) {
  const anyMissing=(...names:string[])=>names.some(k=>!env[k]?.trim());
  if(id==="analytics") return "";
  if(id==="agreements") return "";
  if(!hostedFeatures(env)) return "This test site still has restricted access.";
  if(id==="customerSms") {
    if(!rows.find(r=>r.id==="customerCode")?.enabled) return "Customer sign-in codes are paused.";
    if(!whatsappOtpConfigured(env) || !rows.find(r=>r.id==="whatsapp")?.enabled)
      return "Set up WhatsApp sign-in first.";
    if(!smsOtpConfigured(env)) return "Set up the SMS provider and approved customer template.";
    return "";
  }
  if(id==="customerCode" && env.WHATSAPP_CUSTOMER_OTP_ENABLED==="true") {
    return whatsappOtpConfigured(env) && rows.find(r=>r.id==="whatsapp")?.enabled ? "" : "Check WhatsApp sign-in and approved test numbers.";
  }
  if((id==="partnerCode" || id==="riderCode") && qaApplicantWhatsAppConfigured(env) &&
      rows.some(r=>r.id==="whatsapp" && r.enabled)) return "";
  if(id.endsWith("Code")) {
    const prefix=id==="customerCode"?"TWO_FACTOR":id==="partnerCode"?"ROTIHAI_PARTNER":"ROTIHAI_RIDER";
    const provider=env[id==="customerCode"?"CUSTOMER_OTP_PROVIDER":prefix+"_OTP_PROVIDER"];
    if(provider!==undefined && provider!=="2factor") return "Check the sign-in message service.";
    if(anyMissing("TWO_FACTOR_API_KEY",prefix+"_OTP_TEMPLATE")) return "Text message account or approved message is missing.";
    if(anyMissing("ROTIHAI_QA_TEST_PHONES")) return "No test phone numbers are approved.";
  }
  if(id.endsWith("Join")) {
    if(!/^[A-Za-z0-9+/]{43}=$/.test(env.ROTIHAI_ONBOARDING_EVIDENCE_KEY??"")) return "Document protection is missing.";
    const code=id==="partnerJoin"?"partnerCode":"riderCode";
    if(!rows.find(r=>r.id===code)?.enabled) return "Turn on sign-in codes too.";
    if(reason(code,env,rows)) return "Finish setting up sign-in codes first.";
  }
  if(id==="whatsapp" && (anyMissing("ROTIHAI_QA_TEST_PHONES") ||
    (env.WHATSAPP_PROVIDER==="evolution"?anyMissing("EVOLUTION_GO_API_KEY","EVOLUTION_GO_BASE_URL","EVOLUTION_GO_INSTANCE"):
      anyMissing("WHATSAPP_API_TOKEN","WHATSAPP_API_URL","WHATSAPP_PHONE_NUMBER_ID")))) return "Check the WhatsApp account and approved test numbers.";
  if(id==="email" && anyMissing("RESEND_API_KEY","ROTIHAI_QA_TEST_EMAILS","ROTIHAI_ONBOARDING_EMAIL_FROM","ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS","ROTIHAI_ONBOARDING_EMAIL_START_AT","ROTIHAI_ONBOARDING_ADMIN_ORIGIN")) return "Email delivery or approved recipients still need setup.";
  if(id==="push" && anyMissing("CHEF_PUSH_KEY_HEX","CHEF_EXPO_PROJECT_ID","DELIVERY_EXPO_PROJECT_ID","CUSTOMER_EXPO_PROJECT_ID","VAPID_PUBLIC_KEY","VAPID_PRIVATE_KEY")) return "Some apps or browsers still need alert setup.";
  if(id==="hybrid" && (env.ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED!=="true" || env.ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED!=="true")) return "Delivery rates and readiness need approval.";
  if(id==="invoices" && !rows.find(r=>r.id==="finance")?.enabled) return "Turn on business finance too.";
  return "";
}

export async function installBusinessSwitches(app:Express,pool:Pool,guard:RequestHandler,env=process.env) {
  if(!verified(env)) return;
  let status:"missing"|"ready"|"error"="error";
  let snapshot:Row[]=[];
  let pending:Promise<void>|undefined;
  const refresh=()=>{
    if(pending) return pending;
    pending=(async()=>{
      try {
        if(!verified(env)) throw Error();
        if(!managedChoices()){
          const schema=await pool.query("SELECT to_regclass('qa_business.switches') IS NOT NULL AS installed");
          if(schema.rows[0]?.installed!==true){status="missing";return;}
        }
        const data=await pool.query<Row>("SELECT id,enabled,revision FROM qa_business.switches WHERE id=ANY($1::text[])",[ids]);
        // Existing sites have thirteen rows. Materialize the optional setting only on first authorized edit.
        if(!data.rows.some(r=>r.id==="customerSms")) data.rows.push({id:"customerSms",enabled:false,revision:0});
        if(data.rows.length!==ids.length || !ids.every(id=>data.rows.some(r=>r.id===id && typeof r.enabled==="boolean" && Number.isInteger(r.revision)))) throw Error();
        snapshot=data.rows;
        replaceChoices(new Map(snapshot.map(r=>[r.id,r.enabled])));
        status="ready";
      } catch(e) {
        status=!managedChoices() && ["42P01","3F000"].includes((e as {code?:string}).code??"")?"missing":"error";
      }
    })().finally(()=>{pending=undefined;});
    return pending;
  };
  await refresh();
  const poll=setInterval(()=>void refresh(),3000);
  poll.unref();
  app.get("/api/registration-options",(_req,res)=>{
    res.set("Cache-Control","no-store");
    if(!managedChoices()) return res.json({managed:false});
    const ready=hostedFeatures(env) && /^[A-Za-z0-9+/]{43}=$/.test(env.ROTIHAI_ONBOARDING_EVIDENCE_KEY??"");
    return res.json({managed:true,resume:ready,partner:ready && businessOn("partnerJoin"),rider:ready && businessOn("riderJoin")});
  });
  app.get(path,guard,async(req:AuthenticatedAdminRequest,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!verified(env)||req.admin?.role!=="super_admin"||req.admin.managed) return res.sendStatus(403);
    await refresh();
    if(status!=="ready") return res.status(503).json({setup:status==="missing"});
    try {
      const ready=(await pool.query(`SELECT
        to_regclass('public.business_onboarding_cases') IS NOT NULL AS applications,
        to_regclass('public.business_onboarding_agreement_versions') IS NOT NULL AS agreements,
        to_regclass('public.business_finance_permissions') IS NOT NULL AS finance,
        to_regclass('public.business_invoices') IS NOT NULL AS invoices,
        to_regclass('public.craving_search_events') IS NOT NULL AS analytics,
        to_regclass('public.hybrid_delivery_executions') IS NOT NULL AS hybrid`)).rows[0];
      return res.json(snapshot.map(row=>{
        const check=row.id.endsWith("Join")?"applications":row.id;
        const warning=ready?.[check]===false?"The test site still needs setup for this feature.":"";
        return {...row,reason:reason(row.id,env,snapshot)||warning};
      }));
    } catch {return res.sendStatus(503);}
  });
  app.patch(path+"/:id",guard,async(req:AuthenticatedAdminRequest,res)=>{
    res.set("Cache-Control","private, no-store");
    const actor=req.admin;
    if(!verified(env)||!actor?.adminId||actor.role!=="super_admin"||actor.managed) return res.sendStatus(403);
    const id=ids.find(i=>i===req.params.id);
    const form=input.safeParse(req.body);
    if(!id||!form.success||Object.keys(req.query).length||!req.is("application/json")) return res.sendStatus(400);
    const {enabled,revision,requestId}=form.data;
    try {
      const db=await pool.connect();
      let discard=false;
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL statement_timeout='2500ms'");
        if(id==="customerSms") await db.query("INSERT INTO qa_business.switches(id,enabled) VALUES($1,false) ON CONFLICT(id) DO NOTHING",[id]);
        const old=(await db.query<Row>("SELECT id,enabled,revision FROM qa_business.switches WHERE id=$1 FOR UPDATE",[id])).rows[0];
        const active=await db.query(`SELECT 1 FROM public.admin_users a WHERE id=$1 AND role='super_admin'
          AND password_hash NOT LIKE 'temporary:%' AND to_jsonb(a)->>'access_disabled_at' IS NULL
          AND NOT coalesce((to_jsonb(a)->>'access_managed')::boolean,false)
          AND coalesce((to_jsonb(a)->>'session_version')::integer,0)=$2 FOR SHARE`,[actor.adminId,actor.sessionVersion??0]);
        if(!active.rowCount){await db.query("ROLLBACK");return res.sendStatus(403);}
        if(!old) throw Error();
        const prior=(await db.query("SELECT * FROM qa_business.history WHERE request_id=$1",[requestId])).rows[0];
        if(prior ? prior.id!==id || prior.actor!==actor.adminId || prior.enabled!==enabled || prior.revision!==revision+1
          : old.revision!==revision || old.enabled===enabled) {
          await db.query("ROLLBACK");return res.sendStatus(409);
        }
        if(!prior) {
          await db.query("UPDATE qa_business.switches SET enabled=$2,revision=revision+1 WHERE id=$1",[id,enabled]);
          await db.query("INSERT INTO qa_business.history(request_id,id,actor,previous,enabled,revision) VALUES($1,$2,$3,$4,$5,$6)",
            [requestId,id,actor.adminId,old.enabled,enabled,revision+1]);
        }
        await db.query("COMMIT");
      } catch(e) {
        try{await db.query("ROLLBACK");}catch{discard=true;}
        throw e;
      } finally {db.release(discard);}
      if(pending) await pending;
      await refresh();
      return res.sendStatus(status==="ready"?204:503);
    }catch{return res.sendStatus(503);}
  });
  return ()=>clearInterval(poll);
}
