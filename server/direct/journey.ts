import {z} from "zod";
import {validCoordinates} from "../../shared/addressLocation";
import type {Bill} from "../../shared/billing";
import {digest} from "./protocol";
import {sku} from "./nativeCatalog";
import {languages,locales,translator,type Locale,type Word} from "./words";

export const configSchema=z.object({
  orderingMode:z.enum(["web","chat"]).optional(),
  name:z.string().trim().min(1).max(60), welcome:z.string().trim().max(200),
  languages:z.array(z.enum(["en","hi","hinglish"])).min(1).max(3).refine(a=>new Set(a).size===a.length),
  ordering:z.boolean(),support:z.boolean(),minutes:z.number().int().min(5).max(1440)
}).strict();
export type Config=z.infer<typeof configSchema>;
export type Input={text?:string;token?:string;point?:[number,number];media?:string;form?:string;
 order?:{catalog_id:string;product_items:{product_retailer_id:string;quantity:number;item_price:number;currency:string}[]}};
export type Choice={id:string;title:string;description?:string};
type Native={catalog:string;ids:string[];flow?:string;draft?:boolean};
export type Reply={notification?:{stage:string;locale:string};body:string;choices:Choice[];label:string;image?:string;
  menuUrl?:string;
 native?:Native;flow?:{catalog:string;id:string;token:string;draft?:boolean}};
export type Item={chef:string;category:string;categoryId?:string;veg?:boolean;id:string;variantId?:string;name:string;description:string;image?:string;
  stock:number;price:number;offer?:number;limit?:number;size?:string};
type Line={id:string;variantId?:string;quantity:number;specialInstructions?:string};
type Address={fields:string[];point?:[number,number]};
export type Review={ref:string;version:string;expires:number;bill:Bill;original:number;savings:number;lines:string[]};
type Action={op:string;value?:string};
type State="LANGUAGE_SELECTION"|"MAIN_MENU"|"CATEGORY_SELECTION"|"PRODUCT_SELECTION"|"VARIANT_SELECTION"|
  "QUANTITY_SELECTION"|"ITEM_INSTRUCTIONS"|"CART_REVIEW"|"LINE"|"CART_NOTE"|"ADDRESS_SELECTION"|
  "ADDRESS_CAPTURE"|"LOCATION"|"DELIVERY_VALIDATION"|"CHECKOUT_QUOTE"|"READY_FOR_CHECKOUT"|"HUMAN_HANDOVER"|"CANCELLED";
export type Session={question?:string;questionRead?:boolean;state:State;lang:Locale;cart:Line[];rev:number;until:number;page:number;buttons:Record<string,Action>;
  webProof?:string;
  browserLogin?:{binding:string;button?:string;until:number;state:"ready"|"waiting"|"approved"|"denied"};
  picks?:Record<string,{id:string;variantId?:string;unit?:number;label?:string}>;codes?:string[];categoriesOnly?:boolean;
  shownCatalog?:string;formToken?:string;textMenu?:boolean;editingCart?:boolean;
  category?:string;product?:string;selected?:Line;address?:Address;note?:string;quote?:Review;error?:string;last:number};
export type Context={config:Config;chef:string;catalog:Item[];open:boolean;now:number;binding:string;
  qaWeb?:boolean;
  storeName?:string;
  webPath?:(session:Session)=>string;
  native?:Native;
  guided?:boolean;
  quote:(items:Line[],fields:string[],point:[number,number])=>Promise<Review>};
export const initial=(cfg:Config,now:number):Session=>({state:"LANGUAGE_SELECTION",lang:cfg.languages[0],cart:[],
  rev:0,until:now+cfg.minutes*60000,page:0,buttons:{},last:0});
