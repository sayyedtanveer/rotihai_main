import type {Reply} from './journey';
import { createHash } from "node:crypto";

export type Send = {template?:{name:string;language:string;authenticationCode?:string};reply?:Reply;phoneId:string; recipient:string; body:string; intent:string};
export type Result = {kind:"sent"; id:string} | {kind:"transient"|"permanent"|"uncertain"};
export interface Provider { send(request: Send):Promise<Result> }

export class MockProvider implements Provider {
  async send(request: Send):Promise<Result> {
    if(request.reply)messagePayload(request.reply);
    if (!request.phoneId.startsWith("test-") || !request.recipient.startsWith("subject:"))
      return {kind:"permanent"};
    return {kind:"sent",id:"mock."+createHash("sha256").update(request.intent).digest("hex")};
  }
}

export function messagePayload(reply:Reply){
  if(reply.menuUrl){
    const url=new URL(reply.menuUrl);
    if(url.origin!=="https://rotihai-qa-frontend.onrender.com" || url.username || url.password ||
       !url.pathname.startsWith("/order/") || !reply.label || reply.label.length>20 || reply.menuUrl.length>2000)
      throw Error("Invalid menu destination");
    return {type:"interactive",interactive:{type:"cta_url",body:{text:reply.body},
      action:{name:"cta_url",parameters:{display_text:reply.label,url:url.href}}}};
  }
  if(reply.native){
    const {catalog,ids}=reply.native;
    if(!ids.length||ids.length>30||new Set(ids).size!==ids.length)throw Error("Invalid menu");
    return {type:"interactive",interactive:{type:"product_list",header:{type:"text",text:reply.label},
      body:{text:reply.body},action:{catalog_id:catalog,sections:[{title:reply.label.slice(0,24),
        product_items:ids.map(product_retailer_id=>({product_retailer_id}))}]}}};
  }
  if(reply.flow)return {type:"interactive",interactive:{type:"flow",body:{text:reply.body},
    action:{name:"flow",parameters:{flow_message_version:"3",flow_token:reply.flow.token,
      ...(reply.flow.draft?{mode:"draft"}:{}),flow_id:reply.flow.id,flow_cta:reply.label,flow_action:"navigate",flow_action_payload:{screen:"ADDRESS"}}}}};
  const {body,choices,label,image}=reply;
  if(!choices.length)return {type:"text",text:{body}};
  if(choices.length>10 || body.length>1024 || choices.some(c=>c.id.length>200||c.title.length>20))throw Error("Invalid interaction");
  const buttons=choices.length<=3 && choices.every(c=>!c.description);
  return {type:"interactive",interactive:{type:buttons?"button":"list",body:{text:body},
    ...(buttons && image?{header:{type:"image",image:{link:image}}}:{}),
    action:buttons?{buttons:choices.map(({id,title})=>({type:"reply",reply:{id,title}}))}
      :{button:label,sections:[{rows:choices}]}}};
}

// Deliberately no default transport or live credential resolver in P1.
export class MetaCloud implements Provider {
  constructor(private version:string, private resolve:(phoneId:string)=>Promise<string>,
    private transport:typeof fetch, private timeout=5000) {}
  async send({phoneId,recipient,body,reply,template}:Send):Promise<Result> {
    if (!/^v[0-9]{1,3}\.\d+$/.test(this.version) || !/^\d{5,24}$/.test(phoneId) ||
        !/^\d{7,15}$/.test(recipient) || !body || body.length>4096) return {kind:"permanent"};
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),this.timeout);
    let attempted=false;
    try {
      const token=await Promise.race([this.resolve(phoneId),new Promise<string>((_,reject)=>{
        controller.signal.addEventListener("abort",()=>reject(Error("timeout")),{once:true});
      })]);
      if (!token || controller.signal.aborted) return {kind:"permanent"};
      const code = template?.authenticationCode;
      if (code !== undefined && (template?.name !== "rotihai_login_otp" || !/^\d{6}$/.test(code))) return {kind:"permanent"};
      const components = code ? [
        {type:"body", parameters:[{type:"text", text:code}]},
        {type:"button", sub_type:"url", index:"0", parameters:[{type:"text", text:code}]}
      ] : undefined;
      // The free QA sender has its own approved Meta template name.
      const name = code && phoneId === "1487363457788833" && process.env.ROTIHAI_HOSTED_QA === "true"
        ? "rotihai_login_otp0" : template?.name;
      const payload=template?{type:"template",template:{name,language:{code:template.language},components}}
        :messagePayload(reply??{body,choices:[],label:""});
      attempted=true;
      const response=await this.transport("https://graph.facebook.com/"+this.version+"/"+phoneId+"/messages",{
        method:"POST",redirect:"error",signal:controller.signal,
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify({messaging_product:"whatsapp",to:recipient,...payload})
      });
      if(response.status===429) return {kind:"transient"};
      if(!response.ok){
        if(response.status>=500 || response.status===408)return {kind:"uncertain"};
        const error=await response.json().catch(()=>null);
        return {kind:[130429,131056,4,80007].includes(error?.error?.code)?"transient":"permanent"};
      }
      const id=(await response.json())?.messages?.[0]?.id;
      return typeof id==="string" && id.length>0 ? {kind:"sent",id} : {kind:"uncertain"};
    } catch {return {kind:attempted?"uncertain":"permanent"};}
    finally {clearTimeout(timer);}
  }
}
