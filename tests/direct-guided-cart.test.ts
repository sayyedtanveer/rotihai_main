import assert from "node:assert/strict";
import {test} from "node:test";
import {advance,type Context,type Input,type Session} from "../server/direct/journey";
import {messagePayload} from "../server/direct/provider";
import {buildBill} from "../shared/billing";

function chat(key:string){
 const base={chef:"K",stock:40,category:"Food",description:"Test",price:1200};
 let session:Session|undefined,calls=0,rev=0;
 const ctx:Context={binding:key,now:Date.now(),open:true,guided:true,chef:"K",
  config:{name:"Kitchen",welcome:"Welcome",languages:["en","hi","hinglish"],support:true,ordering:true,minutes:30},
  catalog:[{...base,id:"1",name:"Gehu Roti (Plain) "},{...base,id:"2",name:"Gehu Roti (with Oil)",price:1300},
    ...["Half","Full"].map(size=>({...base,id:"3",name:"Paneer",size,variantId:size})),
    {...base,id:"4",name:"Hidden",chef:"other"}],
  async quote(lines,fields){
    calls++;assert.equal(fields[5],"400070");
    const sum=lines.reduce((n,l)=>n+l.quantity*ctx.catalog.find(i=>i.id===l.id)!.price,0);
    return {ref:"test",version:String(rev),bill:buildBill(sum,0,0,0,0),expires:ctx.now+60000,original:sum,savings:0,lines:["Test"]};
  }};
 async function send(input:Input){
   ctx.binding=key+String(++ctx.now);
   const out=await advance(session,input,ctx.now,ctx);session=out.session;
   messagePayload(out.reply!);return out.reply!;
 }
 const tap=(op:string)=>{const token=Object.keys(session!.buttons).find(k=>session!.buttons[k].op===op);assert.ok(token,op);return send({token})};
 return {ctx,send,tap,get s(){return session!},get calls(){return calls},reprice(){rev++}};
}
test("one message adds variants, maintains independent carts and supports direct edits and removal",async()=>{
 const a=chat("a"),b=chat("b");
 const hello=await a.send({text:"Hi"});await b.send({text:"Hi"});
 assert.doesNotMatch(hello.body,/Hidden/);
 await b.send({token:hello.choices[0].id});assert.equal(b.s.error,"stale");
 const r=await a.send({text:"१० Gehu Roti Plain, Gehu Roti with Oil x 20\n1 Paneer Half, 2 Paneer Full"});
 assert.equal(messagePayload(r).interactive?.type,"button");
 assert.deepEqual(a.s.cart.map(l=>l.quantity),[10,20,1,2]);assert.equal(b.s.cart.length,0);
 await a.send({text:"0 Paneer Half, 2 Unknown"});assert.equal(a.s.cart.length,4);
 await a.send({text:"0 Paneer Half, 5 Paneer Full"});assert.deepEqual(a.s.cart.map(l=>l.quantity),[10,20,5]);
 await a.tap("editLines");await a.tap("line");await a.send({text:"0"});
 await a.tap("browse");await a.send({text:"1 Paneer Half"});assert.deepEqual(a.s.cart.map(l=>l.quantity),[20,5,1]);
});
test("same-session address, live quote revalidation and explicit acceptance",async()=>{
 const a=chat("a");await a.send({text:"Hi"});await a.send({text:"10 Gehu Roti (Plain), 2 Gehu Roti (with Oil)"});
 await a.tap("address");await a.send({text:"12, Court, Road, Area, Mumbai, ४०००७०"});
 const bill=await a.send({point:[19.072,72.884]});assert.match(bill.body,/146.00/);
 assert.equal(a.calls,1);assert.equal(a.s.state,"CHECKOUT_QUOTE");
 await a.tap("editLines");await a.send({text:"20 Gehu Roti Plain"});
 assert.match((await a.tap("address")).body,/Court/);
 await a.tap("reuse");assert.equal(a.calls,2);
 a.reprice();await a.tap("accept");assert.equal(a.s.state,"CHECKOUT_QUOTE");
 await a.tap("accept");assert.equal(a.s.state,"READY_FOR_CHECKOUT");
 a.ctx.now+=1900000;await a.send({text:"Hi"});assert.equal(a.s.address,undefined);
});
test("no ambiguous, repriced, unavailable or foreign batch commits",async()=>{
 const a=chat("a");await a.send({text:"Namaste"});
 for(const text of ["1 Paneer","2 Hidden","41 Paneer Full","1 Paneer Half, 2 Paneer Half"]){
   await a.send({text});assert.equal(a.s.cart.length,0);
 }
 a.ctx.catalog[0].price++;await a.send({text:"1 Gehu Roti Plain"});
 assert.equal(a.s.error,"refreshMenu");assert.equal(a.s.cart.length,0);
});
