import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/apiClient";
import { Button } from "@/components/ui/button";

type FormValues = Record<string, string>;
type Hotel = {
  invoices?: {id:string;total:number;day:string}[];
  id: string;
  name: string;
  status: string;
  menuSync?:{message:string;last?:string};
  canInspectCatalog?:boolean;
  canSetOrderingMode?:boolean;
  storefront?:string;
  verified: boolean;
  expires: string | null;
  demo: boolean;
  url: string | null;
  options: { mode: "embedded" | "disabled" | "demo"; app?: string; config?: string; coexist?: boolean };
  preferences: FormValues & { notifications?: boolean };
  config?: {
    name: string;
    welcome: string;
    ordering: boolean;
    orderingMode?: "web" | "chat";
    support: boolean;
    languages: string[];
    minutes: number;
  };
  version: number;
  queue: {pending:number; retrying:number; dead:number; uncertain:number; lag:number};
  review: {checked:number; exceptions:number; more:boolean; entries:{kind:string;paise:number;created_at:string}[]};
  statement: {
    terms?:{name:string;metaCost?:string};
    messaging: {missing:number; recordedPaise:number|null;pending?:boolean};
    preview: {enabled:string[]; trialUntil:string|null; includedUsed:number; remaining:number};
    adjust: Record<string, number>;
    categories: { kind: string; category: string; n: number }[];
    traffic: Record<string, number>;
    count: Record<string, number>;
    amount: Record<string, number>;
    fees: Record<string, number | string | null>;
    versions: { terms: { name: string; effective: string; status:string; frequency:string } }[];
  };
};
const cash = (p: unknown) =>
  p == null ? "—" : (Number(p) / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const input = "block w-full rounded-md border bg-background p-2";
const fields = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";
function Field({
  label,
  name,
  value,
  type = "text",
}: {
  label: string;
  name: string;
  value?: string;
  type?: string;
}) {
  return (
    <label>
      {label}
      <input
        className={input}
        name={name}
        type={type}
        defaultValue={value}
        required
        min={type === "number" ? 0 : undefined}
      />
    </label>
  );
}
async function sdk(app: string) {
  const w = window as any;
  if (!w.FB)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.appendChild(script);
    });
  w.FB.init({ appId: app, version: "v27.0", cookie: false, xfbml: false });
}
function launch(config: string, coexist: boolean) {
  return new Promise<{ phone: string; account: string; code: string; coexist: boolean }>(
    (resolve, reject) => {
      let code = "",
        phone = "",
        account = "";
      const finish = () => {
        if (code && phone && account) {
          clean();
          resolve({ code, phone, account, coexist });
        }
      };
      const stop = () => {
        clean();
        reject(Error("Incomplete authorization"));
      };
      const receive = (event: MessageEvent) => {
        if (!["https://www.facebook.com", "https://web.facebook.com"].includes(event.origin)) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type !== "WA_EMBEDDED_SIGNUP") return;
          if (["CANCEL", "ERROR"].includes(data.event)) return stop();
          if (data.event !== (coexist ? "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" : "FINISH")) return;
          phone = data.data.phone_number_id;
          account = data.data.waba_id;
          finish();
        } catch {}
      };
      const timer = setTimeout(stop, 240000);
      function clean() {
        clearTimeout(timer);
        window.removeEventListener("message", receive);
      }
      window.addEventListener("message", receive);
      try {
        (window as any).FB.login(
          (r: any) => {
            if (!r?.authResponse?.code) return stop();
            code = r.authResponse.code;
            finish();
          },
          {
            config_id: config,
            response_type: "code",
            override_default_response_type: true,
            extras: { setup: {}, ...(coexist ? { featureType: "whatsapp_business_app_onboarding" } : {}) },
          },
        );
      } catch {
        stop();
      }
    },
  );
}
function IndiaPreview() {
  const [counts, setCounts] = useState(["1","0","0","0","0"]);
  const rates = [50000,1150,1150,8631,24971];
  const labels = ["Completed orders","Utility outside 24 hours","Authentication","Marketing","International authentication"];
  const valid = counts.every(s => /^\d{1,8}$/.test(s));
  const cost = rates.slice(1).reduce((sum,rate,i)=>sum+rate*Number(counts[i+1]),0);
  return <section className="rounded-lg border bg-muted/30 p-4 space-y-3">
    <h3 className="font-semibold">India · ₹5 per completed order + Meta</h3>
    <p>QA estimate only. Enter billable delivered templates. Incoming messages, service replies and eligible utility replies within the 24-hour customer service window are free.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {labels.map((label,i)=><label key={label}>{label} · ₹{rates[i]/10000}
        <input className={input} type="text" inputMode="numeric" maxLength={8} value={counts[i]}
          onChange={e=>setCounts(counts.map((v,j)=>i===j?e.target.value:v))}/>
      </label>)}
    </div>
    <p role="status" className="font-semibold">{valid ?
      `RotiHai ₹${Number(counts[0])*5} + Meta ₹${(cost/10000).toFixed(4)} = ₹${(Math.round((cost+Number(counts[0])*rates[0])/100)/100).toFixed(2)}`
      : "Enter whole numbers, including zero for unused categories."}</p>
    <p className="text-xs">Manual estimate at <a className="underline" href="https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing" target="_blank" rel="noopener noreferrer">Meta India list rates</a> effective 1 October 2026. Excludes volume discounts and tax. No invoice or charge. Hotel statements track RotiHai fees separately.</p>
  </section>;
}

