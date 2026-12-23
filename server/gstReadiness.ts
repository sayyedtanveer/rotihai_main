import {sql} from "@shared/db";
import {parseApprovedGstRule,currentTaxCompany} from "./businessGstRegistry";
import {resolveScope,type Item} from "./gstResolution";
import type {profiles} from "./partnerFinance";
import {hybridForNewOrders} from "./businessSwitchState";

type Reader=Parameters<typeof profiles>[0];
type Profile=Awaited<ReturnType<typeof profiles>>[number];

export async function coverageReport(tx:Reader,day:string,partners:Profile[]){
 const result=new Map<string,{issues:string[];warnings:string[];policies:string[];delivery:boolean;platform:boolean;products:number;pins:number;legacy:boolean;servicePins:string[];categoryIds:string[];deliveryProvider?:string}>();
 if(!partners.length)return result;
 const ids=partners.map(p=>p.view.chefId);
 const company=await currentTaxCompany(tx);
 const rows=await tx.execute(sql`SELECT r.id,r.supply_key,r.version,r.valid_from::text,r.valid_until::text,r.facts,a.approval_reference
 FROM public.business_gst_rules r JOIN public.business_gst_approvals a ON a.rule_id=r.id
 WHERE r.facts ? 'automatic' OR r.facts->'checkout'->>'chefId'=ANY(ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)))`);
 const rules=rows.rows.map(parseApprovedGstRule);
 const menu=await tx.execute(sql`SELECT c.id as chef,c.service_pincodes,p.id,p.category_id,p.has_variants,v.id AS variant
 FROM public.chefs c LEFT JOIN public.products p ON p.chef_id=c.id AND p.is_available
 LEFT JOIN public.product_variants v ON p.has_variants AND v.product_id=p.id AND v.is_available AND v.is_active
 WHERE c.id=ANY(ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)))`);
 const areas=await tx.execute(sql`SELECT pincodes FROM public.delivery_areas WHERE is_active`);
 const activePins=new Set(areas.rows.flatMap(r=>(r.pincodes as string[]|null)??[]).map(pin=>pin.trim()).filter(pin=>/^\d{6}$/.test(pin)));
 const fees=await tx.execute(sql`SELECT pincode,price FROM public.delivery_settings WHERE is_active`);
 const [payment]=(await tx.execute(sql`SELECT platform_fee_enabled AND
 greatest(platform_fee_below_100,platform_fee_below_200,platform_fee_above_200)>0 AS enabled FROM public.payment_settings LIMIT 1`)).rows;
 const menus=new Map<string,typeof menu.rows>();
 for(const row of menu.rows){
  const key=String(row.chef),items=menus.get(key)??[];
  items.push(row);menus.set(key,items);
 }
 const common=rules.filter(r=>r.automatic);
 const individual=new Map<string,typeof rules>();
 for(const rule of rules){
  if(!rule.checkout)continue;
  const key=rule.checkout.chefId,list=individual.get(key)??[];
  list.push(rule);individual.set(key,list);
 }
 const hybrid=hybridForNewOrders(process.env.ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED==="true");
 for(const profile of partners){
  const {chefId,status}=profile.view;
  const policies=new Set<string>();let delivery=false;
  const issues=new Set<string>(),warnings=new Set<string>();
  const products=menus.get(chefId)??[];
  const assigned=products[0]?.service_pincodes as string[]|null;
  // Activation initializes a null list from the verified pickup PIN. An already active kitchen may serve multiple configured areas.
  const expected=assigned??(!profile.view.active&&profile.issuer&&profile.pickupPin?[profile.pickupPin]:[]);
  const pins=expected.length?expected.filter(pin=>activePins.has(pin)):[...activePins];
  const applicable=common.concat(individual.get(chefId)??[]);
  if(!profile.view.version)issues.add(status);
  if(!pins.length)issues.add("Confirm service PIN coverage");
  if(!products.some(p=>p.id))issues.add("No available menu items");
  if(hybrid&&profile.view.partnerType==="RESTAURANT")issues.add("Verify hybrid delivery supplier");
  for(const pin of pins){
   function check(charge:"food"|"delivery"|"platform",item?:Item){
    try{
     const rule=resolveScope(applicable,profile,company,day,pin,charge,item,hybrid&&profile.view.partnerType==="RESTAURANT"?undefined:"company");
     policies.add(rule.supplyKey+" · v"+rule.version);
     if(rule.until&&Date.parse(rule.until)-Date.parse(day)<=30*86400000)warnings.add(rule.supplyKey+" · "+charge+" expires "+rule.until);
    }catch(e){issues.add([charge,pin,item?.id,item?.variantId,e instanceof Error?e.message:"Review required"].filter(Boolean).join(" · "))}
   }
   if(!profile.view.version)continue;
   for(const p of products){
    if(!p.id)continue;
    if(p.has_variants&&!p.variant){issues.add("No available variants for "+p.id);continue}
    check("food",{id:String(p.id),categoryId:String(p.category_id),variantId:p.variant?String(p.variant):undefined});
   }
   if((fees.rows.some(r=>r.pincode===pin)?fees.rows.filter(r=>r.pincode===pin):fees.rows.filter(r=>!r.pincode)).some(r=>Number(r.price)>0)){delivery=true;check("delivery")}
   if(payment?.enabled)check("platform");
  }
  result.set(chefId,{policies:[...policies],delivery,platform:!!payment?.enabled,issues:[...issues],warnings:[...warnings],products:products.filter(p=>p.id).length,pins:pins.length,
    servicePins:[...new Set(pins)].sort(),
    categoryIds:[...new Set(products.filter(p=>p.id&&p.category_id).map(p=>String(p.category_id)))].sort(),
    deliveryProvider:hybrid&&profile.view.partnerType==="RESTAURANT"?undefined:"company",
    legacy:!applicable.some(r=>r.checkout)});
 }
 return result;
}
