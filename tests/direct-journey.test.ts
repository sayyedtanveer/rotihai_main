import test from "node:test";
import assert from "node:assert/strict";
import {supportAllowed,advance,validCart,parseAddress,type Input,type Context,type Session,type Item} from "../server/direct/journey";
import {seal,unseal} from "../server/direct/seal";
import {messagePayload} from "../server/direct/provider";
import {decode} from "../server/direct/protocol";
import {buildBill} from "../shared/billing";
const item:Item={chef:"A",category:"Meals",name:"Thali",description:"Daily meal",id:"meal",variantId:"full",size:"Full",stock:4,price:12000};
function fixture(){
  let seq=0,s:Session|undefined;
  const ctx:Context={config:{name:"Test",welcome:"Hello",minutes:30,support:true,languages:["en","hi","hinglish"],ordering:true},
    now:1700000000000,chef:"A",open:true,binding:"test",catalog:[item],
    quote:async(items,fields,location)=>{
      assert.equal(fields[5],"400070");assert.equal(location[0],19);
      assert.equal(items[0].id,"meal");assert.equal(items[0].variantId,"full");
      return {ref:"quote",expires:ctx.now+300000,version:"v1",original:24000,savings:1000,
        lines:["2 × Thali Full ₹230.00"],bill:buildBill(23000,3000,500,0,0,0,100)};
    }};
  async function send(input:Input){
    ctx.binding="bound-"+(++seq);
    const r=await advance(s,input,ctx.now,ctx);
    s=unseal<Session>("private","tenant",seal("private","tenant",r.session));
    if(r.reply){assert.ok(r.reply.choices.length<=10);messagePayload(r.reply);}
    return r.reply;
  }
  function button(op:string,value?:string){
    const pair=Object.entries(s!.buttons).find(([,a])=>a.op===op && (!value||a.value===value));
    assert.ok(pair,"Missing "+op+" at "+s?.state);return pair[0];
  }
  const tap=(op:string,value?:string)=>send({token:button(op,value)});
  async function start(){
    await send({text:"Hi"});await tap("language","en");
  }
  async function choose(){
    await start();await tap("browse");await tap("category");await tap("product");await tap("size");
  }
  async function cart(){await choose();await send({text:"2"});}
  async function address(){
    await cart();await tap("address");await tap("add");await send({text:"10|Demo|Road|Area|Mumbai|400070|Park"});
    await send({point:[19,72]});
  }
  return {ctx,send,tap,button,start,choose,cart,address,get s(){return s!;}};
}
function mixed(){
 const f=fixture();
 f.ctx.catalog=[{...item,image:"https://example.org/photo.jpg"},
  {...item,id:"bread",name:"Roti",variantId:undefined,price:1200,offer:1000,limit:3},
  {...item,id:"foreign",chef:"B",name:"Other kitchen"}];
 return f;
}
for(const lang of ["en","hi","hinglish"])test("quick menu and absolute cart edits "+lang,async()=>{
 const f=mixed(),other=mixed();
 await f.send({text:"Hi"});await f.tap("language",lang);
 const menu=await f.tap("browse");
 assert.doesNotMatch(menu!.body,/Other kitchen/);
 await other.start();await other.tap("browse");
 const reply=await f.send({text:lang==="hi"?"१×२, २×३":"1x2, 2x3"});
 assert.match(reply!.body,/₹240\.00/);assert.match(reply!.body,/₹30\.00/);
 assert.equal(other.s.cart.length,0);
 await f.send({text:"1x2,2x3"});assert.deepEqual(f.s.cart.map(l=>l.quantity),[2,3]);
 await f.send({text:"1X3\n2*1"});assert.deepEqual(f.s.cart.map(l=>l.quantity),[3,1]);
 await f.send({text:"2x0"});assert.equal(f.s.cart.length,1);
 await f.tap("browse");await f.send({text:"2x2"});assert.equal(f.s.cart.length,2);
 await f.tap("address");assert.equal(f.s.state,"ADDRESS_SELECTION");
});
test("quick changes are atomic on stale menu, invalid input, cap, stock and foreign items",async()=>{
 const f=mixed();await f.start();await f.tap("browse");
 for(const text of ["1x1,2x4","1x2,1x1","1x2,3x2","1x5","1x2,2x-1","1x1,2x1=0"]){
  await f.send({text});assert.equal(f.s.cart.length,0);assert.equal(f.s.rev,0);
 }
 f.ctx.catalog.reverse();await f.send({text:"1x2"});assert.equal(f.s.cart[0].id,"meal");
 await f.tap("browse");f.ctx.catalog[1].offer=1100;
 await f.send({text:"1x1,2x2"});assert.equal(f.s.error,"refreshMenu");
 assert.equal(f.s.cart[0].quantity,2);assert.equal(f.s.cart.length,1);
 f.ctx.catalog[1].stock=0;await f.send({text:"1x1,2x2"});assert.equal(f.s.cart[0].quantity,2);
 const photo=await f.tap("detail","1");assert.equal(photo?.image,"https://example.org/photo.jpg");
});
test("quick menu paginates within Meta limits and preserves variants across pages",async()=>{
 const f=fixture();f.ctx.catalog=Array.from({length:14},(_,i)=>({...item,variantId:String(i),size:"Size "+i,category:"Group "+i}));
 await f.start();await f.tap("browse");await f.tap("next");
 await f.send({text:"1x1"});assert.equal(f.s.cart.length,0);
 await f.send({text:"7x1,8x2"});assert.deepEqual(f.s.cart.map(l=>l.variantId),["6","7"]);
 await f.tap("browse");await f.tap("categories");await f.tap("category");assert.equal(f.s.state,"PRODUCT_SELECTION");
});
test("persistent journey with encrypted round trip after every step",async()=>{
 const f=fixture();await f.address();
 const review=await f.tap("confirm");assert.equal(f.s.state,"CHECKOUT_QUOTE");
 assert.match(review!.body,/266\.00/);
 const ready=await f.tap("accept");assert.equal(f.s.state,"READY_FOR_CHECKOUT");
 assert.match(ready!.body,/No order/);
 console.log("Synthetic journey:",ready!.body);
});
for(const locale of ["hi","hinglish","en"])test("language "+locale,async()=>{
 const f=fixture();await f.send({text:"hi"});await f.tap("language",locale);assert.equal(f.s.lang,locale);
 await f.tap("browse");await f.send({text:"back"});assert.equal(f.s.state,"MAIN_MENU");
});
test("previous, foreign and fabricated IDs cannot mutate a cart",async()=>{
 const f=fixture();await f.start();const token=f.button("browse");
 await f.tap("browse");await f.send({token});assert.equal(f.s.error,"stale");
 await f.send({token:"meal:1:price=0"});assert.equal(f.s.cart.length,0);
 assert.equal(validCart([{id:"meal",variantId:"full",quantity:1}],{...f.ctx,chef:"B"}),false);
});
test("availability, stock, variants and product offer caps",()=>{
 const f=fixture(),line={id:"meal",variantId:"full",quantity:2};
 assert.ok(validCart([line],f.ctx));assert.ok(!validCart([{...line,variantId:"small"}],f.ctx));
 assert.ok(!validCart([{...line,quantity:5}],f.ctx));
 f.ctx.catalog=[{...item,limit:1}];assert.ok(!validCart([line],f.ctx));
 f.ctx.catalog=[];assert.ok(!validCart([line],f.ctx));
});
test("quantity, item instructions, cart instructions and remove",async()=>{
 const f=fixture();await f.choose();
 for(const v of ["-1","0","2.2","2;price=1"])await f.send({text:v});
 assert.equal(f.s.cart.length,0);
 await f.send({text:"2"});await f.tap("line");await f.tap("edit");await f.send({text:"3"});
 assert.equal(f.s.cart[0].quantity,3);
 await f.tap("line");await f.tap("note");await f.send({text:"no chilli"});
 assert.equal(f.s.cart[0].specialInstructions,"no chilli");
 await f.tap("notes");await f.send({text:"ring bell"});assert.equal(f.s.note,"ring bell");
 await f.tap("line");await f.tap("remove");assert.equal(f.s.cart.length,0);
});
test("expiry and replay recovery",async()=>{
 const f=fixture();await f.cart();const token=f.button("clear");
 const older=await advance(f.s,{token},f.s.last-10,f.ctx);assert.equal(older.session.cart.length,1);
 f.ctx.now+=31*60000;await f.send({token});assert.equal(f.s.state,"LANGUAGE_SELECTION");assert.equal(f.s.cart.length,0);
});
test("closed kitchen and disabled ordering",async()=>{
 const f=fixture();await f.start();f.ctx.open=false;await f.tap("browse");assert.equal(f.s.error,"closed");
 f.ctx.open=true;f.ctx.config.ordering=false;await f.send({text:"menu"});assert.equal(Object.values(f.s.buttons).some(b=>b.op==="browse"),false);
});
test("menu pagination and stale availability",async()=>{
 const f=fixture();f.ctx.catalog=Array.from({length:22},(_,i)=>({...item,id:String(i),name:"Dish "+i}));
 await f.start();await f.tap("browse");await f.tap("category");await f.tap("next");
 assert.equal(f.s.page,1);f.ctx.catalog=[];await f.tap("product");assert.equal(f.s.error,"unavailable");
});
test("invalid address, invalid location, unserviceable address",async()=>{
 assert.ok(!parseAddress("flat|street"));assert.ok(!parseAddress("1|2|3|4|5|000000"));
 const f=fixture();await f.address();await f.tap("add");await f.send({text:"1|2|3|4|5|400070"});
 await f.send({point:[999,999]});assert.equal(f.s.state,"LOCATION");await f.send({point:[19,72]});
 f.ctx.quote=async()=>{throw {code:"OUTSIDE_ZONE"}};await f.tap("confirm");
 assert.equal(f.s.error,"outside");assert.equal(f.s.quote,undefined);
});
for(const reason of ["expired","pricing","delivery policy"])test("reconfirm "+reason,async()=>{
 const f=fixture();await f.address();await f.tap("confirm");
 if(reason==="expired")f.ctx.now+=300000;
 else{const quote=f.ctx.quote;f.ctx.quote=async(...a)=>({...await quote(...a),version:reason});}
 await f.tap("accept");assert.equal(f.s.state,"CHECKOUT_QUOTE");
 await f.tap("accept");assert.equal(f.s.state,"READY_FOR_CHECKOUT");
 await f.tap("cart");assert.equal(f.s.quote,undefined);await f.tap("clear");assert.equal(f.s.cart.length,0);
});
test("handover pauses automation",async()=>{
 const f=fixture();await f.start();await f.tap("talk");assert.equal(f.s.state,"HUMAN_HANDOVER");
 assert.equal(await f.send({text:"restart"}),undefined);
});
test("restart, cancel and returning conversation",async()=>{
 const f=fixture();await f.cart();await f.send({text:"restart"});assert.equal(f.s.cart.length,0);
 await f.send({text:"cancel"});assert.equal(f.s.state,"CANCELLED");await f.send({text:"Hi"});
 assert.equal(f.s.state,"LANGUAGE_SELECTION");
});
test("private address and note ciphertext is context-bound",()=>{
 const v=seal("key","hotel:a",{address:"PRIVATE ROAD"});assert.ok(!v.includes("PRIVATE ROAD"));
 assert.throws(()=>unseal("key","hotel:b",v));assert.throws(()=>unseal("key","hotel:a",v.slice(2)));
});
test("provider lists, buttons and location input",()=>{
 const choices=Array.from({length:10},(_,i)=>({id:String(i),title:"Choice "+i}));
 assert.equal(messagePayload({body:"a",label:"menu",choices}).interactive?.type,"list");
 assert.equal(messagePayload({body:"a",label:"menu",choices:choices.slice(0,2)}).interactive?.type,"button");
 assert.throws(()=>messagePayload({body:"a",label:"menu",choices:[...choices,...choices]}));
 const data={object:"whatsapp_business_account",entry:[{id:"test-a",changes:[{field:"messages",value:{
   metadata:{phone_number_id:"test-p"},messages:[{id:"event",timestamp:"1700000000",type:"location",from:"test-subject",location:{latitude:19,longitude:72}}]}}]}]};
 assert.deepEqual(decode(Buffer.from(JSON.stringify(data)),1700000000000).events[0].input?.point,[19,72]);
});

