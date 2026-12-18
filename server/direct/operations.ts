import type {Express,RequestHandler} from "express";
import type {AuthenticatedPartnerRequest} from "../partnerAuth";
import type {AuthenticatedAdminRequest} from "../adminAuth";
import {z} from "zod";
import {supportAllowed,configSchema,type Session} from "./journey";
import {seal,unseal} from "./seal";
import {digest,openWindow} from "./protocol";
import {transaction,type Runtime} from "./store";
import {enqueue} from "./session";
import {translator} from "./words";

const version=z.number().int().nonnegative();
const settings=z.object({id:z.string().uuid(),version,config:configSchema}).strict();
const request=z.object({version,action:z.enum(["claim","release","reply","resume"]),text:z.string().trim().min(1).max(900).optional()}).strict();
const admin="/api/admin/whatsapp/journeys",partner="/api/partner/whatsapp/journeys";
export function operations(app:Express,rt:Runtime,admins:RequestHandler[],partners:RequestHandler[]){
  for(const path of [admin,partner]){
    const staff=path===partner;
    app.get(path,...(staff?partners:admins),async(req,res)=>{
      res.set("Cache-Control","no-store");
      const p=(req as AuthenticatedPartnerRequest).partner;
      if(staff && (!p?.partnerId||!p.chefId||Object.keys(req.query).length))return res.sendStatus(403);
      try{
        const {rows}=await rt.pool.query(`SELECT v.id,v.connection_id,v.journey_state,v.version,v.last_inbound_at,
          v.cart_units,v.cart_until,v.cart_revision,v.quote_until,v.assigned_partner,v.last_problem,v.sealed_session,
          c.chef_id,h.name,v.state FROM wa_conversations v JOIN wa_connections c ON c.id=v.connection_id
          JOIN chefs h ON h.id=c.chef_id WHERE c.environment=$1 AND v.journey_state IS NOT NULL AND ($5::uuid[] IS NULL OR c.id=ANY($5))
          AND ($2::boolean=false OR (c.chef_id=$3 AND c.status='active' AND h.is_active AND h.is_verified
          AND EXISTS(SELECT 1 FROM partner_users WHERE chef_id=c.chef_id AND id=$4)))
          ORDER BY v.last_inbound_at DESC LIMIT 100`,[rt.env,staff,p?.chefId??null,p?.partnerId??null,rt.verification?.fixtures.map(f=>f.connection)??null]);
        const sessions=rows.map(({sealed_session,assigned_partner,...v})=>{
          let session:Session|undefined;
          if(sealed_session){
            try{session=unseal<Session>(rt.key,v.connection_id+":"+v.id,sealed_session);}
            catch{v.last_problem="SESSION_KEY_UNAVAILABLE";}
          }
          const mine=staff && assigned_partner===p?.partnerId;
          return {...v,mine,claimed:!!assigned_partner,
            items:session?.cart?.map(({id,quantity,variantId}:Session["cart"][number])=>({id,quantity,variantId})),
            question:mine && rt.allowed() && v.state==='OPEN' && openWindow(v.last_inbound_at)?session?.question:undefined};
        });
        const links=staff?[]:(await rt.pool.query(`SELECT c.id,h.name,c.journey_config,c.journey_revision FROM wa_connections c
          JOIN chefs h ON h.id=c.chef_id WHERE c.environment=$1 AND c.status='active' AND ($2::uuid[] IS NULL OR c.id=ANY($2))`,[rt.env,rt.verification?.fixtures.map(f=>f.connection)??null])).rows;
        res.json({sessions,links});
      }catch{res.sendStatus(503);}
    });
  }
  app.patch(admin,...admins,async(req,res)=>{
    const data=settings.safeParse(req.body);
    const actor=(req as AuthenticatedAdminRequest).admin!.adminId;
    const rid=z.string().uuid().safeParse(req.get("Idempotency-Key"));
    if(!data.success||!rid.success)return res.sendStatus(400);
    const {id,config,version}=data.data;
    if(rt.verification&&!rt.verification.fixtures.some(f=>f.connection===id))return res.sendStatus(403);
    try {
      const code=await transaction(rt.pool,async db=>{
        const r=await db.query(`UPDATE wa_connections SET journey_config=$3,journey_revision=journey_revision+1
          WHERE environment=$1 AND id=$2 AND status='active' AND journey_revision=$4`,
          [rt.env,id,JSON.stringify(config),version]);
        if(!r.rowCount)return 409;
        await db.query(`INSERT INTO wa_audit(actor,connection_id,action,correlation,request_hash,before_state,after_state)
          VALUES($1,$2,'configure_journey',$3,$4,$5,$6)`,[actor,id,rid.data,digest(rt.key,JSON.stringify(config)),String(version),String(version+1)]);
        return 200;
      });
      res.sendStatus(code);
    }catch{res.sendStatus(503);}
  });
  app.post(partner+"/:id/handoff",...partners,async(req,res)=>{
    const p=(req as AuthenticatedPartnerRequest).partner;
    if(rt.verification&&!rt.verification.fixtures.some(f=>f.partner===p?.partnerId&&f.chef===p?.chefId))return res.sendStatus(403);
    const data=request.safeParse(req.body);
    const rid=z.string().uuid().safeParse(req.get("Idempotency-Key"));
    if(!p?.partnerId || !p.chefId)return res.sendStatus(403);
    if(!data.success || !rid.success || !z.string().uuid().safeParse(req.params.id).success)return res.sendStatus(400);
    const {version,action,text}=data.data;
    if((action==="reply")!==!!text)return res.sendStatus(400);
    try{
      const code=await transaction(rt.pool,async db=>{
        const {rows:[v]}=await db.query(`SELECT v.*,s.revision AS settings_version,c.journey_revision AS cfg_version
          FROM wa_conversations v JOIN wa_connections c ON c.id=v.connection_id JOIN wa_settings s USING(environment)
          JOIN partner_users p ON p.chef_id=c.chef_id JOIN chefs h ON h.id=c.chef_id
          WHERE v.id=$1 AND c.environment=$2 AND p.id=$3 AND c.chef_id=$4 AND c.status='active'
          AND h.is_active AND h.is_verified AND s.enabled FOR UPDATE OF v FOR SHARE OF c,s`,
          [req.params.id,rt.env,p.partnerId,p.chefId]);
        if(!v)return 404;
        if(!rt.allowed() || !openWindow(v.last_inbound_at) || !supportAllowed(action,v.assigned_partner,p.partnerId,v.version,version) ||
           v.journey_state!=="HUMAN_HANDOVER" || v.state!=="OPEN")return 409;
        const pending=await db.query("SELECT 1 FROM wa_outbox WHERE conversation_id=$1 AND state IN ('pending','sending')",[v.id]);
        if(pending.rowCount)return 409;
        const aad=v.connection_id+":"+v.id;
        const session=unseal<Session>(rt.key,aad,v.sealed_session);
        if(action==="resume"){
          session.state="MAIN_MENU";session.buttons={};delete session.question;
          if(session.until<=Date.now()){session.cart=[];delete session.address;delete session.note;session.rev++;}
        }
        const owner=action==="claim"||action==="reply"?p.partnerId:null;
        await db.query(`UPDATE wa_conversations SET version=version+1,assigned_partner=$2,journey_state=$3,sealed_session=$4,
          cart_units=$5,cart_revision=$6 WHERE id=$1`,[v.id,owner,session.state,seal(rt.key,aad,session),
          session.cart.reduce((n,i)=>n+i.quantity,0),session.rev]);
        if(text||action==="resume")await enqueue(db,rt,v.connection_id,v.id,version+1,v.cfg_version,v.settings_version,
          rid.data,{body:text??translator(session.lang)("guide"),label:"",choices:[]},text?"staff":"bot");
        await db.query(`INSERT INTO wa_audit(actor,connection_id,action,correlation,request_hash,after_state)
          VALUES($1,$2,$3,$4,$5,$6)`,[p.partnerId,v.connection_id,action,rid.data,digest(rt.key,JSON.stringify(data.data)),session.state]);
        return 200;
      });
      res.sendStatus(code);
    }catch{res.sendStatus(503);}
  });
}