const money=(paise:number)=>"₹"+(paise/100).toFixed(2);
type ItemKey=Pick<Item,"id"|"variantId">;
const same=(a:ItemKey,b:ItemKey)=>a.id===b.id && a.variantId===b.variantId;
export function supportAllowed(action:string,assigned:string|null,partner:string,actual:number,expected:number){
  return !!partner && actual===expected && (action==="claim"?assigned===null:
    ["close","read","reply","resume","release"].includes(action) && assigned===partner);
}
export function validCart(lines:Line[],ctx:Context){
  return lines.length<=10 && lines.every((line,index)=>{
    const item=ctx.catalog.find(i=>same(i,line) && i.chef===ctx.chef);
    return !!item && lines.findIndex(l=>same(l,line))===index && Number.isSafeInteger(line.quantity)
      && line.quantity>0 && line.quantity<=item.stock &&
      lines.filter(l=>l.id===line.id).reduce((n,l)=>n+l.quantity,0)<=(item.limit??Number.MAX_SAFE_INTEGER);
  });
}
export function parseAddress(text:string){
  const fields=text.split(text.includes("|")?"|":"\n").map(x=>x.trim());
  if(fields.length<6 || fields.length>7 || fields.slice(0,6).some(x=>!x || x.length>90) ||
     (fields[6]?.length??0)>90 || !/^[1-9]\d{5}$/.test(fields[5]))return;
  return {fields};
}
function formAddress(raw:string,token?:string){
  if(!token)return;
  try{
    const data=JSON.parse(raw);
    if(data.flow_token!==token)return;
    const parts=[data.flat,data.building,data.street,data.area,data.city,data.pin,data.landmark??""];
    if([...parts,data.floor??""].some(x=>typeof x!=="string"||/[|\r\n]/.test(x))||!data.flat.trim())return;
    if(data.floor)parts[0]+=", "+data.floor;
    return parseAddress(parts.join("|"));
  }catch{return;}
}
function billText(q:Review,t:ReturnType<typeof translator>){
  const b=q.bill;
  const totals=[t("subtotal")+" "+money(q.original),t("discount")+" −"+money(q.savings+b.discountPaise),
    t("delivery")+" "+money(b.deliveryFeePaise),t("fee")+" "+money(b.platformFeePaise),
    t("tax")+" "+money(b.gstAdditionalPaise??0),t("total")+" INR "+money(b.payablePaise),
    t("until")+" "+new Date(q.expires).toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"})+" IST"].join("\n");
  // Keep totals and expiry visible even when ten product names are long.
  return [totals,...q.lines].join("\n");
}
export function wantsBot(s:Session,input:Input){
  return s.state==="HUMAN_HANDOVER" && (input.token
    ? Object.hasOwn(s.buttons,input.token) && s.buttons[input.token].op==="returnBot"
    : /^(?:bot|return to bot|बॉट पर लौटें|bot par lautein)$/i.test(input.text?.trim()??""));
}
export async function advance(previous:Session|undefined,input:Input,at:number,ctx:Context){
  const {config:cfg,now}=ctx;
  const expired=!!previous && previous.until<=now;
  let s=previous && !expired && previous.state!=="CANCELLED"?structuredClone(previous):initial(cfg,now);
  const items=ctx.catalog.filter(i=>i.chef===ctx.chef && i.stock>0);
  const text=(input.text??"").trim(),cmd=text.toLowerCase();

  let notice:Word|undefined=expired?"expired":undefined;
  const move=(state:State)=>{s.state=state;s.page=0;delete s.editingCart;};
  const fail=(word:Word)=>{notice=word;s.error=word;};
  const resetQuote=()=>{delete s.quote;};

  const mutate=(next:Line[])=>{
    if(!ctx.open||!cfg.ordering){fail("closed");return false;}
    if(action?.op!=="remove" && !validCart(next,ctx)){fail("unavailable");move("CART_REVIEW");return false;}
    s.cart=next;s.rev++;resetQuote();move("CART_REVIEW");return true;
  };
  if(previous?.state==="HUMAN_HANDOVER"){
    if(!wantsBot(previous,input)||at<previous.last)return {session:previous,reply:undefined};
    delete s.question;delete s.questionRead;delete s.selected;delete s.product;delete s.error;
    resetQuote();s.last=at;
    if(!cfg.languages.includes(s.lang))s.lang=cfg.languages[0];
    s.until=now+cfg.minutes*60000;
    move(s.cart.length && cfg.ordering && ctx.open?"CART_REVIEW":"MAIN_MENU");
    return {session:s,reply:render(s,ctx,notice)};
  }
  const active=cfg.ordering && ctx.open;
  const guided=ctx.guided && !ctx.native;
  let requestQuote=false;
  const action=input.token?Object.hasOwn(s.buttons,input.token)?s.buttons[input.token]:undefined:undefined;
  if(previous && at<previous.last)return {session:previous,reply:undefined};
  s.last=at;s.error=undefined;
  if(!previous || expired || previous.state==="CANCELLED"){
    if((ctx.native||ctx.guided) && !input.order && !input.form){
      if(previous && cfg.languages.includes(previous.lang))s.lang=previous.lang;
      else if(cmd==="नमस्ते" && cfg.languages.includes("hi"))s.lang="hi";
      move("MAIN_MENU");
    }
  }
  else if(input.order){
    const order=input.order;
    resetQuote();move("CART_REVIEW");
    if(!active||!ctx.native||order.catalog_id!==ctx.native.catalog||s.shownCatalog!==ctx.native.catalog)fail("stale");
    else if(order.product_items.length>10)fail("cartLimit");
    else{
      const next:Line[]=[];
      let changed=false,missing=false;
      const seen=new Set<string>();
      for(const line of order.product_items){
        const id=line.product_retailer_id;
        if(seen.has(id)||line.currency!=="INR"||!Number.isSafeInteger(line.quantity)||line.quantity<1){fail("invalid");break;}
        seen.add(id);
        const item=items.find(i=>sku(order.catalog_id,i)===id);
        if(!item||!ctx.native.ids.includes(id)||line.quantity>item.stock){missing=true;continue;}
        if(Math.round(line.item_price*100)!==(item.offer??item.price))changed=true;
        next.push({id:item.id,variantId:item.variantId,quantity:line.quantity});
      }
      if(!notice){
        if(!next.length||!validCart(next,ctx))fail("unavailable");
        else if(mutate(next)){
          delete s.note;delete s.selected;
          if(missing)fail("omitted");
          else if(changed)fail("changed");
        }
      }
    }
  }
  else if(input.token && !action)fail("stale");
  else if(["restart","पुनः"].includes(cmd)){s=initial(cfg,now);s.last=at;}
  else if(["cancel","रद्द"].includes(cmd)){s=initial(cfg,now);move("CANCELLED");}
  else if(["menu","मेनू","hi","hello","namaste","नमस्ते"].includes(cmd)||action?.op==="menu"){move("MAIN_MENU");resetQuote();}
  else if(action?.op==="languageMenu"||["language","भाषा","bhasha"].includes(cmd)){move("LANGUAGE_SELECTION");resetQuote();}
  else if(["cart","कार्ट"].includes(cmd)||action?.op==="cart"){move("CART_REVIEW");resetQuote();}
  else if((["help","मदद"].includes(cmd)||action?.op==="talk")&&cfg.support){move("HUMAN_HANDOVER");resetQuote();}
  else if(["back","वापस"].includes(cmd)||action?.op==="back"){
    resetQuote();
    if(s.page>0)s.page--;
    else move(({PRODUCT_SELECTION:"CATEGORY_SELECTION",VARIANT_SELECTION:"PRODUCT_SELECTION",QUANTITY_SELECTION:"PRODUCT_SELECTION",
      ITEM_INSTRUCTIONS:"CART_REVIEW",CART_NOTE:"CART_REVIEW",LINE:"CART_REVIEW",ADDRESS_SELECTION:"CART_REVIEW",
      ADDRESS_CAPTURE:"ADDRESS_SELECTION",LOCATION:"ADDRESS_CAPTURE",DELIVERY_VALIDATION:"ADDRESS_SELECTION",
      CHECKOUT_QUOTE:"ADDRESS_SELECTION",READY_FOR_CHECKOUT:"CART_REVIEW",MAIN_MENU:"LANGUAGE_SELECTION"} as Partial<Record<State,State>>)[s.state]??"MAIN_MENU");
  }
  else if(action?.op==="language"){s.lang=action.value as Locale;move("MAIN_MENU");}
  else if(ctx.qaWeb && (action?.op==="webMenu" || action?.op==="webTrack") && s.state==="MAIN_MENU"){
    const track=action.op==="webTrack";
    if(track || (active && items.length && /^[A-Za-z0-9_-]{1,128}$/.test(ctx.chef))){
      const path=track?"/my-orders":ctx.webPath?.(s)??"/order/"+ctx.chef+"?source=whatsapp";
      const title=translator(s.lang)(track?"webTrack":"webMenu");
      s.until=now+cfg.minutes*60000;
      if(!track && ctx.webPath){
        return {session:s,reply:{body:cfg.name,choices:[],label:title,
          menuUrl:"https://rotihai-qa-frontend.onrender.com"+path}};
      }
      return {session:s,reply:{body:cfg.name+" · "+title+"\nhttps://rotihai-qa-frontend.onrender.com"+path,choices:[],label:title}};
    }
    fail(active?"unavailable":"closed");
  }
  else if(action?.op==="help")notice="guide";
  else if(action?.op==="next")s.page++;
  else if(!active){fail("closed");resetQuote();move("MAIN_MENU");}
  else if(ctx.native && ["full menu","पूरा मेनू","pura menu"].includes(cmd)){
    s.textMenu=true;s.categoriesOnly=false;delete s.shownCatalog;resetQuote();move("CATEGORY_SELECTION");
  }
  else if(action?.op==="browse" || action?.op==="categories"){
    if(action.op==="browse")delete s.textMenu;
    s.categoriesOnly=action.op==="categories";move("CATEGORY_SELECTION");
  }
  else if(action?.op==="detail"){
    const ref=s.picks?.[action.value!];
    const item=ref && items.find(i=>same(i,ref));
    if(!item)fail("unavailable");
    else{
      s.category=item.category;s.product=item.id;
      s.selected={id:item.id,variantId:item.variantId,quantity:1};
      move("QUANTITY_SELECTION");
    }
  }
  else if(text && s.picks && (s.state==="CATEGORY_SELECTION" || s.state==="CART_REVIEW" || (guided&&s.state==="MAIN_MENU"))){
    const next=[...s.cart],seen=new Set<string>();
    const parts=text.replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406)).split(/[,\n]/);
    for(const part of parts){
      const normalized=(v:string)=>v.trim().toLowerCase().replace(/[()]/g," ").replace(/\s+/g," ").trim();
      const value=part.trim();
      const suffix=guided && /^(.+?)\s+[x×]\s*(0|[1-9]\d{0,5})$/i.exec(value);
      const named=suffix?["",suffix[2],suffix[1]]:/^(0|[1-9]\d{0,5})\s+(.+)$/.exec(value);
      const matches:string[]=named?Object.keys(s.picks).filter(k=>{
        const label=s.picks![k].label;
        return label && (guided?normalized(label)===normalized(named[2]):label.toLowerCase()===named[2].toLowerCase());
      }):[];
      const match:string[]|null=named&&matches.length===1?["",matches[0],named[1]]:/^\s*([1-9]\d*)\s*[xX×*]\s*(0|[1-9]\d{0,5})\s*$/.exec(part);
      if(!match || seen.has(match[1])){fail("invalid");break;}
      const code=match[1],qty=Number(match[2]),ref=s.picks[code];
      if(!ref){fail("invalid");break;}
      seen.add(code);
      const idx=next.findIndex(l=>same(l,ref));
      if(!qty){
        if(idx<0){fail("invalid");break;}
        next.splice(idx,1);continue;
      }
      const item=items.find(i=>same(i,ref));
      if(!item || qty>item.stock){fail("unavailable");break;}
      if((item.offer??item.price)!==ref.unit){fail("refreshMenu");break;}
      if(idx>=0)next[idx]={...next[idx],quantity:qty};
      else next.push({id:item.id,variantId:item.variantId,quantity:qty});
    }
    if(!notice){
      if(!validCart(next,ctx))fail("unavailable");
      else if(mutate(next) && !next.length){delete s.note;delete s.address;}
    }
  }
  else if(action?.op==="category"){s.category=action.value;move("PRODUCT_SELECTION");}
  else if(action?.op==="product" || action?.op==="size"){
    const item=items.find(i=>i.category===s.category && (action.op==="product"?i.id===action.value:
      i.id===s.product && i.variantId===action.value));
    if(!item){fail("unavailable");move("CATEGORY_SELECTION");}
    else{
      s.product=item.id;
      if(action.op==="product" && item.variantId)move("VARIANT_SELECTION");
      else{s.selected={id:item.id,variantId:item.variantId,quantity:1};move("QUANTITY_SELECTION");}
    }
  }
  else if(action?.op==="editLines"){move("CART_REVIEW");s.editingCart=true;}
  else if(action?.op==="line"){
    const line=s.cart[Number(action.value)];
    if(line){s.selected={...line};move("LINE");}else fail("stale");
  }
  else if(action?.op==="edit")move("QUANTITY_SELECTION");
  else if(action?.op==="remove" && s.selected)mutate(s.cart.filter(l=>!same(l,s.selected!)));
  else if(action?.op==="clear"){if(mutate([])){delete s.note;delete s.address;}}
  else if(action?.op==="note")move("ITEM_INSTRUCTIONS");
  else if(action?.op==="notes")move("CART_NOTE");
  else if((s.state==="QUANTITY_SELECTION" || (guided&&s.state==="LINE")) && s.selected){
    const amount=action?.op==="quantity"?action.value??"":text.replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406));
    if(guided&&amount==="0"&&s.cart.some(l=>same(l,s.selected!)))mutate(s.cart.filter(l=>!same(l,s.selected!)));
    else if(!/^[1-9]\d{0,5}$/.test(amount))fail("invalid");
    else {
      const existing=s.cart.find(l=>same(l,s.selected!));
      const line={...s.selected,...existing,quantity:Number(amount)};
      if(mutate([...s.cart.filter(l=>!same(l,line)),line]))s.selected=line;
    }
  }
  else if(s.state==="ITEM_INSTRUCTIONS" || s.state==="CART_NOTE"){
    const value=action?.op==="skip"?"":text;
    if((!value && action?.op!=="skip")||value.length>160)fail("invalid");
    else if(s.state==="CART_NOTE"){if(mutate(s.cart))s.note=value;}
    else if(s.selected)mutate(s.cart.map(l=>same(l,s.selected!)?{...l,specialInstructions:value}:l));
  }
  else if(action?.op==="address" && s.cart.length){
    if(validCart(s.cart,ctx)){
      resetQuote();move((ctx.guided||ctx.native?.flow)&&!s.address?.point?"ADDRESS_CAPTURE":"ADDRESS_SELECTION");
    }else fail("unavailable");
  }
  else if(action?.op==="add"){delete s.address;resetQuote();move("ADDRESS_CAPTURE");}
  else if(action?.op==="reuse" && s.address?.point){
    move("DELIVERY_VALIDATION");requestQuote=!!guided;
  }
  else if(s.state==="ADDRESS_CAPTURE"){
    const raw=guided&&!/[|\n]/.test(text)?text.split(",").join("\n"):text;
    const address=input.form?formAddress(input.form,s.formToken):parseAddress(guided?raw.replace(/[०-९]/g,c=>String(c.charCodeAt(0)-2406)):raw);
    if(address){s.address=address;move("LOCATION");}else fail("invalid");
  }
  else if(s.state==="LOCATION" && s.address){
    if(input.point && validCoordinates(...input.point) && input.point.every(n=>n!==0)){
      s.address.point=input.point;move("DELIVERY_VALIDATION");requestQuote=!!guided;
    }else fail("invalid");
  }
  else if((action?.op==="confirm"||action?.op==="accept") && s.address?.point && s.cart.length)requestQuote=true;
  else fail("invalid");
  if(requestQuote && active && s.address?.point && s.cart.length){
    const old=s.quote;resetQuote();
    if(!validCart(s.cart,ctx)){fail("unavailable");move("CART_REVIEW");}
    else try{
      const fresh=await ctx.quote(s.cart,s.address.fields,s.address.point);
      if(action?.op==="accept" && old && old.expires>now && old.version===fresh.version){
        s.quote=fresh;move("READY_FOR_CHECKOUT");
      }else{
        s.quote=fresh;move("CHECKOUT_QUOTE");
        if(old)notice="changed";
      }
    }catch(err){
      const code=(err as {code?:string}).code??"";
      if(/ADDRESS|ZONE|AREA|COVERAGE|DISTANCE|PINCODE|SERVICE/.test(code)){fail("outside");move("ADDRESS_SELECTION");}
      else {fail("failed");move("CART_REVIEW");}
    }
  }
  if(!active && !["MAIN_MENU","LANGUAGE_SELECTION","CANCELLED","HUMAN_HANDOVER"].includes(s.state)){
    resetQuote();move("MAIN_MENU");fail("closed");
  }
  if(s.quote && (s.quote.expires<=now || !validCart(s.cart,ctx))){resetQuote();move("CART_REVIEW");fail("expired");}
  s.until=now+cfg.minutes*60000;
  return {session:s,reply:render(s,ctx,notice)};
}