test("handover requires a current claim and matching owner",()=>{
 assert.ok(supportAllowed("claim",null,"staff",1,1));
 for(const action of ["release","reply","resume"]){
  assert.ok(!supportAllowed(action,"staff","other",2,2));
  assert.ok(!supportAllowed(action,"staff","staff",2,1));
  assert.ok(supportAllowed(action,"staff","staff",2,2));
 }
 assert.ok(!supportAllowed("claim","staff","other",2,2));
});

test("only the active session can reuse its confirmed pin",async()=>{
 const a=fixture(),b=fixture();
 await a.address();await a.tap("back");
 const token=a.button("reuse");
 await b.cart();await b.tap("address");
 await b.send({token});
 assert.equal(b.s.address,undefined);
 assert.equal(b.s.error,"stale");
 await a.tap("reuse");assert.equal(a.s.state,"DELIVERY_VALIDATION");
 await a.send({text:"restart"});assert.equal(a.s.address,undefined);
});
test("concurrent choices derived from one prompt cannot both apply after serialization",async()=>{
 const f=fixture();await f.cart();
 const token=f.button("clear");
 await f.tap("address");
 await f.send({token});
 assert.equal(f.s.error,"stale");assert.equal(f.s.cart.length,1);
});
test("quantity buttons add an item, retain the cart and reject stale taps",async()=>{
 const f=fixture();await f.choose();
 const token=f.button("quantity","2");
 await f.send({token});assert.equal(f.s.cart[0].quantity,2);
 await f.send({token});assert.equal(f.s.cart[0].quantity,2);
 await f.send({text:"cart"});assert.equal(f.s.cart[0].quantity,2);
 await f.tap("line");await f.tap("edit");await f.tap("quantity","1");
 assert.equal(f.s.cart[0].quantity,1);
});
test("customer returns from support with cart intact and no old quote or private question",async()=>{
 const f=fixture();await f.cart();await f.send({text:"help"});
 f.s.question="private";
 const token=f.button("returnBot");
 assert.equal(await f.send({text:"Hi"}),undefined);
 assert.equal(await f.send({token:"unknown"}),undefined);
 const reply=await f.send({token});
 assert.equal(f.s.state,"CART_REVIEW");assert.equal(f.s.cart[0].quantity,2);
 assert.equal(f.s.question,undefined);assert.equal(f.s.quote,undefined);
 assert.match(reply!.body,/Thali/);
 await f.send({text:"help"});await f.send({token});
 assert.equal(f.s.state,"HUMAN_HANDOVER");
 await f.send({text:"BOT"});assert.equal(f.s.state,"CART_REVIEW");
});
test("return command works for legacy handovers without reviving expired carts",async()=>{
 const f=fixture();await f.cart();await f.send({text:"help"});f.s.buttons={};
 f.ctx.now+=31*60000;await f.send({text:"return to bot"});
 assert.equal(f.s.state,"MAIN_MENU");assert.equal(f.s.cart.length,0);
});
