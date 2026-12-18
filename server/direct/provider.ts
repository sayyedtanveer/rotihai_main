import { createHash } from "node:crypto";

export type Send = {phoneId:string; recipient:string; body:string; intent:string};
export type Result = {kind:"sent"; id:string} | {kind:"transient"|"permanent"|"uncertain"};
export interface Provider { send(request: Send):Promise<Result> }

export class MockProvider implements Provider {
  async send(request: Send):Promise<Result> {
    if (!request.phoneId.startsWith("test-") || !request.recipient.startsWith("subject:"))
      return {kind:"permanent"};
    return {kind:"sent",id:"mock."+createHash("sha256").update(request.intent).digest("hex")};
  }
}

// Deliberately no default transport or live credential resolver in P1.
export class MetaCloud implements Provider {
  constructor(private version:string, private resolve:(phoneId:string)=>Promise<string>,
    private transport:typeof fetch, private timeout=5000) {}
  async send({phoneId,recipient,body}:Send):Promise<Result> {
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
      attempted=true;
      const response=await this.transport("https://graph.facebook.com/"+this.version+"/"+phoneId+"/messages",{
        method:"POST",redirect:"error",signal:controller.signal,
        headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:JSON.stringify({messaging_product:"whatsapp",to:recipient,type:"text",text:{body}})
      });
      if(response.status===429) return {kind:"transient"};
      if(!response.ok) return {kind:response.status>=500 || response.status===408?"uncertain":"permanent"};
      const id=(await response.json())?.messages?.[0]?.id;
      return typeof id==="string" && id.length>0 ? {kind:"sent",id} : {kind:"uncertain"};
    } catch {return {kind:attempted?"uncertain":"permanent"};}
    finally {clearTimeout(timer);}
  }
}