function render(s:Session,ctx:Context,notice?:Word):Reply{
  const t=translator(s.lang),cfg=ctx.config;
  const menu=ctx.catalog.filter(i=>i.chef===ctx.chef && i.stock>0);
  const guided=ctx.guided && !ctx.native;
  const choices:Choice[]=[];
  let body="",image:string|undefined;
  s.buttons={};
  delete s.formToken;
  delete s.picks;
  function numberFor(line:Line|Item,item?:Item){
    const codes=s.codes??=[];
    const key=JSON.stringify([line.id,line.variantId]);
    let index=codes.indexOf(key);
    if(index<0)index=codes.push(key)-1;
    const code=String(index+1);
    (s.picks??={})[code]={id:line.id,variantId:line.variantId,unit:item?.offer??item?.price,
      label:item?[item.name.trim(),item.size?.trim()].filter(Boolean).join(" "):undefined};
    return code;
  }
  function hint(){
    const examples=Object.values(s.picks??{}).map(x=>x.label).filter(x=>x&&x.length<=52&&!/[,\n]/.test(x)).slice(0,2);
    const intro=guided && s.state!=="CART_REVIEW";
    if(examples.length)body+="\n\n"+t(intro?"fastOrder":"quick")+": "+examples.map(x=>"1 "+x).join(", ")+(intro?"":"\n"+t("adjust"));
  }
  function add(op:string,title:string,value?:string,description?:string){
    const id=digest(ctx.binding,JSON.stringify([choices.length,op,value]));
    s.buttons[id]={op,value};
    choices.push({id,title:title.slice(0,20),description:description?.slice(0,70)});
  }
  const option=(op:Word)=>add(op,t(op));
  function pages<T>(rows:T[],row:(v:T,index:number)=>void,count=7){
    s.page=Math.min(s.page,Math.max(0,Math.ceil(rows.length/count)-1));
    const offset=s.page*count;
    if(!rows.length)body+="\n"+t("unavailable");
    rows.slice(offset,offset+count).forEach((r,i)=>row(r,i+offset));
    if(offset+count<rows.length)option("next");
    option("back");
  }
  function price(item:Item){
    return money(item.price)+(item.offer!=null?" · "+t("offer")+" "+money(item.offer):"");
  }
  switch(s.state){
    case "LANGUAGE_SELECTION":
      body=[cfg.name,cfg.welcome,t("language")].join("\n");
      for(const l of cfg.languages)add("language",languages[locales.indexOf(l)],l);
      break;
    case "MAIN_MENU":
      if(ctx.qaWeb){
        body=cfg.welcome+"\n*"+cfg.name+"*";
        if(ctx.open && cfg.ordering && menu.length)add("webMenu",t("orderFood"));
        else body+="\n"+t(ctx.open&&cfg.ordering?"unavailable":"closed");
        option("webTrack");
        if(cfg.support)add("talk",t("webSupport"));
        if(s.cart.length)option("cart");
        if(cfg.languages.length>1)body+="\n"+t("webLanguage");
        break;
      }
      if((ctx.guided||ctx.native) && ctx.open && cfg.ordering){
        body=cfg.welcome+"\n*"+cfg.name+"*";
        if(guided && menu.length && menu.length<=6 && !s.cart.length){
          const intro=body;
          for(const i of menu){
            const code=numberFor(i,i);
            body+="\n"+s.picks![code].label+" · "+money(i.offer??i.price);
          }
          hint();
          if(body.length>950){body=intro;delete s.picks;}
        }
        add("browse",t("orderFood"));
        if(s.cart.length)option("cart");
        if(cfg.support)add("talk",t("kitchen"));
        if(cfg.languages.length>1&&!s.cart.length)add("languageMenu",t("langSwitch"));
        break;
      }
      body=cfg.name+" · "+t("menu");
      if(ctx.open && cfg.ordering)option("browse");else body+="\n"+t("closed");
      option("cart");if(cfg.support)option("talk");option("help");break;
    case "CATEGORY_SELECTION":{
      if(ctx.native && !notice && !s.textMenu){
        s.shownCatalog=ctx.native.catalog;
        const hintText=ctx.native.ids.length<menu.length?"\n"+t("fullMenu"):"";
        return {body:cfg.name+"\n"+t("shop")+hintText,label:t("orderFood"),choices:[],native:ctx.native};
      }
      const categories=[...new Set(menu.map(i=>i.category))];
      body="*"+cfg.name+"*";
      if(s.categoriesOnly){
        body+="\n"+t("category");pages(categories,c=>add("category",c,c));
      }else{
        pages(menu,i=>{
          const code=numberFor(i,i);
          const label=[i.name.trim(),i.size?.trim()].filter(Boolean).join(" ");
          const qty=s.cart.find(l=>same(l,i))?.quantity;
          body+="\n"+label.slice(0,78)+" · "+money(i.offer??i.price)+(qty?" 🛒 ×"+qty:"");
          add("detail",label,code,[i.size,label.length>20?label:undefined,price(i)].filter(Boolean).join(" · "));
        },6);
        hint();
        if(menu.length)body+="\n"+t("itemGuide");
        if(categories.length===1)add("category",categories[0],categories[0]);
        else if(categories.length)option("categories");
      }
      option("cart");break;
    }
    case "PRODUCT_SELECTION":
      body="*"+cfg.name+"* · "+s.category+"\n"+t("product");
      pages([...new Map(menu.filter(i=>i.category===s.category).map(i=>[i.id,i])).values()],
        (i,n)=>add("product",(n+1)+". "+i.name,i.id,(i.variantId?t("size"):price(i))+" · "+i.description));option("cart");break;
    case "VARIANT_SELECTION":
      body=t("size");pages(menu.filter(i=>i.id===s.product && !!i.variantId),
        (i,n)=>add("size",(n+1)+". "+i.size!,i.variantId,price(i)+" · "+t("stock")));option("cart");break;
    case "QUANTITY_SELECTION":{
      const item=menu.find(i=>s.selected && same(i,s.selected));
      if(item){
        body=[item.name,item.size,item.description.slice(0,260),price(item),t("stock"),t("qty")].filter(Boolean).join("\n");
        image=item.image;
        const current=s.cart.find(l=>same(l,item));
        const label=current?["Set quantity","मात्रा रखें","Quantity rakho"]:["Add","जोड़ें","Add karo"];
        const pack=/\bpack\s+of\s+\d+/i.test(item.name+" "+(item.size??""));
        for(const n of ctx.guided&&!pack&&validCart([...s.cart.filter(l=>!same(l,item)),{...s.selected!,quantity:10}],ctx)?[5,10]:[1,2]){
          if(validCart([...s.cart.filter(l=>!same(l,item)),{...s.selected!,quantity:n}],ctx))
            add("quantity",label[locales.indexOf(s.lang)]+" "+n,String(n));
        }
        if(current)body+="\n"+t("cart")+": "+current.quantity+" × "+item.name;
      }else body=t("unavailable");
      option("back");break;
    }
    case "CART_REVIEW":
      body=s.cart.length?t("cart"):t("empty");
      if(s.cart.length){
        const compact=guided&&!s.editingCart&&s.cart.length<=4;
        const showLine=(l:Line,i:number)=>{
          const p=menu.find(m=>same(m,l));
          const label=p?[p.name.trim(),p.size].filter(Boolean).join(" "):t("unavailable");
          const pack=/\bpack\s+of\s+(\d{1,4})\b/i.exec(label);
          const units=pack?" ("+Number(pack[1])*l.quantity+" "+t("packCount")+")":"";
          numberFor(l,p);
          body+="\n"+l.quantity+" × "+label.slice(0,78)+units+(p?" · "+money((p.offer??p.price)*l.quantity):"");
          if(!compact)add("line",label,String(i),l.specialInstructions||t("edit"));
        };
        if(compact){
          s.cart.forEach(showLine);
          body+="\n"+t("adjust");
          option("address");add("editLines",t("editCart"));
        }else{
          pages(s.cart,showLine,4);
          if(!ctx.native)hint();option("notes");option("clear");option("address");
        }
      }
      add("browse",s.cart.length?t("continueShopping"):t("orderFood"));break;
    case "LINE":{
      const line=s.selected,item=line&&menu.find(i=>same(i,line));
      body=t("cart")+" · "+line?.quantity;
      if(guided&&item)body+=" × "+[item.name,item.size].filter(Boolean).join(" ")+"\n"+t("adjust");
      else option("edit");
      option("note");option("remove");option("back");break;
    }
    case "CART_NOTE":case "ITEM_INSTRUCTIONS":body=t("write");option("skip");option("back");break;
    case "ADDRESS_SELECTION":body=t("address");if(s.address?.point){
      if(guided)body+="\n"+s.address.fields.filter(Boolean).join(", ");
      option("reuse");
    }option("add");option("back");break;
    case "ADDRESS_CAPTURE":
      if(ctx.native?.flow){
        s.formToken=digest(ctx.binding,"address:"+s.rev);
        return {body:(notice?t(notice)+"\n":"")+cfg.name+" · "+t("address"),label:t("address"),choices:[],
          flow:{id:ctx.native.flow,catalog:ctx.native.catalog,token:s.formToken,draft:ctx.native.draft}};
      }
      body=guided?t("shortAddress"):t("capture");option("back");break;
    case "LOCATION":body=t("pin");option("back");break;
    case "DELIVERY_VALIDATION":
      body=t("check")+"\n"+s.address!.fields.join(", ")+"\n"+s.address!.point!.join(", ");option("confirm");option("add");option("back");break;
    case "CHECKOUT_QUOTE":case "READY_FOR_CHECKOUT":
      body=cfg.name+" · "+t(s.state==="CHECKOUT_QUOTE"?"review":"ready");
      if(s.address)body+="\n"+t("address")+" · "+s.address.fields.filter(Boolean).join(", ").slice(0,120);
      body+="\n"+billText(s.quote!,t);
      if(s.state==="CHECKOUT_QUOTE")option("accept");
      add(guided?"editLines":"cart",t("editCart"));add(guided?"add":"address",t("changeAddress"));break;
    case "HUMAN_HANDOVER":body=t("support");option("returnBot");break;
    case "CANCELLED":body=t("cancelled");break;
  }
  const label=s.state==="CART_REVIEW"?t("cartActions"):s.state==="CATEGORY_SELECTION"?t("browse"):
    s.state==="MAIN_MENU"?t("menu"):s.state==="VARIANT_SELECTION"?t("size"):
    s.state==="LINE"?t("editCart"):s.state==="PRODUCT_SELECTION"?t("product"):t("choose");
  return {body:((notice?t(notice)+"\n":"")+body).slice(0,1024),choices,label,image};
}