export function Commerce({ partner = false, expanded=false }: { partner?: boolean; expanded?:boolean }) {
  const qa = !partner && window.location.origin==="https://rotihai-qa-frontend.onrender.com" &&
    import.meta.env.VITE_API_URL?.replace(/\/$/,"")==="https://rotihai-main-uzjl.onrender.com";
  const now = new Date();
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)).toISOString().slice(0,7);
  const root = "/api/" + (partner ? "partner" : "admin") + "/whatsapp/commerce";
  const [period, periodSet] = useState(new Date().toISOString().slice(0, 7));
  const [after, page] = useState("");
  const [open, set] = useState(expanded);
  const [message, show] = useState("");
  const [busy, wait] = useState(false);
  const [flow, begin] = useState<{ id: string; nonce: string }>();
  const [discovery,setDiscovery]=useState<Record<string,string>>({});
  async function checkCatalog(id:string){
    setDiscovery(old=>({...old,[id]:"Checking Meta…"}));
    try{
      const {data}=await api.get<{catalog:string|null;check:string;phone:string;waba:string}>(root+"/"+id+"/catalog");
      setDiscovery(old=>({...old,[id]:[data.check,"WABA "+data.waba,"Phone ID "+data.phone,
        data.catalog&&"Catalog "+data.catalog,"Connection "+id].filter(Boolean).join(" · ")}));
    }catch{setDiscovery(old=>({...old,[id]:"Could not check. Verify Meta asset permissions and QA sender eligibility."}));}
  }
  const result = useQuery({
    queryKey: [root, period, after],
    enabled: open,
    retry: false,
    gcTime: 0,
    queryFn: async () =>
      (await api.get<{ hotels: Hotel[]; next?: string;defaultPlan?:{enabled:boolean;revision:string|null} }>(root, { params: { period, after } })).data,
  });
  async function call(id: string, body: object) {
    return (await api.post(root + "/" + id, body, { headers: { "Idempotency-Key": crypto.randomUUID() } }))
      .data;
  }
  async function run(fn: () => Promise<unknown>, success = "Saved") {
    wait(true);
    show("");
    try {
      await fn();
      await result.refetch();
      show(success);
    } catch (e: any) {
      show(
        e.response?.status === 409
          ? "Already recorded or changed. Refresh before retrying."
          : "Could not complete this action. Check access and connection status.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <section className="my-4 overflow-hidden rounded-xl border bg-card text-sm">
      <button
        className="flex w-full items-center justify-between p-4 text-left font-semibold"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        WhatsApp Commerce · {partner ? "Settings & ordering links" : "Plans & usage"}
        <span>{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t p-4">
          {qa && result.data?.defaultPlan && <section className="rounded-2xl bg-emerald-950 p-5 text-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Default plan for new hotels</h3>
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-950">
                {result.data.defaultPlan.enabled?"Auto-assign on":"Auto-assign off"}</span>
            </div>
            <p className="mt-5 text-3xl font-semibold tracking-tight">₹5 <span className="text-base font-normal">per completed order</span></p>
            <p className="mt-1 text-emerald-100">+ actual Meta cost · ₹0 monthly fee</p>
            <p className="my-4 max-w-xl text-sm">Applies when a hotel connects to WhatsApp. Existing plans stay unchanged. QA previews only.</p>
            <Button disabled={busy || result.isFetching} className="bg-white text-emerald-950 hover:bg-emerald-50"
              onClick={()=>{
                const d=result.data?.defaultPlan;
                if(d)run(()=>call("default",{enabled:!d.enabled,revision:d.revision}),
                  d.enabled?"Auto-assignment paused. Existing hotels keep their plans.":"Direct India will be assigned to new hotels.");
              }}>{result.data.defaultPlan.enabled?"Pause auto-assignment":"Set as default"}</Button>
          </section>}
          {qa && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">Estimate a sample bill · India rates</summary><IndiaPreview/></details>}
          <label>
            Statement month (UTC){" "}
            <input
              className="rounded border bg-background p-1"
              type="month"
              value={period}
              onChange={(e) => {page("");periodSet(e.target.value);}}
            />
          </label>
          {result.isLoading && <p>Loading hotels…</p>}
          {result.isError && <div role="alert" className="space-y-2">
            <p>{(result.error as any)?.response?.status===404 ?
              (qa ? "Hotel statements are offline. Verify Direct migrations 09–12 and restart the QA API. The calculator above works independently." : "Hotel statements are offline. Contact the administrator.") :
              (result.error as any)?.response?.status===403 ? "Access denied. Check your role and Direct settings." : "Could not load hotel statements."}</p>
            <Button variant="outline" onClick={()=>result.refetch()}>Retry statements</Button>
          </div>}
          {message && (
            <p role="status" className="rounded-lg bg-muted p-3">
              {message}
            </p>
          )}
          {result.data?.hotels.length === 0 &&
            (partner ? (
              <div className="space-y-2">
                <p>Start with an approved business account. No phone number will be migrated.</p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => call("enroll", { authorized: true }),
                      "Request created. Confirm your number, then ask the administrator to activate it.",
                    )
                  }
                >
                  Request WhatsApp connection
                </Button>
              </div>
            ) : (
              <p>Connect an approved hotel to see its monthly usage and invoice previews here.</p>
            ))}
          {result.data && !partner && (
            <p>
              {result.data.hotels.length} connections on this page ·{" "}
              {result.data.hotels.filter((h) => h.status === "active").length} active
            </p>
          )}
          {result.data?.hotels.map((h) => {
            const { count: n, amount, traffic, fees } = h.statement;
            const save = (body: object) => run(() => call(h.id, body));
            const ratio = (a: number, b: number) => (b ? (((a || 0) * 100) / b).toFixed(1) + "%" : "—");
            const demo = h.options.mode === "demo";
            return (
              <fieldset
                key={h.id + ":" + h.version + ":" + period}
                disabled={busy}
                className="min-w-0 space-y-3 rounded-xl border p-4"
              >
                <legend className="px-2 font-semibold">
                  {h.name} · {h.status}
                </legend>
                {h.menuSync&&<p role="status" className="rounded-xl bg-muted p-3 text-sm">
                  <strong>WhatsApp menu</strong> · {h.menuSync.message}
                  {h.menuSync.last&&<span className="block">Last successful check · {new Date(h.menuSync.last).toLocaleString()}</span>}
                </p>}
                {!partner&&h.canInspectCatalog&&h.status==="active"&&<details className="rounded-xl border p-3 text-sm">
                  <summary className="cursor-pointer">Check WhatsApp catalog</summary>
                  <p>Use a dedicated test catalog. Keep the storefront hidden and cart enabled. Never share a catalog across kitchens.</p>
                  <Button type="button" variant="outline" onClick={()=>void checkCatalog(h.id)}>Check linked catalog</Button>
                  <p role="status">{discovery[h.id]}</p>
                </details>}
                <section className="rounded-xl bg-muted p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{h.statement.terms?.name ?? "No active plan"}</strong>
                    <span className="text-xs">{period} · QA preview</span>
                  </div>
                  {h.statement.terms && <div className="grid gap-3 sm:grid-cols-3">
                    <div>Completed orders <strong className="block text-lg">{n.completed??0}</strong></div>
                    <div>Meta cost <strong className="block text-lg">{h.statement.messaging.pending?"Pending review":cash(h.statement.messaging.recordedPaise)}</strong></div>
                    <div>{h.statement.messaging.pending?"Subtotal so far":"Preview total"} <strong className="block text-lg">{cash(fees.total)}</strong></div>
                  </div>}
                  {!partner && !h.statement.terms && <Button type="button" onClick={()=>save({action:"plan",terms:{
                    name:"Direct India",effective:nextMonth,frequency:"monthly",status:"simulation",base:0,trialDays:0,allowance:0,
                    perOrder:500,perMessage:0,metaCost:"actual",overage:"charge",features:["ordering","analytics","qr","support"]
                  }})}>Schedule Direct India for {nextMonth}</Button>}
                  {h.statement.messaging.pending && <p>Meta cost is pending. The total excludes messaging until the closed month is reconciled.</p>}
                  {!partner && h.statement.messaging.pending && period<now.toISOString().slice(0,7) &&
                    <form className="grid gap-3 sm:grid-cols-2" onSubmit={e=>{
                      e.preventDefault();
                      const f=new FormData(e.currentTarget);
                      const paise=Math.round(Number(f.get("value"))*100);
                      if(window.confirm("Record "+cash(paise)+" for "+h.name+" in "+period+"? Confirm this matches the hotel’s Meta statement. This entry is final."))
                        save({action:"meta",period,paise,reference:f.get("reference")});
                    }}>
                      <label>Meta statement reference<input className={input} required name="reference" pattern="[A-Za-z0-9_.\-]{5,80}" placeholder="Reference only, no phone numbers"/></label>
                      <label>Actual amount (₹)<input className={input} required type="number" min="0" max="1000000" step="0.01" name="value"/></label>
                      <Button>Confirm Meta cost</Button>
                    </form>}
                  {h.invoices?.map(i=><p key={i.id}>Invoice preview · {i.day} · {cash(i.total)}</p>)}
                </section>
                <p>
                  {h.verified
                    ? h.demo
                      ? "Test authorization verified · no live number"
                      : "Number verified"
                    : "Authorization required"}{" "}
                  {h.expires && Date.parse(h.expires) - Date.now() < 7 * 86400000 && (
                    <span role="alert" className="text-amber-700">
                      {" "}
                      · Reconnect to renew authorization
                    </span>
                  )}
                  {h.expires && " · Expires " + new Date(h.expires).toLocaleDateString()}
                </p>
                {!partner && h.queue && <details className="rounded-lg bg-muted p-3 text-sm">
                  <summary className="cursor-pointer font-semibold">Advanced message diagnostics</summary>
                  <p>Message queue · {h.queue.pending} waiting · {h.queue.retrying} retrying · {h.queue.lag}s overdue</p>
                  <p>{h.queue.dead} stopped · {h.queue.uncertain} need delivery confirmation</p>
                  {h.queue.uncertain>0 && <p className="font-medium">Check provider receipts before resending.</p>}
                </details>}
                {partner && h.status !== "revoked" && (
                  <div className="flex flex-wrap gap-2">
                    {flow?.id === h.id ? (
                      <>
                        {[false, ...(h.options.coexist ? [true] : [])].map((coexist) => (
                          <Button
                            key={String(coexist)}
                            onClick={() =>
                              run(async () => {
                                const proof = demo
                                  ? { phone: "100000", account: "123456", code: "local-demo", coexist: false }
                                  : await launch(h.options.config!, coexist);
                                await call(h.id, {
                                  action: "finish",
                                  proof: { ...proof, nonce: flow.nonce },
                                });
                                begin(undefined);
                              }, "Ownership check complete. Activation is controlled by the administrator.")
                            }
                          >
                            {demo
                              ? "Confirm demo number"
                              : coexist
                                ? "Keep eligible Business App number"
                                : "Continue with Meta"}
                          </Button>
                        ))}
                      </>
                    ) : (
                      <Button
                        disabled={h.options.mode === "disabled"}
                        onClick={() =>
                          run(async () => {
                            if (!demo) await sdk(h.options.app!);
                            const r = await call(h.id, { action: "begin", authorization: true });
                            begin({ id: h.id, nonce: r.nonce });
                          }, "Confirm the number for this hotel only. Do not migrate an active number.")
                        }
                      >
                        {demo
                          ? "Start test connection"
                          : h.verified
                            ? "Reconnect WhatsApp Business"
                            : "Connect WhatsApp Business"}
                      </Button>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {h.status === "active" && (
                    <Button variant="outline" onClick={() => save({ action: "lifecycle", status: "paused" })}>
                      Pause orders
                    </Button>
                  )}
                  {!partner && h.verified && h.status !== "active" && (
                    <Button onClick={() => save({ action: "lifecycle", status: "active" })}>Activate</Button>
                  )}
                  {h.status !== "revoked" && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (
                          confirm(
                            "Revoke this Direct link? This does not deregister your Meta number. A new link requires administrator help.",
                          )
                        )
                          save({ action: "lifecycle", status: "revoked" });
                      }}
                    >
                      Disconnect
                    </Button>
                  )}
                </div>
                {h.status === "active" && (
                  <details>
                    <summary className="cursor-pointer font-semibold">Welcome, hours & support</summary>
                    <form
                      className="mt-3 space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        const v = Object.fromEntries(f) as FormValues;
                        save({
                          action: "profile",
                          version: h.version,
                          config: {
                            name: v.name,
                            welcome: v.welcome,
                            languages: f.getAll("language"),
                            ordering: f.has("ordering"),
                            ...(f.has("orderingMode") ? {orderingMode:v.orderingMode} : {}),
                            support: f.has("support"),
                            minutes: h.config?.minutes ?? 30,
                          },
                          preferences: {
                            opens: v.opens,
                            closes: v.closes,
                            supportFrom: v.supportFrom,
                            supportUntil: v.supportUntil,
                            greeting: v.greeting,
                            payment: "online",
                            delivery: "hotel-policy",
                            notifications: f.has("notifications"),
                            printColor: v.printColor,
                          },
                        });
                      }}
                    >
                      <div className={fields}>
                        <Field name="name" label="Business name" value={h.config?.name ?? h.name} />
                        <Field
                          name="welcome"
                          label="Welcome message"
                          value={h.config?.welcome || "Welcome!"}
                        />
                        <label>
                          Prefilled greeting
                          <select name="greeting" className={input} defaultValue={h.preferences?.greeting}>
                            {["Hi", "Hello", "Namaste"].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </label>
                        {Object.entries({
                          opens: "Orders from",
                          closes: "Orders until",
                          supportFrom: "Support from",
                          supportUntil: "Support until",
                        }).map(([k, label]) => (
                          <Field
                            key={k}
                            name={k}
                            label={label}
                            type="time"
                            value={h.preferences?.[k] ?? "00:00"}
                          />
                        ))}
                      </div>
                      <p>
                        India time. Equal times allow all day within kitchen hours. Online payment and
                        existing hotel delivery policy apply.
                      </p>
                      <label className="block">QR print colour
                        <select className={input} name="printColor" defaultValue={h.preferences?.printColor ?? "green"}>
                          <option value="green">Forest green</option>
                          <option value="indigo">Indigo</option>
                          <option value="maroon">Maroon</option>
                        </select>
                      </label>
                      <div className="flex flex-wrap gap-3">
                        {["en", "hi", "hinglish"].map((l) => (
                          <label key={l}>
                            <input
                              type="checkbox"
                              name="language"
                              value={l}
                              defaultChecked={h.config?.languages.includes(l) ?? true}
                            />{" "}
                            {l}
                          </label>
                        ))}
                        <label>
                          <input name="ordering" type="checkbox" defaultChecked={h.config?.ordering} /> Orders
                        </label>
                        {h.canSetOrderingMode && <label>Order food opens
                          <select name="orderingMode" className={input} defaultValue={h.config?.orderingMode ?? "web"}>
                            <option value="web">Web menu (QA default)</option>
                            <option value="chat">WhatsApp chat</option>
                          </select>
                          <small>Existing chat carts stay in WhatsApp.</small>
                        </label>}
                        <label>
                          <input name="support" type="checkbox" defaultChecked={h.config?.support} /> Human
                          handover
                        </label>
                        <label>
                          <input
                            name="notifications"
                            type="checkbox"
                            defaultChecked={h.preferences?.notifications !== false}
                          />{" "}
                          Order updates
                        </label>
                      </div>
                      <Button>Save settings</Button>
                    </form>
                  </details>
                )}
                {h.storefront && window.location.origin==="https://rotihai-qa-frontend.onrender.com" &&
                  <Button variant="outline" onClick={()=>run(()=>navigator.clipboard.writeText(window.location.origin+h.storefront),"Public menu link copied.")}>
                    Copy public web menu link
                  </Button>}
                {h.url ? (
                  <div className="flex flex-wrap gap-2">
                    <a href={h.url} target="_blank" rel="noreferrer" className="underline">
                      Open ordering link
                    </a>
                    <Button variant="outline" onClick={()=>run(()=>navigator.clipboard.writeText(h.url!),"Ordering link copied.")}>
                      Copy link for social media
                    </Button>
                    {["Table", "Counter", "Packaging"].map((label) => (
                      <Button
                        key={label}
                        variant="outline"
                        onClick={() =>
                          run(async () => {
                            const QR = (await import("qrcode")).default;
                            if (!h.url) return;
                            const qr = document.createElement("canvas");
                            await QR.toCanvas(qr, h.url, {
                              width: 960,
                              margin: 5,
                              errorCorrectionLevel: "H",
                            });
                            const canvas = document.createElement("canvas");
                            canvas.width = 1080;
                            canvas.height = 1280;
                            const ctx = canvas.getContext("2d")!;
                            ctx.fillStyle = "#fff";
                            ctx.fillRect(0, 0, 1080, 1280);
                            ctx.drawImage(qr, 60, 140);
                            ctx.textAlign = "center";
                            ctx.fillStyle = h.preferences?.printColor==="indigo" ? "#312e81" :
                              h.preferences?.printColor==="maroon" ? "#881337" : "#14532d";
                            ctx.font = "bold 58px sans-serif";
                            ctx.fillText(h.config?.name ?? h.name, 540, 110, 980);
                            ctx.fillText(
                              label === "Table"
                                ? "Scan to order at your table"
                                : label === "Packaging"
                                  ? "Scan to order again"
                                  : "Scan to order",
                              540,
                              1150,
                              980,
                            );
                            ctx.font = "36px sans-serif";
                            ctx.fillText("WhatsApp · Send " + (h.preferences?.greeting ?? "Hi"), 540, 1220);
                            const a = document.createElement("a");
                            a.download = label + "-order.png";
                            a.href = canvas.toDataURL();
                            a.click();
                          }, "QR download prepared.")
                        }
                      >
                        {label} QR
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p>Ordering links and print QR codes require an active verified WhatsApp number.</p>
                )}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Object.entries({
                    Chats: traffic.conversations,
                    "Chats reaching the menu": n.CATEGORY_SELECTION,
                    Carts: traffic.carts,
                    "Carts without an order": traffic.abandoned,
                    "Order events": n.order,
                    Paid: n.paid,
                    Completed: n.completed,
                    Cancelled: n.cancelled,
                    Refunds: n.refund,
                    "Staff requests": n.HUMAN_HANDOVER,
                    Inbound: n.in,
                    Outbound: n.out,
                    "Order GMV": cash(amount.order ?? 0),
                    "Delivered GMV": cash(amount.completed ?? 0),
                    Collected: cash(amount.paid ?? 0),
                    "Refund amount": cash(amount.refund ?? 0),
                    "Avg. order": n.order ? cash(amount.order / n.order) : "—",
                    "Completed / orders": ratio(n.completed, n.order),
                    "Cart conversion": ratio(traffic.converted, traffic.carts),
                    "Cancellation / orders": ratio(n.cancelled, n.order),
                    "Refunds / paid": ratio(n.refund, n.paid),
                    "Handover / chats": ratio(traffic.handovers, traffic.conversations),
                  }).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted p-3">
                      <p className="text-xs">{k}</p>
                      <strong>{v ?? 0}</strong>
                    </div>
                  ))}
                </div>
                <p>
                  Message activity ·{" "}
                  {h.statement.categories
                    .map((x) => x.kind + " " + x.category + " (" + x.n + ")")
                    .join(" · ") || "No events this month"}
                </p>
                {h.statement.messaging && <p>Recorded messaging cost {cash(h.statement.messaging.recordedPaise)}
                  {h.statement.messaging.missing>0 && h.statement.messaging.recordedPaise==null && <> · Cost unavailable for {h.statement.messaging.missing} outbound messages</>}</p>}
                <p className="text-xs text-muted-foreground">
                  GMV is order value. Collections are recorded payments before refunds. Neither figure is platform profit.
                  Cart conversion counts chats that reached a cart and then ordered in this month.
                </p>
                <p className="font-semibold">Subscription simulation · no charge or GST invoice</p>
                {h.statement.preview && <div className="space-y-1 rounded-lg bg-muted p-3">
                  <p>Included orders used {h.statement.preview.includedUsed} · Remaining {h.statement.preview.remaining}</p>
                  <p>Preview features · {h.statement.preview.enabled.join(", ") || "None"}</p>
                  {h.statement.preview.trialUntil && <p>Trial ends {h.statement.preview.trialUntil.slice(0,10)} UTC</p>}
                  <p className="text-xs">Preview settings leave current orders, access and refunds unchanged.</p>
                </div>}
                <p>
                  Base {cash(fees.base)} · Orders {cash(fees.orders)} · Messages {cash(fees.messages)} ·
                  Balance {cash(fees.outstanding)}
                </p>
                <p>
                  Test credits {cash(h.statement.adjust.credit ?? 0)} · Payments{" "}
                  {cash(h.statement.adjust.payment ?? 0)} · Refunds {cash(h.statement.adjust.refund ?? 0)} ·
                  Recorded costs {cash(h.statement.adjust.cost)} · Contribution {cash(fees.contribution)}
                </p>
                {h.review && <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer font-semibold">Check usage and adjustments · {h.review.exceptions} exceptions</summary>
                  <p className="my-2">Checked {h.review.checked} recorded order events against their orders and amounts.
                    Payment receipts and provider statements require separate reconciliation.</p>
                  {h.review.exceptions>0 && <p role="alert">Review unmatched order events with Finance before using this preview.</p>}
                  {h.review.entries.length===0 ? <p>No test adjustments for this month.</p> :
                    <ul className="divide-y">{h.review.entries.map((entry,i)=>
                      <li className="flex flex-wrap justify-between gap-2 py-2" key={i}>
                        <span>{entry.created_at.slice(0,10)} · {entry.kind}</span><strong>{cash(entry.paise)}</strong>
                      </li>)}</ul>}
                  {h.review.more && <p>Showing the most recent 20 adjustments. Totals include the entire month.</p>}
                </details>}
                {!partner && <FinancePreview key={period} period={period} connection={h.id} />}
                {h.statement.versions.map((v) => (
                  <p key={v.terms.effective}>
                    {v.terms.effective} · {v.terms.name} · {v.terms.frequency} · {v.terms.status}
                  </p>
                ))}
                {!partner && (
                  <details>
                    <summary className="cursor-pointer font-semibold">Record a test adjustment</summary>
                    <form
                      className={fields}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = Object.fromEntries(new FormData(e.currentTarget)) as FormValues;
                        save({ action: "entry", period, kind: v.kind, paise: +v.paise });
                      }}
                    >
                      <label>
                        Type
                        <select className={input} name="kind">
                          {["credit", "payment", "refund", "cost"].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      </label>
                      <Field label="Amount (paise)" name="paise" type="number" />
                      <Button>Record in preview</Button>
                    </form>
                  </details>
                )}
                {!partner && (
                  <details>
                    <summary className="cursor-pointer font-semibold">Custom plan · flat fees</summary>
                    <form
                      className={fields}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = Object.fromEntries(new FormData(e.currentTarget)) as FormValues;
                        save({
                          action: "plan",
                          terms: {
                            name: v.name,
                            effective: v.effective,
                            frequency: v.frequency,
                            status: v.status,
                            allowance: +v.allowance,
                            base: +v.base,
                            perOrder: +v.perOrder,
                            perMessage: +v.perMessage,
                            trialDays: +v.trialDays,
                            overage: v.overage,
                            features: new FormData(e.currentTarget).getAll("features"),
                          },
                        });
                      }}
                    >
                      {qa && <p className="col-span-full">The preset covers ₹5 per completed order. Keep the flat message fee at zero. Estimate Meta costs separately above.</p>}
                      <Field label="Plan" name="name" value={qa?"Direct India · ₹5 per completed order":undefined} />
                      <label>Plan status
                        <select name="status" className={input}>
                          <option value="simulation">Simulate</option>
                          <option value="draft">Draft only</option>
                          <option value="ended">End simulation</option>
                        </select>
                      </label>
                      <fieldset className="col-span-full flex flex-wrap gap-3">
                        <legend>Included features for this preview</legend>
                        {["ordering","support","analytics","qr"].map(feature=>
                          <label key={feature}><input type="checkbox" name="features" value={feature} defaultChecked /> {feature}</label>)}
                      </fieldset>
                      <p className="col-span-full text-xs">Each month can have one saved version. Drafts do not replace the active preview. Use a later month for changes.</p>
                      <Field type="month" name="effective" label="Effective month" value={qa && period<nextMonth?nextMonth:period} />
                      <label>
                        Frequency
                        <select className={input} name="frequency">
                          <option>monthly</option>
                          <option>annual</option>
                        </select>
                      </label>
                      <label>
                        Excess orders
                        <select className={input} name="overage">
                          <option>charge</option>
                          <option>waive</option>
                        </select>
                      </label>
                      {Object.entries({
                        trialDays: "Trial days",
                        base: "Base (paise)",
                        allowance: "Included orders",
                        perOrder: "Extra order (paise)",
                        perMessage: "Outbound (paise)",
                      }).map(([k, label]) => (
                        <Field key={k} label={label} type="number" name={k} value={qa && k==="perOrder"?"500":"0"} />
                      ))}
                      <Button>Save preview</Button>
                    </form>
                  </details>
                )}
              </fieldset>
            );
          })}
          {after && <Button onClick={() => page("")}>First page</Button>}
          {result.data?.next && <Button onClick={() => page(result.data!.next!)}>More hotels</Button>}
        </div>
      )}
    </section>
  );
}
function FinancePreview({ connection, period }: { connection: string; period: string }) {
  const [result, set] = useState<{
    total: number;
    lines: Array<{ description: string; totalPaise: number; taxablePaise: number }>;
  }>();
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">Preview invoice with an approved tax rule</summary>
      <p className="my-2">
        Finance preparation access required. This preview does not issue an invoice or collect payment.
      </p>
      <form
        className={fields}
        onSubmit={async (e) => {
          e.preventDefault();
          const values = Object.fromEntries(new FormData(e.currentTarget));
          lock(true);
          warn("");
          set(undefined);
          try {
            const r = await api.post(
              "/api/admin/business-finance/direct-preview",
              { connection, period, ...values },
              { headers: { "Idempotency-Key": crypto.randomUUID() } },
            );
            set(r.data);
          } catch {
            warn(
              "Check finance access, supply date, plan, approved inclusive platform rule and jurisdiction.",
            );
          } finally {
            lock(false);
          }
        }}
      >
        <Field name="rule" label="Approved supply key" />
        <Field name="supplyDay" label="Supply date" type="date" />
        <label>
          Place of supply code
          <input className={input} name="place" pattern="[0-9]{2}" required />
        </label>
        <label>
          Tax jurisdiction
          <select className={input} name="jurisdiction" required>
            <option value="">Choose jurisdiction</option>
            <option value="cgst_sgst">CGST + SGST</option>
            <option value="cgst_utgst">CGST + UTGST</option>
            <option value="igst">IGST</option>
          </select>
        </label>
        <Button disabled={busy}>Prepare preview</Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <div role="status" className="my-3 rounded bg-muted p-3">
          {result.lines.map((l) => (
            <p key={l.description}>
              {l.description} · Taxable {cash(l.taxablePaise)} · Tax {cash(l.totalPaise - l.taxablePaise)} ·
              Total {cash(l.totalPaise)}
            </p>
          ))}
          <strong>Total before adjustments {cash(result.total)}</strong>
        </div>
      )}
    </details>
  );
}
