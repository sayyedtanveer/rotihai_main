import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import api from "@/lib/apiClient";
import { environmentGuide } from "@/lib/environmentGuides";

import { renderChanges, renderExport, type EnvironmentRow as Row, type Target } from "@/lib/renderChanges";
import { publicPlayListing } from "@/lib/appPromotion";

const endpoint = "/api/admin/environment";

function web(key:string, raw?:string, enabled = "true"):Row {
  const flag = /ENABLED|TEST_MODE|PROXY/.test(key);
  const value = raw === undefined ? "Unset" : !raw ? "Empty" : !flag ? "Configured" :
    [enabled, enabled === "1" ? "0" : "false"].includes(raw) ? raw : "Invalid";
  const issue = key==="VITE_ANDROID_PLAY_STORE_URL" && raw && !publicPlayListing("true",raw) ? "Invalid Play Store listing URL." : "";
  return {key,value,on:flag ? raw === enabled : null,issue};
}

const build = [
  web("VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED",import.meta.env.VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED),
  web("VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED",import.meta.env.VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED),
  web("VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED",import.meta.env.VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED),
  web("VITE_ROTIHAI_LOCAL_TEST_MODE",import.meta.env.VITE_ROTIHAI_LOCAL_TEST_MODE),
  web("VITE_LOCAL_CUSTOMER_OTP_PROXY",import.meta.env.VITE_LOCAL_CUSTOMER_OTP_PROXY,"1"),
  web("VITE_ANDROID_APP_PROMOTION_ENABLED",import.meta.env.VITE_ANDROID_APP_PROMOTION_ENABLED),
  web("VITE_ANDROID_PLAY_STORE_URL",import.meta.env.VITE_ANDROID_PLAY_STORE_URL),
  web("VITE_API_URL",import.meta.env.VITE_API_URL),
  web("VITE_WS_URL",import.meta.env.VITE_WS_URL),
  web("VITE_UPI_ID",import.meta.env.VITE_UPI_ID),
  web("VITE_MERCHANT_PHONE",import.meta.env.VITE_MERCHANT_PHONE),
];

function RenderCopy({target,changes}: {target:Target; changes:Map<Row,string>}) {
  const [scope,setScope] = useState<"All"|"API"|"Web">(target==="QA"?"API":"All");
  const [result,setResult] = useState<{text:string; copied:boolean}>();
  const {text,count,manual} = renderExport(changes,scope);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult({text,copied:true});
    } catch {
      setResult({text,copied:false});
    }
  }
  return <div className="mt-3 space-y-2 border-t pt-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={!count} onClick={copy}>Copy all {target} values ({count})</Button>
      <select className="rounded-md border bg-background p-2" aria-label="Render service to copy" value={scope}
        onChange={event=>{setScope(event.target.value as typeof scope);setResult(undefined);}}>
        <option value="All">API + web</option>
        <option value="API">API only</option>
        <option value="Web">Web only</option>
      </select>
      <span role="status">{result?.text === text && (result.copied ? "Copied "+count+" settings." : "Clipboard unavailable. Select and copy the preview below.")}</span>
    </div>
    <p>Copies all recommended assignments for this service, even when searching. Use API only for Render QA and Web only for the Vercel QA build.</p>
    {count > 0 && <details open={result?.text === text && !result.copied}>
      <summary className="cursor-pointer font-medium">Preview KEY=value lines</summary>
      <textarea readOnly aria-label="Render values" value={text} rows={Math.min(count,8)} onFocus={e=>e.target.select()}
        className="mt-2 w-full rounded-md border bg-background p-2 font-mono text-xs" />
    </details>}
    {manual.length > 0 && <details>
      <summary className="cursor-pointer font-medium text-amber-800 dark:text-amber-300">{manual.length} manual updates excluded from copy</summary>
      <ul className="list-inside list-disc break-words">{manual.map(action=><li key={action}>{action}</li>)}</ul>
    </details>}
  </div>;
}

