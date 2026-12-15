import { labels, need, wording } from "@/lib/featureWording";
import { OverviewHelp } from "./OverviewHelp";
import { Component, type ReactNode } from "react";
import { useState } from "react";
import { evaluateFeatures, type Status } from "@/lib/featureRegistry";
import type { EnvironmentRow } from "@/lib/renderChanges";

const colors:Record<Status,string> = {
  Enabled:"bg-emerald-100 text-emerald-900", Disabled:"bg-slate-100 text-slate-800",
  Blocked:"bg-rose-100 text-rose-900", Unknown:"bg-slate-100 text-slate-800",
  "Partially available":"bg-amber-100 text-amber-900", "Restart required":"bg-amber-100 text-amber-900"
};

// A display failure must leave the existing report, filters and exports usable.
class ReportBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() {
    return this.state.failed ? <p role="status">Feature assessment unavailable. Server settings are still shown below.</p> : this.props.children;
  }
}

export function FeatureOverview(props:Parameters<typeof Assessment>[0]) {
  return <ReportBoundary key={props.timestamp}><Assessment {...props}/></ReportBoundary>;
}

function Assessment({rows, timestamp, localWeb}:{
  rows:readonly EnvironmentRow[]; timestamp:number; localWeb:boolean;
}) {
  const qa = rows.some(row=>row.key==="ROTIHAI_HOSTED_QA" && row.value==="true");

  const [showDescriptions,setShowDescriptions] = useState(true);
  const [filter,setFilter] = useState("All");
  const [search,setSearch] = useState("");
  const features = evaluateFeatures(rows,timestamp,localWeb);
  const visible = features.filter(f=>(filter==="All" || f.status===filter) &&
    [...wording(f.name),f.name,f.description,f.key,...f.missing,...f.missing.map(need)]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="space-y-4">
    {qa && <details className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 dark:bg-card"
>
      <summary className="cursor-pointer font-semibold">Change test site settings
        <span className="mt-1 block text-sm font-normal text-muted-foreground">Show or hide explanations and manage new food names in search.</span>
      </summary>
      <OverviewHelp onVisibility={setShowDescriptions}/>
    </details>}
    <div className="rounded-xl border bg-card">
      <div className="space-y-3 border-b p-4">
        <h2 className="text-lg font-semibold">Check a feature</h2>
        <p className="text-sm text-muted-foreground">Choose a feature to see what to do next. “On” means the setting is on. You still need to try the feature.</p>
        <input type="search" aria-label="Search features" placeholder="Find sign-in, rider applications, alerts…" className="w-full rounded-lg border bg-background p-3 text-sm" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show features by status">
          {["All","Blocked","Unknown","Disabled","Enabled","Partially available","Restart required"].map(s=>{
            const n=s==="All"?features.length:features.filter(f=>f.status===s).length;
            return n>0 && <button key={s} type="button" aria-pressed={s===filter} onClick={()=>setFilter(s)}
              className={"rounded-full border px-3 py-2 text-sm font-medium "+(s===filter?"bg-slate-900 text-white":"bg-background hover:bg-muted")}>
              {s==="All"?"All":labels[s as Status]} · {n}</button>;
          })}
        </div>
      </div>
      <div className="divide-y">
        {visible.map(f=>{
          const [title,description]=wording(f.name);
          const missing=Array.from(new Set(f.missing.map(need)));
          return <details key={f.name} className="p-4 text-sm">
            <summary className="cursor-pointer"><span className="font-semibold">{title}</span>
              <span className={"ml-2 inline-block rounded-full px-2 py-1 text-xs font-medium "+colors[f.status]}>{labels[f.status]}</span>
            </summary>
            {showDescriptions && <p className="mt-3">{description}</p>}
            <div className="mt-3 rounded-lg bg-muted/50 p-3">
              <strong>What to do next</strong>
              <div className="mt-1">{f.status==="Disabled"?"This is switched off. If you need it, ask the person who manages this site to review it.":
                missing.length?"Ask the setup team to check these items.":
                f.status==="Blocked"?"This site does not meet the requirements. Ask the setup team to review the details below.":
                f.status==="Unknown"?"We can’t confirm this here. Ask the team to check access and try it with a test account.":
                f.status==="Partially available"?"Check that the website offers this feature too.":
                (f.status as Status)==="Restart required"?"Ask the team to restart the service.":"Try this feature with an approved test account."}</div>
              {missing.length>0 && <ul className="mt-2 list-inside list-disc">{missing.map(m=><li key={m}>{m}</li>)}</ul>}
            </div>
            <details className="mt-3"><summary className="cursor-pointer font-medium underline">Details for the setup team</summary>
              <dl className="mt-3 grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                {Object.entries({"Setting":f.key,"Current value":f.configured,"Source":f.source,"Service":f.service,
                  "Items to check":f.missing.join(", ")||"None found","Assessment":f.reasons.join(" · ")||"On",
                  "Testing":f.qa,"Live site":f.production,"Applying changes":f.restart,
                  "Management":f.eligibility,"Checked":new Date(f.timestamp).toLocaleString()}).map(([label,value])=>
                    <div key={label} className="contents"><dt className="font-medium text-muted-foreground">{label}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd></div>)}
              </dl>
            </details>
          </details>;
        })}
        {!visible.length && <div className="p-5">No features match. <button className="underline" onClick={()=>{setSearch("");setFilter("All")}}>Clear search and filters</button></div>}
      </div>
    </div>
  </section>;
}
