import {createHash} from "node:crypto";
import type {Item} from "./journey";

export type Binding={connection_id:string;chef_id:string;business:string;catalog:string;waba:string;phone:string;eligible_categories:string[]};
const hash=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const sku=(catalog:string,i:Item)=>"rh_"+hash([catalog,i.chef]).slice(0,20)+"_"+hash([i.id,i.variantId]).slice(0,32);
export function productsFor(b:Binding,items:Item[],brand:string,link:string){
  const rows=[];
  for(const i of items){
    if(i.chef!==b.chef_id)throw Error("scope");
    if(!i.categoryId || !b.eligible_categories.includes(i.categoryId) || !i.image || !i.name.trim() ||
       !i.description.trim() || i.stock<1 || (i.variantId && !i.size?.trim()))continue;
    let photo:URL;
    try{photo=new URL(i.image);}catch{continue;}
    if(photo.protocol!=="https:" || photo.username || photo.password || photo.search || photo.hash)continue;
    const price=i.offer??i.price;
    if(!Number.isSafeInteger(price)||price<=0)continue;
    const name=[i.name.trim(),i.size?.trim()].filter(Boolean).join(" — ");
    if(name.length>150)continue;
    const data={name,price,currency:"INR",description:[i.veg==null?null:i.veg?"Vegetarian":"Non-vegetarian",i.description.trim()].filter(Boolean).join(" · ").slice(0,5000),
      image_url:i.image,brand,url:link,condition:"new",availability:"in stock"};
    rows.push({retailer_id:sku(b.catalog,i),...data,custom_label_0:hash(data)});
  }
  return rows;
}
export const fingerprint=(rows:ReturnType<typeof productsFor>)=>hash(rows.map(r=>[r.retailer_id,r.custom_label_0]).sort());
class GraphFailure extends Error {
  constructor(readonly status:number,readonly code?:number,readonly subcode?:number){
    super([401,403].includes(status)?"permission":"retry");
  }
}
function diagnostic(error:unknown){
  if(!(error instanceof GraphFailure))return "unknown";
  const codes=[error.code,error.subcode].filter(n=>typeof n==="number" && Number.isSafeInteger(n) && n>=0 && n<=99999999);
  return ["HTTP "+error.status,...codes].join("/");
}
export function graph(token:string,transport:typeof fetch=fetch,version:"v25.0"|"v27.0"="v25.0"){
  return async(path:string,data?:object)=>{
    if(!token)throw Error("permission");
    const r=await transport("https://graph.facebook.com/"+version+"/"+path,{
      method:data?"POST":"GET",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:data?JSON.stringify(data):undefined,redirect:"error",signal:AbortSignal.timeout(6000)});
    const out=await r.json().catch(()=>null);
    if(!r.ok || !out || out.error || out.success===false)
      throw new GraphFailure(r.status,out?.error?.code,out?.error?.error_subcode);
    return out;
  };
}
type Graph=ReturnType<typeof graph>;
// Read only. IDs come from the existing validated route, never from browser input.
export async function inspectCatalog(waba:string,phone:string,call:Graph,compare?:Graph){
  if(![waba,phone].every(v=>/^[1-9]\d{4,23}$/.test(v)))throw Error("scope");
  let catalog:string|undefined,edge="empty";
  try {catalog=await discoverCatalog(waba,call);}
  catch(e){if(!(e instanceof GraphFailure))throw e;edge=diagnostic(e);}
  if(!catalog){
    // An empty edge can also mean the calling token cannot see the link.
    // Probe only this route and this credential. Never return Graph responses.
    const [rights,numbers,cart,latest]=await Promise.allSettled([
      list(call,"me/permissions?fields=permission,status"),
      list(call,waba+"/phone_numbers?fields=id"),
      call(phone+"/whatsapp_commerce_settings"),
      compare?discoverCatalog(waba,compare):Promise.resolve(undefined),
    ]);
    const scope=(name:string)=>{
      if(rights.status!=="fulfilled"||!rights.value.length)return "unknown";
      return rights.value.some(p=>p?.permission===name&&p.status==="granted")?"granted":"not listed as granted";
    };
    const sender=numbers.status!=="fulfilled"?"unknown":numbers.value.some(p=>p?.id===phone)?"visible":"not listed";
    const settings=cart.status==="rejected"?diagnostic(cart.reason):cart.value?.data?.length===1?"readable":"empty or unsupported";
    const alternate=latest.status==="rejected"?diagnostic(latest.reason):latest.value?"visible":"empty";
    return {catalog:null,check:[
      "Keep sync off. Check token permissions and asset access before reconnecting.",
      "Catalog v25 "+edge,...(compare?["v27 "+alternate]:[]),
      "catalog_management "+scope("catalog_management"),
      "whatsapp_business_management "+scope("whatsapp_business_management"),
      "whatsapp_business_messaging "+scope("whatsapp_business_messaging"),
      "public_profile "+scope("public_profile"),
      "business_management "+scope("business_management"),
      "Sender "+sender,"Commerce settings "+settings
    ].join(" · ")};
  }
  const phones=await list(call,waba+"/phone_numbers?fields=id");
  if(phones.length!==1||phones[0].id!==phone)return {catalog,check:"Account has other numbers or a different sender. Keep sync off."};
  const settings=await call(phone+"/whatsapp_commerce_settings");
  if(settings.data?.length!==1||settings.data[0].is_catalog_visible!==false||settings.data[0].is_cart_enabled!==true)
    return {catalog,check:"Check storefront visibility and shopping cart settings before sync."};
  const sample=await call(catalog+"/products?fields=id&limit=1");
  if(!Array.isArray(sample.data))throw Error("permission");
  return {catalog,check:"Read access confirmed. Verify ownership, write permissions, eligible categories and device isolation separately."};
}
export async function discoverCatalog(waba:string,call:Graph){
  if(!/^[1-9]\d{4,23}$/.test(waba))throw Error("scope");
  const linked=await list(call,waba+"/product_catalogs?fields=id");
  if(!linked.length)return;
  if(linked.length!==1||!/^[1-9]\d{4,23}$/.test(linked[0].id))throw Error("scope");
  return String(linked[0].id);
}
async function list(call:Graph,path:string){
  const rows=[];
  for(let page=0;page<50;page++){
    const reply=await call(path);
    if(!Array.isArray(reply.data))throw Error("retry");
    rows.push(...reply.data);
    if(!reply.paging?.next)return rows;
    const cursor=reply.paging?.cursors?.after;
    if(!cursor)throw Error("retry");
    path=path.split("&after=")[0]+"&after="+encodeURIComponent(cursor);
  }
  throw Error("scope");
}
export async function checkOwnership(b:Binding,call:Graph){
  if(await discoverCatalog(b.waba,call)!==b.catalog)throw Error("link");
  const owned=await list(call,b.business+"/owned_product_catalogs?fields=id&limit=100");
  const phones=await list(call,b.waba+"/phone_numbers?fields=id");
  if(!owned.some(r=>r.id===b.catalog)||phones.length!==1||phones[0].id!==b.phone)throw Error("scope");
  const settings=await call(b.phone+"/whatsapp_commerce_settings");
  if(settings.data?.length!==1||settings.data[0].is_catalog_visible!==false||settings.data[0].is_cart_enabled!==true)
    throw Error("visibility");
}
export async function reconcile(b:Binding,desired:ReturnType<typeof productsFor>,call:Graph){
  await checkOwnership(b,call);
  const remote=await list(call,b.catalog+"/products?fields=id,retailer_id,availability,custom_label_0,review_status&limit=100");
  const prefix="rh_"+hash([b.catalog,b.chef_id]).slice(0,20)+"_";
  const bySku=new Map(remote.map(r=>[r.retailer_id,r]));
  if(bySku.size!==remote.length||remote.some(r=>!/^\d+$/.test(r.id)||!String(r.retailer_id).startsWith(prefix))||
    desired.some(r=>!r.retailer_id.startsWith(prefix)))throw Error("scope");
  let writes=0,pending=false;
  const active=new Set(desired.map(row=>row.retailer_id));
  for(const r of remote){
    if(!active.has(r.retailer_id)&&r.availability!=="out of stock"){
      await call(r.id,{availability:"out of stock"});
      if(++writes>=10)return "pending";
    }
  }
  for(const row of desired){
    const {retailer_id,...fields}=row;
    const old=bySku.get(retailer_id);
    if(!old)await call(b.catalog+"/products",row);
    else if(old.custom_label_0!==row.custom_label_0 || old.availability!==row.availability)await call(old.id,fields);
    else{
      if(String(old.review_status).toLowerCase()==="rejected")throw Error("rejected");
      if(String(old.review_status).toLowerCase()!=="approved")pending=true;
      continue;
    }
    if(++writes>=10)return "pending";
  }
  return writes?"pending":pending?"review":"synced";
}
