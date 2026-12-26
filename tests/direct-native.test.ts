import {test} from "node:test";
import assert from "node:assert/strict";
import {productsFor,reconcile,sku,graph,inspectCatalog} from "../server/direct/nativeCatalog";
import {advance,type Context,type Input,type Session} from "../server/direct/journey";
import {verifyPilotBatch,digest} from "../server/direct/protocol";
import {messagePayload} from "../server/direct/provider";
import {buildBill} from "../shared/billing";
import {coversPhotoMenu} from "../server/direct/catalogWorker";

const b={catalog:"12345",business:"22222",waba:"33333",phone:"44444",chef_id:"A",connection_id:"a",eligible_categories:["meal"]};
const items=["Plain roti","Paratha","Paneer","Paneer"].map((name,i)=>({
 id:i<2?String(i):"paneer",name,price:[1200,3000,7500,12000][i],chef:"A",category:"Food",categoryId:"meal",
 variantId:i>=2?String(i):undefined,size:i===2?"Half":i===3?"Full":undefined,stock:30,description:"Fresh",image:"https://example.org/photo.jpg"}));
const rows=productsFor(b,items,"Kitchen","https://wa.me/123456789");
function fixture(){
 const remote:any[]=[],writes:string[]=[];
 let outage=false,visible=false;
 const call=async(path:string,input?:any)=>{
   if(input){
     if(outage)throw Error("retry");
     writes.push(path);
     if(path.endsWith("/products"))remote.push({...input,id:String(remote.length+100),review_status:"approved"});
     else Object.assign(remote.find(x=>x.id===path),input);
     return {success:true};
   }
   if(path.includes("owned_product_catalogs")||path.includes("product_catalogs"))return {data:[{id:b.catalog}]};
   if(path.includes("/phone_numbers"))return {data:[{id:b.phone}]};
   if(path.includes("commerce_settings"))return {data:[{is_catalog_visible:visible,is_cart_enabled:true}]};
   if(path.startsWith("12345/products?"))return {data:remote};
   throw Error("unexpected path");
 };
 return {call,remote,writes,setVisible(){visible=true},down(v:boolean){outage=v}};
}
test("sync handles variants, price, text, image, deletion, restore and retry without duplicates",async()=>{
 const f=fixture();
 assert.equal(new Set(rows.map(r=>r.retailer_id)).size,4);
 assert.equal(await reconcile(b,rows,f.call),"pending");
 assert.equal(await reconcile(b,rows,f.call),"synced");
 assert.equal(f.writes.length,4);
 const next=productsFor(b,[{...items[0],name:"Roti new",price:1300,image:"https://example.org/v2.jpg",description:"new"},...items.slice(2)],"Kitchen","https://wa.me/123456789");
 f.down(true);await assert.rejects(reconcile(b,next,f.call),/retry/);
 f.down(false);await reconcile(b,next,f.call);
 assert.equal(f.remote[1].availability,"out of stock");
 assert.equal(f.remote[0].price,1300);assert.equal(f.remote[0].name,"Roti new");
 assert.equal(f.remote[0].image_url,"https://example.org/v2.jpg");
 await reconcile(b,rows,f.call);assert.equal(f.remote.length,4);
 assert.equal(f.remote[1].availability,"in stock");assert.equal(f.remote[0].price,1200);
});
test("foreign catalog contents, incorrect owner, visible storefront, ineligible category and unsafe media fail closed",async()=>{
 const f=fixture();f.remote.push({id:"123",retailer_id:"other"});
 await assert.rejects(reconcile(b,rows,f.call),/scope/);
 await assert.rejects(reconcile({...b,catalog:"12346"},rows,f.call),/link/);
 f.setVisible();await assert.rejects(reconcile(b,rows,f.call),/visibility/);
 assert.equal(f.writes.length,0);
 assert.throws(()=>productsFor(b,[{...items[0],chef:"B"}],"A","link"),/scope/);
 assert.equal(productsFor(b,[{...items[0],image:"http://example.org"},{...items[1],categoryId:"other"}],"A","link").length,0);
});
test("Graph errors never echo credentials or provider output",async()=>{
 await assert.rejects(graph("fixture",async()=>new Response("private",{status:403}))("12345"),/^Error: permission$/);
});
const order={catalog_id:b.catalog,product_items:rows.map((r,i)=>({product_retailer_id:r.retailer_id,quantity:[10,2,1,1][i],item_price:r.price/100,currency:"INR"}))};
function chat(){
 let s:Session|undefined,n=0,version="v1";
 const ctx:Context={chef:"A",open:true,binding:"",now:Date.now(),catalog:items,config:{name:"Kitchen",welcome:"Hello",languages:["en","hi","hinglish"],support:true,ordering:true,minutes:30},
 native:{catalog:b.catalog,ids:rows.map(r=>r.retailer_id),flow:"123456"},
 quote:async lines=>{
   assert.equal(lines.length,4);
   return {ref:"ref",version,expires:Date.now()+60000,original:37500,savings:0,lines:["Food"],bill:buildBill(37500,3000,0,0,0)};
 }};
 async function send(i:Input){
  ctx.binding="chat-"+(++n);const out=await advance(s,i,ctx.now,ctx);s=out.session;
  if(out.reply)messagePayload(out.reply);
  return out.reply!;
 }
 const tap=(op:string)=>send({token:Object.keys(s!.buttons).find(k=>s!.buttons[k].op===op)});
 return {ctx,get s(){return s!},send,tap,change(){version="v2"}};
}
test("signed order and static Flow → location → re-quote on price change → confirm only",async()=>{
 const f=chat();await f.send({text:"Namaste"});const r=await f.tap("browse");
 assert.equal(messagePayload(r).interactive?.type,"product_list");
 const sender="919999999999",raw=Buffer.from(JSON.stringify({object:"whatsapp_business_account",entry:[{id:b.waba,changes:[{field:"messages",value:{
 metadata:{phone_number_id:b.phone},messages:[{type:"order",from:sender,id:"wamid.1",timestamp:String(Math.floor(Date.now()/1000)),order}]}}]}]}));
 const event=verifyPilotBatch(raw,"sha256="+digest("test",raw.toString()),"test",[{account:b.waba,phone:b.phone,hotel:"A",active:true,recipients:new Set([sender])}]).events[0];
 await f.send(event.event.input!);await f.send({order});
 assert.deepEqual(f.s.cart.map(x=>x.quantity),[10,2,1,1]);
 const form=await f.tap("address");assert.equal(messagePayload(form).interactive?.type,"flow");
 const address={flat:"10",floor:"2",building:"Court",street:"Street",area:"Area",city:"Mumbai",pin:"400070"};
 await f.send({form:JSON.stringify({...address,flow_token:"wrong"})});assert.equal(f.s.state,"ADDRESS_CAPTURE");
 await f.send({form:JSON.stringify({...address,flow_token:f.s.formToken})});
 assert.equal(f.s.address?.fields[5],"400070");await f.send({point:[19,72]});
 const quote=await f.tap("confirm");assert.match(quote.body,/405.00/);
 f.change();await f.tap("accept");assert.equal(f.s.state,"CHECKOUT_QUOTE");
 await f.tap("accept");assert.equal(f.s.state,"READY_FOR_CHECKOUT");
});
test("wrong catalog, stale cart, disabled menu, rejected price and missing items",async()=>{
 const f=chat();await f.send({text:"Hi"});await f.send({order});assert.equal(f.s.cart.length,0);
 await f.tap("browse");await f.send({order:{...order,catalog_id:"99999"}});assert.equal(f.s.cart.length,0);
 const changed=structuredClone(order);changed.product_items[0].item_price=0;
 const review=await f.send({order:changed});assert.match(review.body,/120.00/);assert.equal(f.s.error,"changed");
 f.ctx.catalog=items.slice(1);await f.send({order});assert.equal(f.s.cart.length,3);
 assert.equal(f.s.error,"omitted");f.ctx.native=undefined;
 await f.send({order});assert.equal(f.s.cart.length,3);
 assert.notEqual(sku(b.catalog,items[0]),sku(b.catalog,{...items[0],chef:"B"}));
});
test("catalog diagnostics compare read versions and expose only bounded provider codes",async()=>{
 const transport:typeof fetch=async(url,init)=>{
   assert.equal(init?.method,"GET");
   const path=String(url);
   if(path.includes("me/permissions"))return Response.json({data:[{permission:"public_profile",status:"granted"}]});
   if(path.includes("commerce_settings"))return Response.json({error:{message:"private",code:100,error_subcode:33}},{status:400});
   return Response.json({data:path.includes("/v27.0/")?[{id:b.catalog}]:[]});
 };
 const result=await inspectCatalog(b.waba,b.phone,graph("secret",transport),graph("secret",transport,"v27.0"));
 assert.equal(result.catalog,null);
 assert.match(result.check,/v27 visible/);
 assert.match(result.check,/HTTP 400\/100\/33/);
 assert.match(result.check,/public_profile granted/);
 assert.match(result.check,/whatsapp_business_messaging not listed as granted/);
 assert.doesNotMatch(result.check,/private|secret/);
});
test("empty Graph link reports scoped diagnostics, never assumes disconnection or echoes Graph errors",async()=>{
 const result=await inspectCatalog(b.waba,b.phone,async(path,data)=>{
  assert.equal(data,undefined);
  if(path.startsWith("me/permissions"))return {data:[{permission:"whatsapp_business_management",status:"granted"}]};
  if(path.includes("commerce_settings"))throw Error("private");
  if(path.includes("phone_numbers"))return {data:[{id:b.phone}]};
  return {data:[]};
 });
 assert.equal(result.catalog,null);
 assert.match(result.check,/catalog_management not listed as granted/);
 assert.match(result.check,/whatsapp_business_management granted/);
 assert.match(result.check,/Sender visible/);
 assert.doesNotMatch(result.check,/private|No catalog linked/);
});
test("only image-less products can be omitted from a scoped photo menu",()=>{
 const menu=[{...items[0],image:""},...items.slice(1)];
 const eligible=productsFor(b,menu,"Kitchen","https://wa.me/123456789");
 assert.equal(eligible.length,3);
 assert.equal(coversPhotoMenu(b,menu,eligible),true);
 assert.equal(coversPhotoMenu(b,items,eligible),false);
 assert.equal(coversPhotoMenu(b,menu.slice(0,1),[]),false);
 assert.equal(coversPhotoMenu(b,[{...menu[0],categoryId:"other"},...menu.slice(1)],eligible),false);
});
test("catalog preflight is read-only and rejects a shared WABA or visible storefront",async()=>{
 const f=fixture();
 assert.match((await inspectCatalog(b.waba,b.phone,f.call)).check,/Read access/);
 assert.match((await inspectCatalog(b.waba,"55555",f.call)).check,/different sender/);
 f.setVisible();
 assert.match((await inspectCatalog(b.waba,b.phone,f.call)).check,/visibility/);
 assert.equal(f.writes.length,0);
});
test("partial native menu offers the full text menu and ignores stale native submissions",async()=>{
 const f=chat();f.ctx.native!.ids=rows.slice(1).map(r=>r.retailer_id);
 await f.send({text:"Hi"});assert.match((await f.tap("browse")).body,/Full menu/);
 const all=await f.send({text:"Full menu"});
 assert.equal(all.native,undefined);assert.match(all.body,/Plain roti/);
 await f.send({text:"5 Plain roti"});assert.equal(f.s.cart[0].quantity,5);
 await f.send({order});assert.equal(f.s.cart.length,1);assert.equal(f.s.cart[0].quantity,5);
});
test("guided text quantities work without repeated add taps",async()=>{
 for(const n of [1,5,10,20]){
  const f=chat();f.ctx.native=undefined;f.ctx.guided=true;
  await f.send({text:"Hi"});await f.tap("browse");await f.tap("detail");
  await f.send({text:String(n)});assert.equal(f.s.cart[0]?.quantity,n);
 }
});
test("guided QA accepts named packs and goes directly to address",async()=>{
 const f=chat(); f.ctx.native=undefined; f.ctx.guided=true;
 f.ctx.catalog=[{...items[0],name:"Plain Gehu Roti (Pack of 10)",price:12000}];
 await f.send({text:"Hi"});await f.tap("browse");
 const cart=await f.send({text:"2 Plain Gehu Roti (Pack of 10)"});
 assert.match(cart.body,/240\.00/);assert.match(cart.body,/20/);
 await f.tap("address");assert.equal(f.s.state,"ADDRESS_CAPTURE");
 await f.send({text:"10\nDemo\nStreet\nArea\nCity\n400070"});
 assert.equal(f.s.address?.fields[5],"400070");
});
test("existing menu accepts whole names and quantities without codes",async()=>{
 const f=chat();f.ctx.native=undefined;await f.send({text:"Hi"});await f.tap("language");await f.tap("browse");
 await f.send({text:"10 Plain roti, 2 Paratha, 1 Paneer Half, 1 Paneer Full"});
 assert.deepEqual(f.s.cart.map(l=>l.quantity),[10,2,1,1]);
 await f.tap("address");await f.tap("add");await f.send({text:"10\nCourt\nStreet\nArea\nMumbai\n400070"});
 assert.equal(f.s.state,"LOCATION");
});
