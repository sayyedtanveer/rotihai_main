import test from "node:test";
import assert from "node:assert/strict";
import {advance,configSchema,type Context} from "../server/direct/journey";
import {messagePayload} from "../server/direct/provider";

const fixture=(chef:string):Context=>({
  chef,config:configSchema.parse({name:"Kitchen",welcome:"Hello",languages:["en","hi","hinglish"],ordering:true,support:true,minutes:30}),
  catalog:[{chef,id:"bread",name:"Bread",stock:30,category:"Meals",price:1200,description:""}],
  guided:true,qaWeb:true,open:true,now:1000,binding:"test-fixture-binding",
  quote:async()=>{throw Error("No chat checkout")}
});
for(const chef of ["chef_A","restaurant-B"])test("web link is scoped to "+chef,async()=>{
  const ctx=fixture(chef);
  const {session,reply}=await advance(undefined,{text:"Hi"},1000,ctx);
  assert.deepEqual(reply!.choices.map(c=>session.buttons[c.id].op),["webMenu","webTrack","talk"]);
  const [menu,track]=reply!.choices;
  const result=await advance(session,{token:menu.id},1001,ctx);
  assert.equal(messagePayload(result.reply!).type,"text");
  assert.equal(result.reply!.body.split("\n").at(-1),"https://rotihai-qa-frontend.onrender.com/order/"+chef+"?source=whatsapp");
  assert.match((await advance(session,{token:track.id},1001,ctx)).reply!.body,/\/my-orders$/);
  for(const changed of [{open:false},{catalog:[]},{chef:"other"},{qaWeb:false}]){
    const stale=await advance(session,{token:menu.id},1001,{...ctx,...changed});
    assert.doesNotMatch(stale.reply!.body,/https:/);
  }
});
test("language, cart and chat survive web entry",async()=>{
  const ctx=fixture("alpha");
  const {session}=await advance(undefined,{text:"नमस्ते"},1000,ctx);
  session.cart=[{id:"bread",quantity:2}];
  const web=await advance(session,{text:"hi"},1001,ctx);
  assert.equal(web.session.lang,"hi");
  assert.deepEqual(web.session.cart,session.cart);
  assert.ok(Object.values(web.session.buttons).some(v=>v.op==="cart"));
  const chat=await advance(web.session,{text:"Hi"},1002,{...ctx,qaWeb:false});
  assert.ok(Object.values(chat.session.buttons).some(v=>v.op==="browse"));
  assert.deepEqual(chat.session.cart,session.cart);
});
