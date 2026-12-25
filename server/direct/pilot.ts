import {z} from "zod";
import {digest,scope,verifyPilotBatch} from "./protocol";
import {MetaCloud} from "./provider";
import {qaRecipientAllowed} from "../hostedQaPolicy";

export const stages=["confirmation","pending","paid","accepted","preparing","assigned","transit",
  "delivered","cancelled","refund","refunded"] as const;
const id=z.string().regex(/^[1-9]\d{4,23}$/);
const template=z.object({
  stage:z.enum(stages),locale:z.enum(["en","hi","hinglish"]),
  name:z.string().regex(/^[a-z0-9_]{1,128}$/),language:z.enum(["en","en_US","en_GB","hi"]),
  status:z.enum(["draft","pending","approved","rejected","paused"]),id:id.optional()
}).strict();
const route=z.object({
  account:id,phone:id,hotel:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),displayNumber:z.string().regex(/^\+[1-9]\d{6,14}$/).optional(),
  connection:z.string().uuid(), tokenRef:z.string().regex(/^(?:DIRECT_META_ACCESS_[A-Z0-9_]{1,32}|WHATSAPP_API_TOKEN)$/),
  recipients:z.array(z.string().regex(/^91[6-9]\d{9}$/)).min(1).max(5),
  templates:z.array(template).max(33).default([])
}).strict();
export type Pilot=ReturnType<typeof createPilot>;
export function createPilot(env:NodeJS.ProcessEnv,key:string,transport:typeof fetch,
    approved:(phone:string)=>boolean=phone=>qaRecipientAllowed("phone",phone,env), shared=false){
  if(scope(env)!=="qa" || env.DIRECT_META_QA!=="true" || env.DIRECT_META_VERSION!=="v25.0")
    throw Error("Invalid QA profile");
  const routes=z.array(route).min(shared?0:1).max(shared?5:2).parse(JSON.parse(env.DIRECT_META_ROUTES??"[]"))
    .map(r=>({...r,active:true,recipients:new Set(r.recipients)}));
  for(const field of shared?["hotel","connection"] as const:["phone","hotel","connection"] as const)
    if(new Set(routes.map(r=>r[field])).size!==routes.length)throw Error("Duplicate binding");
  if(shared && (new Set(routes.map(r=>r.account)).size>1 ||
      new Set(routes.flatMap(r=>[...r.recipients])).size!==routes.reduce((n,r)=>n+r.recipients.size,0)))
    throw Error("Duplicate shared tester");
  const approvedKitchen = env.DIRECT_META_APPROVED_QA_KITCHEN;
  for(const r of routes){
    if (shared ? r.tokenRef!=="WHATSAPP_API_TOKEN" || r.phone!==env.WHATSAPP_PHONE_NUMBER_ID || !r.displayNumber
               : r.tokenRef==="WHATSAPP_API_TOKEN") throw Error("Invalid credential reference");
    if (!shared && !r.hotel.startsWith("RH-DIRECT-TEST-") &&
        (r.hotel !== approvedKitchen || !r.displayNumber))
      throw Error("Kitchen is not explicitly authorized for the Meta QA pilot");
    if([...r.recipients].some(p=>!approved(p)) ||
       new Set(r.templates.map(t=>t.stage+":"+t.locale)).size!==r.templates.length ||
       r.templates.some(t=>(t.locale==="hi")!==(t.language==="hi") || (t.status==="approved"&&!t.id)))
      throw Error("Invalid QA binding");
  }
  const configured=env.DIRECT_META_ROUTES;
  const enabled=()=>scope(env)==="qa" && env.DIRECT_META_QA==="true" &&
    env.DIRECT_META_APPROVED_QA_KITCHEN===approvedKitchen && env.DIRECT_META_ROUTES===configured && env.DIRECT_META_VERSION==="v25.0";
  const routeFor=(connection:string)=>routes.find(r=>r.connection===connection);
  const token=(phone:string)=>{
    const r=routes.find(r=>r.phone===phone);
    const value=r && env[r.tokenRef];
    if(!enabled() || !value || !/^\S{32,}$/.test(value))throw Error("Unavailable credential");
    return value;
  };
  const provider=new MetaCloud("v25.0",async phone=>{
    if(env.DIRECT_META_SEND!=="true")throw Error("Outbound disabled");
    return token(phone);
  },transport);
  const nextSend=new Map<string,number>();
  const subject=(connection:string,p:string)=>connection+":"+digest(key,connection+":"+p);
  const bindings=new Map(routes.flatMap(r=>[...r.recipients].map(p=>[subject(r.connection,p),p] as const)));
  function resolve(connection:string,hash:string){
    const p=bindings.get(connection+":"+hash);
    return enabled() && p && approved(p)?p:undefined;
  }
  return {
    enabled,
    connections:routes.map(r=>r.connection),
    hotels:routes.map(({hotel,connection,phone,account,displayNumber})=>({hotel,connection,phone,account,displayNumber})),
    provider:{async send(msg:import("./provider").Send){
      const r=routes.find(row=>row.phone===msg.phoneId && (!shared || row.recipients.has(msg.recipient)));
      if(!r || !r.recipients.has(msg.recipient) || !approved(msg.recipient) ||
        (msg.template && !r.templates.some(t=>t.status==="approved" && !!t.id &&
          t.name===msg.template?.name && t.language===msg.template.language)))
        return {kind:"permanent" as const};
      const pair=subject(r.connection,msg.recipient);
      if(env.DIRECT_META_SEND!=="true" || !enabled() || !env[r.tokenRef])return {kind:"permanent" as const};
      if((nextSend.get(pair)??0)>Date.now())return {kind:"transient" as const};
      nextSend.set(pair,Date.now()+6000);
      return provider.send(msg);
    }},
    async typing(e:import("./protocol").Event){
      if(!shared || !enabled() || env.DIRECT_META_SEND!=="true" || !approved(e.sender) ||
        !routes.some(r=>r.phone===e.phone && r.account===e.account && r.recipients.has(e.sender)))return;
      try {
        await transport("https://graph.facebook.com/v25.0/"+e.phone+"/messages",{
          method:"POST",redirect:"error",signal:AbortSignal.timeout(1800),
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+token(e.phone)},
          body:JSON.stringify({messaging_product:"whatsapp",status:"read",message_id:e.message,typing_indicator:{type:"text"}})
        }).then(async response=>{await response.body?.cancel();
          if(!response.ok)console.warn("Direct typing unavailable",response.status);});
      }catch{console.warn("Direct typing unavailable");}
    },
    subjects:[...bindings.keys()],
    decode(raw:Buffer,signature:unknown,secret:string){
      if(!enabled())throw Error("Disabled");
      const data=verifyPilotBatch(raw,signature,secret,routes,Date.now(),shared);
      return {ignored:data.ignored,events:data.events.map(({event})=>{
        if(!approved(event.sender))throw Error("Recipient disabled");
        return event;
      })};
    },
    inboundConnection(event:import("./protocol").Event){
      return routes.find(r=>r.phone===event.phone && r.account===event.account && r.recipients.has(event.sender))?.connection;
    },
    matches(c:string,hotel:string,account:string,phone:string){
      const r=routeFor(c);
      return enabled() && !!r && r.hotel===hotel && r.account===account && r.phone===phone;
    },
    recipient:resolve,
    owns(c:string,hash:string,phone:string){
      const p=phone.replace(/^\+/,"");
      return resolve(c,hash)===(p.length===10?"91"+p:p);
    },
    approvedTemplate(c:string,stage:string,locale:string){
      const t=routeFor(c)?.templates.find(x=>x.stage===stage && x.locale===locale);
      return enabled() && t?.status==="approved" && t.id ? {name:t.name,language:t.language}:undefined;
    },
    async health(connection:string){
      const r=routeFor(connection);
      if(!r || !enabled() || (shared?env.DIRECT_META_HEALTH==="false":env.DIRECT_META_HEALTH!=="true"))return "disabled";
      try {
        const response=await transport("https://graph.facebook.com/v25.0/"+r.phone+(shared?"?fields=id,display_phone_number":"?fields=id"),{
          headers:{Authorization:"Bearer "+token(r.phone)},signal:AbortSignal.timeout(5000),redirect:"error"});
        if(!response.ok)return "unavailable";
        const info=await response.json();
        return info.id===r.phone && (!shared || info.display_phone_number?.replace(/\D/g,"")===r.displayNumber?.replace(/\D/g,""))
          ?"reachable":"unavailable";
      } catch {return "unavailable";}
    }
  };
}
