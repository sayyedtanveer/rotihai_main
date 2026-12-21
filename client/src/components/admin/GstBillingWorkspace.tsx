import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { CustomerBillCard, billChargeRows } from "@/components/CustomerBillCard";
import api from "@/lib/apiClient";
import type { Bill } from "@shared/billing";
import type { CheckoutTaxes } from "@shared/checkoutTaxContract";

const base="/api/admin/business-finance";
const field="w-full min-h-10 rounded-md border bg-background p-2";
const date=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"});
type Kitchen={id:string;name:string};
type Product={id:string;name:string;chefId?:string;hasVariants?:boolean;isAvailable?:boolean};
type Quote={bill:Bill;tax?:CheckoutTaxes;pricingVersion:string;taxPilotEnabled:boolean};
const message=(error:unknown)=>typeof error==="object"&&error!==null
  ? (error as {response?:{data?:{message?:string}}}).response?.data?.message ?? "This step could not be loaded." : "This step could not be loaded.";

export function GstBillPreview(){
  const [kitchen,setKitchen]=useState(()=>new URLSearchParams(window.location.search).get("partner")||"");
  const [basket,setBasket]=useState<Record<string,number>>({});
  const [location,setLocation]=useState({address:"",pincode:"",latitude:"",longitude:""});
  const [coupon,setCoupon]=useState("");
  const kitchens=useQuery({queryKey:["gst-preview-kitchens"],queryFn:async()=>(await api.get<Kitchen[]>("/api/chefs")).data});
  const menu=useQuery({queryKey:["gst-preview-menu"],queryFn:async()=>(await api.get<Product[]>("/api/products")).data,enabled:!!kitchen});
  const products=useMemo(()=>menu.data?.filter(product=>product.chefId===kitchen&&product.isAvailable!==false&&!product.hasVariants)??[],[menu.data,kitchen]);
  const preview=useMutation({mutationFn:async()=> (await api.post<Quote>(base+"/checkout-preview",{
    chefId:kitchen,items:Object.entries(basket).filter(([,quantity])=>quantity>0).map(([id,quantity])=>({id,quantity})),
    address:location.address,addressPincode:location.pincode,customerLatitude:Number(location.latitude),customerLongitude:Number(location.longitude),
    ...(coupon.trim()?{couponCode:coupon.trim()}:{}),
  })).data});
  function submit(event:FormEvent){event.preventDefault();if(!preview.isPending) preview.mutate();}
  return <section className="grid gap-5 lg:grid-cols-2">
    {!kitchen && window.location.origin==="https://rotihai-qa-frontend.onrender.com" &&
      <aside aria-label="Sample bill" className="min-w-0 space-y-3 rounded-xl border border-dashed bg-muted/30 p-4 lg:order-last">
        <h2 className="font-semibold">QA sample · 5% food GST</h2>
        <p className="text-sm">₹200 food + ₹10 GST = ₹210. Open GST &amp; Other Charges below for the breakdown.</p>
        <CustomerBillCard rows={[{label:"Item Total",paise:20000},{label:"Delivery Fee",paise:0}]} total={21000}
          tax={{version:1,supplyDay:"",gstPaise:1000,includedPaise:0,additionalPaise:1000,lines:[{
            id:"sample",description:"Sample meal",quantity:1,charge:"food",code:"",rateBps:500,inclusive:false,
            treatment:"taxable",ruleId:"sample",ruleVersion:1,placeOfSupply:"",liablePartyId:"",section95:false,
            sourceUrl:"",grossPaise:20000,discountPaise:0,taxablePaise:20000,cgstPaise:500,sgstPaise:500,
            utgstPaise:0,igstPaise:0,gstPaise:1000,totalPaise:21000,issuer:{name:"Sample",address:"",gstin:""},irnRequired:false
          }]}}/>
        <p className="text-sm text-muted-foreground">Example only. No kitchen or order is affected. Select a kitchen to replace this example with its own checkout preview.</p>
      </aside>}
    <form className="min-w-0 space-y-4 rounded-xl border bg-card p-5" onSubmit={submit}>
      <div><h2 className="text-lg font-semibold">Bill preview</h2>
        <p className="mt-1 text-sm text-muted-foreground">Use a serviceable address and its confirmed map coordinates. Preview uses the current checkout rules and creates no order or payment.</p></div>
      <label className="grid gap-1 text-sm font-medium">Kitchen
        <select required className={field} value={kitchen} onChange={event=>{setKitchen(event.target.value);setBasket({});preview.reset();}}>
          <option value="">Select a kitchen</option>{kitchens.data?.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
      {kitchens.isError&&<p role="alert" className="text-sm">{message(kitchens.error)}</p>}
      {kitchen&&<fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Products and quantities</legend>
        {menu.isPending&&<p role="status">Loading menu…</p>}
        {menu.isError&&<p role="alert">{message(menu.error)}</p>}
        {menu.isSuccess&&!products.length&&<p className="text-sm text-muted-foreground">No available standard items. Size-specific products can be quoted from Customer Checkout.</p>}
        {products.map(item=><label key={item.id} className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2 text-sm">
          <span className="break-words">{item.name}</span>
          <input type="number" min={0} max={99} className={field} value={basket[item.id]??0}
            onChange={event=>{setBasket(value=>({...value,[item.id]:Number(event.target.value)}));preview.reset();}}/>
        </label>)}
      </fieldset>}
      <div className="grid gap-3 sm:grid-cols-2">
        {([["address","Delivery address","21 Example Lane, Mumbai"],["pincode","PIN code","400070"],["latitude","Map latitude","19.072"],["longitude","Map longitude","72.884"]] as const)
          .map(([key,label,placeholder])=><label key={key} className={"grid gap-1 text-sm font-medium "+(key==="address"?"sm:col-span-2":"")}>{label}
            <input className={field} required type={key==="latitude"||key==="longitude"?"number":"text"} step="any" value={location[key]} placeholder={placeholder}
              pattern={key==="pincode"?"[0-9]{6}":undefined} onChange={event=>{setLocation(previous=>({...previous,[key]:event.target.value}));preview.reset();}}/>
          </label>)}
      </div>
      <label className="grid gap-1 text-sm font-medium">Coupon (optional)
        <input className={field} value={coupon} onChange={event=>{setCoupon(event.target.value);preview.reset();}}/></label>
      <Button disabled={preview.isPending || !Object.values(basket).some(quantity=>quantity>0)}>{preview.isPending?"Calculating…":"Show bill"}</Button>
      {preview.isError&&<p role="alert" className="text-sm">{message(preview.error)}</p>}
    </form>
    {preview.data&&<div className="min-w-0 space-y-3">
      <CustomerBillCard rows={billChargeRows(preview.data.bill)} tax={preview.data.tax} total={preview.data.bill.payablePaise}/>
      {!preview.data.taxPilotEnabled&&<p role="status" className="rounded-lg border p-3 text-sm">No GST applied. An active shared policy alone does not change this bill. Verify the Partner profile, then apply and approve checkout coverage for this kitchen, menu, fees and PIN. <a className="underline" href="/admin/business-finance?view=tax">Check Partner eligibility</a></p>}
      {preview.data.tax&&<details className="rounded-xl border bg-card p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Pricing and approved rules</summary>
        <p className="break-all pt-2">Quote revision {preview.data.pricingVersion}</p>
        <p>GST supply day {preview.data.tax.supplyDay} (Asia/Kolkata)</p>
        <ul className="mt-2 space-y-2">{preview.data.tax.lines.map(line=><li key={line.id}>
          {line.description} · Rule version {line.ruleVersion} · HSN/SAC {line.code} · Issuer {line.issuer.name}
          {" · "}<a className="underline" href={line.sourceUrl} target="_blank" rel="noreferrer">Official source</a>
        </li>)}</ul>
      </details>}
    </div>}
  </section>;
}

type Source={id:string;document:string;url:string;published?:string;effective?:string;scope:string};
type SourceCheck={source_key:string;state:string;checked_at:string;content_sha256?:string};
export function GstOfficialSources(){
  const registry=useQuery({queryKey:["gst-official-sources"],queryFn:async()=>(await api.get<{sources:Source[];history:SourceCheck[];installed:boolean;scheduled:boolean}>(base+"/official-sources")).data});
  const check=useMutation({mutationFn:()=>api.post(base+"/official-sources/check"),onSuccess:()=>void registry.refetch()});
  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div><h2 className="text-lg font-semibold">Official GST updates</h2>
      <p className="text-sm text-muted-foreground">Source checks detect changes to official publications. A Finance reviewer still needs to verify applicability and approve a rule version.</p></div>
    <Button variant="outline" disabled={!registry.data?.installed||check.isPending} onClick={()=>check.mutate()}>{check.isPending?"Checking…":"Check official sources"}</Button>
    {registry.data&&!registry.data.installed&&<p role="status">Source checks require the reviewed migration.</p>}
    {registry.data?.installed&&<p className="text-sm text-muted-foreground">{registry.data.scheduled?"Daily checks enabled.":"Checks run on demand in this environment."}</p>}
    {registry.isError&&<p role="alert">{message(registry.error)}</p>}
    {check.isError&&<p role="alert">{message(check.error)}</p>}
    <div className="grid gap-3 sm:grid-cols-2">{registry.data?.sources.map(source=>{
      const checks=registry.data.history.filter(item=>item.source_key===source.id);
      const latest=checks[0];const successful=checks.find(item=>item.content_sha256);
      return <article key={source.id} className="min-w-0 rounded-lg border p-4 text-sm">
        <h3 className="font-semibold"><a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.document}</a></h3>
        <p className="mt-1">{source.scope}</p>
        {source.published&&<p>Published {source.published} · Effective {source.effective}</p>}
        <p className="mt-2 text-muted-foreground">{latest ? "Last check "+date.format(new Date(latest.checked_at))+" IST · "+latest.state:"Awaiting first source check"}</p>
        {latest?.state==="unavailable"&&<p className="mt-1">Source unavailable. {successful?"Last successful check "+date.format(new Date(successful.checked_at))+" IST.":"No successful check is recorded."}</p>}
        {checks.some(row=>row.state==="changed")&&<p className="mt-1 font-semibold">A change was detected. Review the instrument and its operational impact.</p>}
      </article>;
    })}</div>
  </section>;
}
