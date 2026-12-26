import {commerce} from "./commerce";
import {assignDefault} from "./defaultPlan";
import {operations} from "./operations";
import express,{type Express,type RequestHandler} from "express";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import type {AuthenticatedAdminRequest} from "../adminAuth";
import type {AuthenticatedPartnerRequest} from "../partnerAuth";
import {transaction,type Runtime} from "./store";
import {decode,digest,equal,signature,synthetic} from "./protocol";

const webhook="/api/webhooks/whatsapp";
const admin="/api/admin/whatsapp";
const unavailable={message:"Direct is unavailable"};
type Secrets={verify:string;sign:string};
export function limiter(limit:number):RequestHandler {
  const clients=new Map<string,number>();
  let until=0;
  return (req,res,next)=>{
    if(Date.now()>=until){clients.clear();until=Date.now()+60000;}
    const ip=req.ip??"unknown";
    const count=clients.get(ip)??0;
    if(count>=limit || (!count && clients.size>=2000)){res.sendStatus(429);return;}
    clients.set(ip,count+1);
    next();
  };
}

export function installWebhook(app:Express,keys:Secrets,allowed:()=>boolean,
  persist:(events:ReturnType<typeof decode>["events"],id:string)=>Promise<number>,pilot?:Runtime["pilot"]|(()=>Runtime["pilot"]),refresh?:()=>Promise<void>){
  const rate=limiter(300);
  app.get(webhook,rate,(req,res)=>{
    res.set("Cache-Control","no-store");
    if(!allowed()) return res.sendStatus(503);
    const challenge=req.query["hub.challenge"];
    if(req.query["hub.mode"]!=="subscribe" || !equal(req.query["hub.verify_token"],keys.verify) ||
       typeof challenge!=="string" || !/^\d{1,128}$/.test(challenge)) return res.sendStatus(403);
    res.type("text/plain").send(challenge);
  });
  const parser=express.raw({type:"application/json",limit:"128kb",inflate:false});
  app.post(webhook,rate,(req,res,next)=>{
    if(!allowed()) return res.sendStatus(503);
    parser(req,res,(err?:{status?:number})=>{
      if(err) return res.sendStatus(err.status===413?413:400);
      next();
    });
  },async(req,res)=>{
    const correlation=randomUUID();
    res.set("X-Request-Id",correlation);
    if(!Buffer.isBuffer(req.body) || !signature(req.body,req.get("X-Hub-Signature-256"),keys.sign)){
      console.warn(JSON.stringify({component:"direct",correlation,state:"rejected"}));
      return res.sendStatus(401);
    }
    try {await refresh?.();} catch{return res.sendStatus(503);}
    const provider=typeof pilot==="function"?pilot():pilot;
    let data;
    try {data=provider?provider.decode(req.body,req.get("X-Hub-Signature-256"),keys.sign):decode(req.body);} catch{return res.sendStatus(400);}
    try {
      const accepted=await persist(data.events,correlation);
      console.info(JSON.stringify({component:"direct",correlation,accepted,ignored:data.ignored+data.events.length-accepted}));
      res.sendStatus(200);
    } catch {res.status(503).json(unavailable);}
  });
}
const revision=z.number().int().nonnegative().max(2147483646);
const uuid=z.string().uuid();
const command=z.discriminatedUnion("action",[
  z.object({action:z.literal("pilot"),id:uuid}).strict(),
  z.object({action:z.literal("shared_tester"),chefId:z.string().min(1).max(128),tester:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
  z.object({action:z.literal("settings"),enabled:z.boolean(),welcome:z.string().trim().min(1).max(400),revision}).strict(),
  z.object({action:z.literal("register"),chefId:z.string().min(1).max(128),account:synthetic,phone:synthetic}).strict(),
  z.object({action:z.literal("status"),id:uuid,status:z.enum(["active","paused","revoked"]),revision}).strict(),
  z.object({action:z.literal("retry"),id:uuid,connectionId:uuid}).strict()
]);
export async function dashboard(rt:Runtime){
  if(rt.shared)await rt.shared.refresh(true);
  const {rows:[settings]}=await rt.pool.query(`SELECT enabled,welcome,revision,heartbeat,
    coalesce(heartbeat>now()-interval '90 seconds',false) AS healthy FROM wa_settings WHERE environment=$1`,[rt.env]);
  if(!settings) throw Error();
  const {rows:connections}=await rt.pool.query(`SELECT c.id,c.chef_id,h.name,c.phone_number_id,c.business_account_id,c.status,c.revision,
    (SELECT max(i.received_at) FROM wa_inbox_events i WHERE i.connection_id=c.id) AS last_inbound_at,
    h.is_verified AND h.is_active AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=h.id) AS eligible FROM wa_connections c JOIN chefs h ON h.id=c.chef_id
    WHERE c.environment=$1 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND ($2::uuid[] IS NULL OR c.id=ANY($2)) ORDER BY h.name`,[rt.env,rt.pilot?.connections??rt.verification?.fixtures.map(f=>f.connection)??null]);
  const {rows:failures}=await rt.pool.query(`SELECT * FROM (
      SELECT o.id::text,c.id AS connection_id,o.correlation,o.state,o.error_code,o.attempts,o.created_at,'out' AS direction
      FROM wa_outbox o JOIN wa_connections c ON c.id=o.connection_id WHERE c.environment=$1 AND ($2::uuid[] IS NULL OR c.id=ANY($2)) AND o.state IN ('dead','uncertain')
      UNION ALL SELECT i.id::text,c.id,i.correlation,i.state,i.error_code,i.attempts,i.received_at,'in'
      FROM wa_inbox_events i JOIN wa_connections c ON c.id=i.connection_id WHERE c.environment=$1 AND ($2::uuid[] IS NULL OR c.id=ANY($2)) AND i.state='dead'
    ) errors ORDER BY created_at DESC LIMIT 100`,[rt.env,rt.pilot?.connections??rt.verification?.fixtures.map(f=>f.connection)??null]);
  const {rows:audit}=await rt.pool.query("SELECT actor,action,connection_id,occurred_at,before_state,after_state FROM wa_audit WHERE ($1::uuid[] IS NULL OR connection_id=ANY($1)) ORDER BY id DESC LIMIT 50",[rt.pilot?.connections??rt.verification?.fixtures.map(f=>f.connection)??null]);
  const {rows:[queue]}=await rt.pool.query(`SELECT
    (SELECT count(*) FROM wa_inbox_events WHERE ($1::uuid[] IS NULL OR connection_id=ANY($1)) AND state='pending') AS inbound,
    (SELECT count(*) FROM wa_outbox WHERE ($1::uuid[] IS NULL OR connection_id=ANY($1)) AND state IN ('pending','sending')) AS outbound`,[rt.pilot?.connections??rt.verification?.fixtures.map(f=>f.connection)??null]);
  const testOrders=rt.verification?(await rt.pool.query(`SELECT w.order_id,(SELECT f.state FROM order_gateway_refunds f WHERE f.order_id=w.order_id AND f.state<>'failed' LIMIT 1) AS refund FROM wa_checkouts w
    JOIN orders o ON o.id=w.order_id AND o.user_id=w.customer_id WHERE w.connection_id=ANY($1::uuid[])
    AND o.billing_snapshot->>'verificationRun'=$2`,[rt.verification.fixtures.map(f=>f.connection),rt.verification.run])).rows.map(r=>({id:r.order_id,refund:r.refund})):undefined;
  return {shared:rt.shared?{displayNumber:rt.shared.displayNumber,testers:rt.shared.testers()}:undefined,pilots:rt.pilot?.hotels.map(({hotel,connection,displayNumber})=>({hotel,connection,displayNumber})),settings,connections,failures,audit,queue,testOrders,simulator:rt.env==="local"&&!!rt.verification&&rt.allowed(),environment:rt.env,allowed:rt.allowed(),provider:rt.pilot?"meta_qa":"mock",outbound:!!rt.pilot && process.env.DIRECT_META_SEND==="true"};
}

export async function change(rt:Runtime,actor:string,request:string,input:z.infer<typeof command>){
  return transaction(rt.pool,async db=>{
    const {rows:[s]}=await db.query("SELECT enabled,revision FROM wa_settings WHERE environment=$1 FOR UPDATE",[rt.env]);
    if(!s) throw Error();
    const fingerprint=digest(rt.key,JSON.stringify(input));
    const prior=await db.query("SELECT actor,request_hash FROM wa_audit WHERE correlation=$1",[request]);
    if(prior.rowCount) return prior.rows[0].actor===actor && prior.rows[0].request_hash===fingerprint?200:409;
    let id:string|null=null,before="",after="";
    if(rt.pilot && input.action==="register")return 403;
    if(input.action==="shared_tester"){
      if(rt.env!=="qa" || !rt.allowed() || !rt.shared || !rt.checkoutSchema)return 403;
      const result=await rt.shared.assign(db,input.chefId,input.tester);
      if(!result)return 409;
      id=result.id;
      before=result.replacedMock?"mock":"unassigned";
      after=result.created?"pending":"tester added";
      if(rt.commerce && result.created && id)await assignDefault(db,rt.env,id,actor);
    } else if(input.action==="pilot"){
      if(rt.shared)return 403;
      const binding=rt.pilot?.hotels.find(r=>r.connection===input.id);
      if(rt.env!=="qa" || !rt.pilot?.enabled() || !binding)return 403;
      const inserted=await db.query(`INSERT INTO wa_connections(id,environment,provider,chef_id,business_account_id,phone_number_id)
        SELECT $1,'qa','meta_qa',h.id,$3,$4 FROM chefs h WHERE h.id=$2 AND h.is_verified AND h.is_active
        AND EXISTS(SELECT 1 FROM partner_users WHERE chef_id=h.id) ON CONFLICT DO NOTHING RETURNING id`,
        [binding.connection,binding.hotel,binding.account,binding.phone]);
      if(!inserted.rowCount)return 409;
      id=input.id;
      after="pending";
    } else if(input.action==="settings"){
      if(s.revision!==input.revision) return 409;
      await db.query("UPDATE wa_settings SET enabled=$1,welcome=$2,revision=revision+1 WHERE environment=$3",
        [input.enabled,input.welcome,rt.env]);
      before=s.enabled+"@"+s.revision;
      after=input.enabled+"@"+(s.revision+1);
    } else if(input.action==="register"){
      const {rows:[row]}=await db.query(`INSERT INTO wa_connections(environment,chef_id,business_account_id,phone_number_id)
        SELECT $1,h.id,$3,$4 FROM chefs h WHERE h.id=$2 AND h.is_active AND h.is_verified
        AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=h.id)
        ON CONFLICT DO NOTHING RETURNING id`,[rt.env,input.chefId,input.account,input.phone]);
      if(!row) return 409;
      id=row.id;
      after="pending";
    } else if(input.action==="status"){
      const {rows:[c]}=await db.query(`SELECT c.status,h.is_active AND h.is_verified AND
        EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=h.id) AS eligible
        FROM wa_connections c JOIN chefs h ON h.id=c.chef_id
        WHERE c.environment=$1 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND c.id=$2 AND c.revision=$3 FOR UPDATE OF c`,[rt.env,input.id,input.revision]);
      if(!c || c.status==="revoked" || (input.status==="active" && !c.eligible)) return 409;
      id=input.id;
      if(input.status==="active" && rt.commerce && rt.pilot && process.env.DIRECT_EMBEDDED_SIGNUP==="true" &&
        !(await db.query("SELECT 1 FROM wa_commerce_profiles WHERE connection_id=$1 AND validated_at IS NOT NULL AND NOT demo AND (expires_at IS NULL OR expires_at>now())",[input.id])).rowCount)return 409;
      before=c.status;
      after=input.status;
      await db.query(`UPDATE wa_connections SET status=$2, revision=revision+1,
        approved_at=CASE WHEN $2='active' THEN now() ELSE approved_at END,
        revoked_at=CASE WHEN $2='revoked' THEN now() ELSE revoked_at END WHERE id=$1`,[id,after]);
    } else {
      const result=await db.query(`UPDATE wa_outbox o SET state='pending',attempts=0,next_attempt_at=now(),error_code=NULL
        FROM wa_connections c,wa_conversations v,wa_messages m WHERE o.id=$1 AND c.id=$2 AND o.connection_id=c.id
        AND c.environment=$3 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND c.status='active' AND o.state='dead' AND o.error_code='transient'
        AND v.id=o.conversation_id AND v.expires_at>now() AND v.state='OPEN'
        AND o.settings_revision=$4 AND m.id=o.message_id AND m.provider_key IS NULL`,
        [input.id,input.connectionId,rt.env,s.revision]);
      if(!s.enabled || !rt.allowed()) throw Error();
      if(!result.rowCount) return 409;
      await db.query("UPDATE wa_messages SET status='queued' WHERE id=(SELECT message_id FROM wa_outbox WHERE id=$1)",[input.id]);
      id=input.connectionId;
      before="dead:"+input.id;
      after="pending";
    }
    if(rt.commerce && id && (input.action==="register" || input.action==="pilot"))
      await assignDefault(db,rt.env,id,actor);
    await db.query(`INSERT INTO wa_audit(actor,connection_id,action,correlation,before_state,after_state,request_hash)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[actor,id,input.action,request,before,after,fingerprint]);
    return 200;
  });
}

export function installControls(app:Express,rt:Runtime,guard:RequestHandler,partnerGuard:RequestHandler){
  const rate=limiter(120);
  if(rt.env==="qa" && rt.shared && rt.journey){
    app.post("/api/direct/menu-login",limiter(360),async(req,res)=>{
      res.set("Cache-Control","no-store");
      const input=z.object({destination:z.string().min(40).max(700),action:z.enum(["request","poll","cancel"])}).strict().safeParse(req.body);
      if(!input.success || !req.is("application/json") || req.get("origin")!=="https://rotihai-qa-frontend.onrender.com")
        return res.sendStatus(400);
      try{
        const {browserStep}=await import("./browserLogin");
        const {customerOtpOptions}=await import("../services/customerOtpPolicy");
        const {businessOn}=await import("../businessSwitchState");
        const {qaRecipientAllowed}=await import("../hostedQaPolicy");
        const auth=await import("../userAuth");
        if(!businessOn("customerCode") || customerOtpOptions().preferred!=="whatsapp" ||
          !auth.configuredCustomerJwtSecret() || process.env.DIRECT_META_SEND!=="true")return res.sendStatus(503);
        const {destination,action}=input.data;
        const step=await transaction(rt.pool,db=>browserStep(db,rt,destination,action,phone=>qaRecipientAllowed("phone",phone)));
        if(!step)return res.sendStatus(410);
        if(step.state!=="approved" || !step.phone){
          if(step.match)rt.wake?.();
          return res.json({state:step.state,match:step.match});
        }
        const {storage}=await import("../storage");
        const {user,isNewUser}=await storage.resolveVerifiedCustomer(step.phone,"Customer",()=>auth.hashPassword(randomUUID()));
        res.json({state:"approved",user:{id:user.id,name:user.name,phone:user.phone},
          accessToken:auth.generateAccessToken(user,true,isNewUser),refreshToken:auth.generateRefreshToken(user,true)});
      }catch{res.sendStatus(503);}
    });
    // Only storefront requests opt in. Continue through the regular OTP handlers and limits.
    app.post(["/api/user/otp/send","/api/user/otp/verify"],async(req,res,next)=>{
      if(req.body?.menuDestination===undefined)return next();
      try{
        const {resolveDestination}=await import("./webEntry");
        const phone=resolveDestination(rt,req.body.menuDestination);
        if(!phone || req.body.phone!==undefined || !req.is("application/json"))
          return res.status(400).json({message:"Reopen the menu from WhatsApp or enter your mobile number."});
        delete req.body.menuDestination;
        req.body.phone=phone;
        next();
      }catch{res.sendStatus(503);}
    });
    app.post("/api/direct/web-entry",limiter(40),async(req,res)=>{
      res.set("Cache-Control","no-store");
      const data=z.object({chef:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),token:z.string().regex(/^[A-Za-z0-9_-]{40,700}$/)}).strict().safeParse(req.body);
      if(!data.success||!req.is("application/json"))return res.sendStatus(400);
      try{
        const auth=req.get("authorization");
        const customer=auth?.startsWith("Bearer ")?(await import("../userAuth")).verifyToken(auth.slice(7)):null;
        const {redeemEntry}=await import("./webEntry");
        const result=await transaction(rt.pool,db=>redeemEntry(db,rt,data.data.chef,data.data.token,
          customer?.phoneVerified?customer.phone:undefined));
        if(!result)return res.sendStatus(410);
        res.json(result);
      }catch{res.sendStatus(503);}
    });
  }
  const secure:RequestHandler=(req,res,next)=>{
    res.set("Cache-Control","no-store");
    const user=(req as AuthenticatedAdminRequest).admin;
    if(!user?.adminId || user.managed || user.role!=="super_admin") return res.sendStatus(403);
    next();
  };
  if(rt.env==="qa" && !rt.pilot && !rt.verification){
    let running=false;
    app.post(admin+"/qa-rehearsal",rate,guard,secure,limiter(4),async(req,res)=>{
      if(!req.is("application/json") || !z.object({scenario:z.literal("hotel-a")}).strict().safeParse(req.body).success)
        return res.sendStatus(400);
      if(!rt.allowed())return res.sendStatus(403);
      if(running)return res.sendStatus(409);
      running=true;
      try{
        const {fixtureHotel,simulate,mockScope}=await import("./qaMock");
        const fixture=await fixtureHotel(rt);
        const result=await simulate(fixture,installWebhook,()=>mockScope(rt));
        await fixtureHotel(rt);
        console.info(JSON.stringify({component:"direct-qa-rehearsal",run:result.orderId,status:result.status}));
        res.json(result);
      }catch{res.status(503).json({message:"Check QA test mode, worker and Hotel A draft."});}
      finally{running=false;}
    });
  }
  if(rt.commerce)commerce(app,rt,[rate,guard,secure],[rate,partnerGuard]);
  if(rt.journey)operations(app,rt,[rate,guard,secure],[rate,partnerGuard]);
  if(rt.pilot)app.post(admin+"/provider-health",rate,guard,secure,async(req,res)=>{
    const id=uuid.safeParse(req.body?.connection);
    if(!id.success || !rt.allowed())return res.sendStatus(403);
    if(rt.shared)await rt.shared.refresh();
    const {rows:[c]}=await rt.pool.query(`SELECT chef_id,business_account_id,phone_number_id FROM wa_connections
      WHERE id=$1 AND environment='qa' AND provider='meta_qa' AND revoked_at IS NULL
      AND (${rt.shared?"status IN ('pending','active','paused')":"status='active'"})`,[id.data]);
    if(!c || !rt.pilot?.matches(id.data,c.chef_id,c.business_account_id,c.phone_number_id))return res.sendStatus(404);
    return res.json({state:await rt.pilot.health(id.data)});
  });
  app.get(admin+"/orders",rate,guard,secure,async(_req,res)=>{
    if(!rt.checkoutSchema)return res.json([]);
    try{
      const {rows}=await rt.pool.query(`SELECT o.id,c.chef_id AS "chefId",h.name AS "chefName",
        o.payment_status AS "paymentStatus",o.status,o.total,o.created_at AS "createdAt",
        CASE WHEN d.state->'entitlement'->>'route'='hotel' OR d.state->>'route' IN ('hotel_pending','hotel_confirmed') THEN 'hotel'
          WHEN d.state->'entitlement'->>'route'='platform' OR d.state->>'route' IN ('platform_offer','platform_assigned') OR o.assigned_to IS NOT NULL THEN 'rider'
          ELSE 'unassigned' END AS method,d.state->>'route' AS route,
        ${rt.checkout?"(SELECT state FROM order_gateway_refunds WHERE order_id=o.id ORDER BY CASE WHEN state IN ('created','pending') THEN 0 WHEN state='success' THEN 1 ELSE 2 END LIMIT 1)":"NULL"} AS refund
        FROM wa_checkouts w JOIN wa_connections c ON c.id=w.connection_id JOIN chefs h ON h.id=c.chef_id
        JOIN orders o ON o.id=w.order_id AND o.user_id=w.customer_id AND o.chef_id=c.chef_id
        ${rt.hybridSchema?"LEFT JOIN hybrid_delivery_executions d ON d.order_id=o.id":"CROSS JOIN (SELECT NULL::jsonb AS state) d"}
        WHERE c.environment=$1 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND o.billing_snapshot->>'orderSource'='WHATSAPP'
        AND ($2::uuid[] IS NULL OR c.id=ANY($2))
        AND ($3::text IS NULL OR o.billing_snapshot->>'verificationRun'=$3)
        ORDER BY o.created_at DESC LIMIT 500`,[rt.env,rt.pilot?.connections??rt.verification?.fixtures.map(f=>f.connection)??null,rt.verification?.run??null]);
      res.json(rows);
    }catch{res.status(503).json(unavailable);}
  });
  app.get(admin+"/connections",rate,guard,secure,async(_req,res)=>{
    try {res.json(await dashboard(rt));} catch {res.status(503).json(unavailable);}
  });
  app.patch(admin+"/settings",rate,guard,secure,async(req,res)=>{
    const input=command.safeParse(req.body);
    const key=uuid.safeParse(req.get("Idempotency-Key"));
    if(!input.success || !key.success) return res.sendStatus(400);
    if(rt.verification&&input.data.action!=="settings")return res.sendStatus(403);
    try {
      const code=await change(rt,(req as AuthenticatedAdminRequest).admin!.adminId,key.data,input.data);
      res.status(code).json({ok:code===200});
    } catch {res.status(503).json(unavailable);}
  });
  app.get("/api/partner/whatsapp/status",rate,partnerGuard,async(req,res)=>{
    res.set("Cache-Control","no-store");
    const p=(req as AuthenticatedPartnerRequest).partner;
    if(!p?.chefId || !p.partnerId || Object.keys(req.query).length) return res.sendStatus(403);
    try {
      const result=await rt.pool.query(`SELECT c.status FROM wa_connections c
        JOIN partner_users p ON p.chef_id=c.chef_id WHERE c.environment=$1 AND c.provider='${rt.pilot?"meta_qa":"mock"}' AND c.chef_id=$2
        AND p.id=$3 AND c.status<>'revoked'`,[rt.env,p.chefId,p.partnerId]);
      if(!result.rowCount) return res.sendStatus(404);
      res.json({status:result.rows[0].status});
    } catch {res.status(503).json(unavailable);}
  });
}