export default function AdminEnvironment() {
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("All");
  const query = useQuery({queryKey:[endpoint],queryFn:async()=> (await api.get<Row[]>(endpoint)).data,retry:false,gcTime:0});
  const rows = [...(query.data ?? []),...build];
  const changes = { QA:renderChanges(rows,"QA"), Production:renderChanges(rows,"Production") };
  const target: Target | null = filter==="QA" || filter==="Production" ? filter : null;
  const get = (key:string) => rows.find(row=>row.key===key);
  const mode = get("NODE_ENV")?.value;
  const qa = mode === "development" || mode === "test" || (get("ROTIHAI_QA_FEATURES_ENABLED")?.on && get("ROTIHAI_QA_ONBOARDING_WRITES_ENABLED")?.on);
  const checks = ["PARTNER","RIDER"].map(kind=>{
    const flag = "ROTIHAI_"+kind+"_SELF_ONBOARDING_ENABLED";
    const missing = ["ROTIHAI_BUSINESS_ONBOARDING_ENABLED","ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED",flag,
      "VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED","VITE_"+flag].filter(key=>!get(key)?.on);
    if (!qa) missing.unshift("Hosted self-service needs ROTIHAI_QA_FEATURES_ENABLED and ROTIHAI_QA_ONBOARDING_WRITES_ENABLED.");
    for (const row of rows) if (row.issue && ["JWT_SECRET","ROTIHAI_ONBOARDING_EVIDENCE_KEY"].includes(row.key)) missing.push(row.key);
    return {kind,missing};
  });
  const visible = rows.filter(row=>{
    const matches = [row.key,row.value,...Object.values(environmentGuide(row.key))].join(" ").toLowerCase().includes(search.trim().toLowerCase());
    if (target) return matches && changes[target].has(row);
    return matches && (filter==="All" || (filter==="Off" && row.on===false) || (filter==="On" && row.on) ||
      (filter==="Web build" && build.includes(row)) || (filter==="Unset / invalid" && ["Unset","Invalid","Empty"].includes(row.value)));
  });
  return <AdminLayout><main className="mx-auto max-w-6xl space-y-5 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">QA &amp; production settings</h1>
      <Button variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}>{query.isFetching?"Checking…":"Refresh server"}</Button>
    </div>
    <p className="text-sm text-muted-foreground">Only this deployment is shown. Render controls server switches so changes go through deployment review. Edit API settings in Render and redeploy. Rebuild and reload the web app for VITE_ changes. Sensitive values are hidden.</p>
    <nav className="flex flex-wrap gap-3 rounded-xl border p-4 text-sm">
      <strong>Edit in Admin</strong>
      {["payment","delivery","wallet","cart","roti","notification"].map(name=><Link className="capitalize underline" key={name} href={"/admin/"+name+"-settings"}>{name}</Link>)}
      <Link className="underline" href="/admin/settings">Pre-orders</Link>
    </nav>
    {query.isError ? <p role="alert">Unable to read server settings. Check your Super Admin session and retry.</p> : query.data && <>
      <div className="flex flex-wrap gap-4 text-sm"><strong>Server · {mode}</strong><span>Web · {import.meta.env.MODE}</span><span>Checked {new Date(query.dataUpdatedAt).toLocaleTimeString()}</span></div>
      {!target && <div className="grid gap-3 lg:grid-cols-2">{checks.map(({kind,missing})=><section key={kind} className="rounded-xl border p-4">
        <h2 className="font-semibold">{kind==="PARTNER"?"Partner":"Rider"} self-onboarding · {missing.length?"Blocked":"Initial checks passed"}</h2>
        {missing.length ? <ul className="mt-2 list-inside list-disc break-all font-mono text-xs leading-6 text-amber-800 dark:text-amber-300">{missing.map(key=><li key={key}>{key}</li>)}</ul> : <p className="text-sm">Verify OTP delivery and application submission separately.</p>}
      </section>)}</div>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Render comparisons">
        {(["All","QA","Production"] as const).map(name=><Button key={name} aria-pressed={filter===name}
          variant={filter===name?"default":"outline"} onClick={()=>{setSearch(""); setFilter(name);}}>
          {name==="All"?"All settings":name+" fixes ("+changes[name].size+")"}
        </Button>)}
      </div>
      {target && <aside className="space-y-1 rounded-xl border bg-muted/40 p-4 text-sm">
        <strong>Compare this deployment with {target}</strong>
        <p>{target==="QA" ? "Full QA profile. Keep NODE_ENV=production and use QA contacts, devices and credentials. Review the manual steps before deploying." : "Reference for a separate production release only. Never apply production values to this QA service."}</p>
        <p>QA supports Cashfree sandbox or manual GPay simulation. Checks cover required settings, known formats and selected integrations. Credentials and external services are not tested.</p>
        <RenderCopy key={target} target={target} changes={changes[target]} />
      </aside>}
      <div className="flex flex-wrap items-center gap-2">
        <Input className="min-w-48 flex-1" aria-label="Search settings" placeholder="Search key, value or purpose" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select aria-label="Filter settings" className="rounded-md border bg-background p-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}>
          {["All","QA","Production","On","Off","Unset / invalid","Web build"].map(item=><option key={item}>{item}</option>)}
        </select><span className="text-sm">{visible.length} of {rows.length}</span>
      </div>
      <div className="divide-y rounded-xl border">{visible.map(row=>{
        const source = build.includes(row)?"Web build":"Server";
        const peer = source==="Web build" && row.key.includes("ONBOARDING_ENABLED") && get(row.key.slice(5));
        const guide = environmentGuide(row.key);
        return <article key={source+row.key} className="space-y-3 p-4 text-sm">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <code className="break-all font-semibold">{row.key}</code>
            <span className="rounded-md border bg-background px-2 py-1">{source} · {row.on!==null && <strong className={row.on?"text-emerald-700":"text-amber-700"}>{row.on?"On":"Off"} · </strong>}{row.value}</span>
          </header>
          {target && <div className="space-y-1 rounded-lg bg-sky-50 p-3 text-sky-950 dark:bg-sky-950 dark:text-sky-100">
            <strong>{row.value==="Unset" || row.value==="Empty" ? "Missing" : "Wrong value"} · {target} Render update</strong>
            <code className="block select-all break-all">{changes[target].get(row)}</code>
            <p>{source==="Web build" ? "Update the web build environment, rebuild and reload." : "Update the API service and redeploy."}</p>
          </div>}
          <dl className={target?"":"grid gap-3 lg:grid-cols-[2fr_1fr_1fr]"}>
            <div className="space-y-1">
              <dt className="font-semibold">Purpose</dt><dd>{guide.purpose}</dd>
              <dt className="font-semibold">If off or missing</dt><dd>{guide.impact}</dd>
            </div>
            {!target && <><div className="rounded-lg bg-sky-50 p-3 text-sky-950 dark:bg-sky-950 dark:text-sky-100">
              <dt className="mb-1 font-semibold">QA</dt><dd className="break-words">{guide.qa}</dd>
            </div>
            <div className="rounded-lg bg-muted p-3">
              <dt className="mb-1 font-semibold">Production</dt><dd className="break-words">{guide.prod}</dd>
            </div>
            </>}
          </dl>
            {row.issue && <p className="text-sm text-red-600">{row.issue}</p>}
            {!target && changes.Production.has(row) && <p className="text-sm text-amber-700">Review before production</p>}
            {peer && peer.on!==row.on && <p className="text-sm text-red-600">Web and server switches differ.</p>}
        </article>;
      })}{!visible.length && <p className="p-4">{target && !search.trim() ? "No mismatches found for the checked "+target+" settings." : "No matching settings."}</p>}</div>
    </>}
  </main></AdminLayout>;
}
