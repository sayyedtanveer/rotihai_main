import { DocumentStorage } from "@/components/admin/DocumentStorage";
import { metrics, type Metric } from "@shared/operationsGuide";
import { useRegistration } from "@/lib/useRegistration";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { Link, useLocation, useSearch } from "wouter";
import { onboardingDecisionReasons as reasons, operationsPath, operationsSections, operationsTheme, type OperationsStatus } from "@/lib/businessOperations";
import { OnboardingReadiness, readinessQuery } from "@/components/admin/OnboardingReadiness";
import { PartnerMenuReview } from "@/components/admin/PartnerMenuReview";
import { ApplicationDraftStart } from "@/components/admin/ApplicationDraftStart";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { OnboardingAgreements } from "@/components/admin/OnboardingAgreements";
import api from "@/lib/apiClient";
import { AlertTriangle, ArrowLeft, ArrowRight, Bike, ChevronRight, ClipboardCheck, Store } from "lucide-react";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";

const endpoint = "/api/admin/business-operations/onboarding";
const statuses: Record<string, string> = {
  draft: "Draft", submitted: "Submitted", under_review: "Under review",
  needs_correction: "Needs correction", rejected: "Rejected",
};
const actions: Record<string, string> = {
  submit: "Submit for review", start_review: "Start review",
  request_correction: "Request correction", reject: "Reject application",
};


const queueFilters = {
  my_action: { title: "Pending My Action", empty: "No applications on this page need an action you can take." },
  independent: { title: "Pending Independent Approval", empty: "No applications on this page are awaiting an independent decision." },
  all: { title: "All Applications", empty: "No applications match these filters." },
  completed: { title: "Approved / Completed", empty: "No applications on this page are approved or completed." },
} as const;
type QueueFilter = keyof typeof queueFilters;
type QueueStatus = Exclude<QueueFilter, "all"> | "waiting";

type Draft = {
  id: string;
  chef_id: string | null;
  rider_id: string | null;
  rider_mode: string | null;
  state: string;
  approval_state?: string;
  subject_name?: string;
  updated_at: string; pending_since?: string;
  progress?: { assigned:string[]; method:string; owner:string; title:string; verified:number; total:number };
  business_type?: string;
  approvalQueue?: QueueStatus;
  approvalQueueLabel?: string;
  localQa?: boolean;
  qaPhase?: string;
  revision: number;
  requirements: string[];
};
type Event = { revision: number; to_state: string; reason: string | null; created_at: string };
type Detail = { case: Draft; history: Event[]; availableActions: string[] };
type Subject = { id: string; name: string; isActive: boolean; legacyOperational?: boolean };
type QueuePage = { cases: Draft[]; nextOffset?: number };

function queueHref(view: string, queue: QueueFilter, options: { caseId?: string; show?: string; start?: string } = {}) {
  const params = new URLSearchParams({ view, queue });
  if (options.caseId) params.set("case", options.caseId);
  if (options.show) params.set("show", options.show);
  if (options.start) params.set("start", options.start);
  return operationsPath + "?" + params;
}

function applicationStatus(item: Draft) {
  if (item.state === "rejected") return "Rejected";
  if (item.qaPhase === "local_qa_activate") return "Local QA completed";
  if (item.qaPhase === "local_qa_approve") return "QA approved";
  if (item.qaPhase === "local_qa_review") return "Awaiting independent QA approval";
  if (item.approval_state === "active") return "Active";
  if (item.approval_state === "approved") return "Approved";
  if (item.approval_state === "suspended") return "Suspended";
  return statuses[item.state] ?? "Application";
}

export default function AdminOnboardingDrafts() {
  const params = new URLSearchParams(useSearch());
  const page = operationsSections.find(item => item.id === params.get("view")) ?? operationsSections[0];
  const intent = params.get("start");
  const show = page.id === "compliance" ? params.get("show") : null;
  const legacyFilter = show === "activation" || show === "correction" ? show : undefined;
  const filter = params.get("queue");
  const queueFilter = filter && Object.hasOwn(queueFilters, filter) ? filter as QueueFilter : "all";
  return <OnboardingWorkspace key={page.id + params.get("metric") + intent + params.get("case")} section={page} intent={intent} caseId={params.get("case")}
    queueFilter={queueFilter} legacyFilter={legacyFilter} />;
}

function OnboardingWorkspace({ section, intent, caseId, queueFilter, legacyFilter }: {
  section: typeof operationsSections[number]; intent: string | null; caseId: string | null;
  queueFilter: QueueFilter; legacyFilter?: "activation" | "correction";
}) {
  const searchParams = new URLSearchParams(useSearch());
  const filterName = searchParams.get("metric");
  const inbox = section.id==="compliance" && !legacyFilter && !filterName && !searchParams.has("queue");
  const metric = filterName && Object.hasOwn(metrics,filterName) ? filterName as Metric : undefined;
  const registrationOptions = useRegistration();
  const queries = useQueryClient();
  const { data: session } = useVerifiedAdminSession();
  const can = (key: string) => !!session && (!session.managed || session.permissions?.includes(key) === true);
  const [, navigate] = useLocation();
  const kind = section.kind || "partner";
  const [subjectId, setSubjectId] = useState("");
  const [mode, setMode] = useState("bicycle");
  const selected = caseId && /^[0-9a-f-]{36}$/i.test(caseId) ? caseId : undefined;
  const [search, setSearch] = useState("");
  const [pageOffsets, setPageOffsets] = useState([0]);
  const pageOffset = pageOffsets.at(-1) ?? 0;
  const [order, setOrder] = useState("newest");
  const [reason, setReason] = useState("");
  const attemptedAction = useRef<{ key: string; id: string } | undefined>(undefined);
  const subjectEndpoint = kind === "partner" ? "/api/admin/chefs" : "/api/admin/delivery-personnel";

  const status = useQuery({ queryKey: ["/api/admin/business-operations/status"], retry: false,
    queryFn: async () => (await api.get<OperationsStatus>("/api/admin/business-operations/status")).data });
  const dashboard = useQuery({
    queryKey:[endpoint,"counts",session?.id],retry:false, staleTime:30000,
    enabled:status.data?.readiness === true && section.id==="overview" && can("onboarding.view"),
    queryFn: async ({signal})=>{
      const totals: Partial<Record<Metric,number>> = {};
      let offset:number|undefined=0;
      while(offset!==undefined) {
        const result: {counts:Partial<Record<Metric,number>>;nextOffset?:number} =
          (await api.get(endpoint+"?guided=counts&approvalQueue=all&offset="+offset,{signal})).data;
        for(const key of Object.keys(metrics) as Metric[]) totals[key]=(totals[key]??0)+(result.counts[key]??0);
        offset=result.nextOffset;
      }
      return totals;
    },
  });
  const creationSection = section.id === "partners" || section.id === "riders";
  const showStarter = creationSection && can("onboarding.create") && (intent!=="invite" || status.data?.grants?.includes("invite")) && (intent === "add" || intent === "invite") && status.data?.newSubjectWrites === true;
  const showQueue = !showStarter && !(creationSection && intent==="choose" && status.data?.draftWrites) && can("onboarding.view") && section.id !== "agreements" && section.id !== "overview";
  const suffix = metric ? "&metric="+metric : "";
  const sectionPath = inbox ? operationsPath+"?view=compliance" : queueHref(section.id, queueFilter, { show: legacyFilter })+suffix;
  const casePath = (id: string, view: string = section.id) => inbox && view===section.id ? sectionPath+"&case="+id : queueHref(view, queueFilter, { caseId: id, show: view === section.id ? legacyFilter : undefined }) + suffix + (intent==="invite" ? "&invite=1" : "");
  const openCase = (id: string) => navigate(casePath(id)+(intent==="add"?"&step=1":""));
  const refreshApplications = () => {
    void queries.invalidateQueries({ queryKey: [endpoint] });
    void queries.invalidateQueries({ queryKey: ["/api/admin/business-operations/dashboard"] });
  };
  const subjects = useQuery({
    enabled: creationSection && status.data?.draftWrites === true && can(kind === "partner" ? "partners.view" : "riders.view"),
    queryKey: [subjectEndpoint],
    queryFn: async () => (await api.get<Subject[]>(subjectEndpoint)).data,
  });
  const queue = useQuery({
    queryKey: [endpoint, section.id, queueFilter, legacyFilter, inbox, search, order, metric, pageOffset, session?.id],
    enabled: status.data?.queue === true && showQueue && !selected,
    refetchInterval: 30_000,
    queryFn: async ({signal}) => {
      const params = new URLSearchParams({ approvalQueue: queueFilter, search: search.trim(), order, offset: String(pageOffset) });
      params.set("guided","queue");
      if(metric) params.set("metric",metric);
      else if(inbox) params.set("tab","awaiting_review");
      if (legacyFilter) params.set("tab", legacyFilter);
      if (section.kind) params.set("kind", section.kind);
      // A server page can contain only nonmatching candidates. Never show a false empty state.
      for (;;) {
        const result: QueuePage = (await api.get<QueuePage>(endpoint+"?"+params,{signal})).data;
        if(result.cases.length || result.nextOffset===undefined) return result;
        params.set("offset",String(result.nextOffset));
      }
    },
    retry: false,
  });
  // Start readiness alongside case details rather than waiting for the detail panel to mount.
  useQuery({ ...readinessQuery(endpoint,selected ?? ""), enabled: !!selected && can("onboarding.view") && status.data?.readiness === true });
  const detail = useQuery({
    queryKey: [endpoint, selected],
    enabled: !!selected && can("onboarding.view"),
    queryFn: async () => (await api.get<Detail>(endpoint + "/" + selected)).data,
  });
  const existing = useQuery({
    queryKey: [endpoint, "open-profile", kind, subjectId, session?.id],
    enabled: !!subjectId && !selected && can("onboarding.view") && status.data?.queue === true,
    retry: false,
    staleTime: 0,
    queryFn: async ({signal}) => {
      const params = new URLSearchParams({kind, openSubjectId: subjectId});
      const {data} = await api.get<QueuePage>(endpoint + "?" + params, {signal});
      return data.cases.find(row => row.state !== "rejected" &&
        (kind === "rider" ? row.rider_id : row.chef_id) === subjectId) ?? null;
    },
  });
  const create = useMutation({
    onError: (error) => {
      if ((error as {response?: {status?: number}})?.response?.status === 409) {
        void existing.refetch();
        refreshApplications();
      }
    },
    mutationFn: async () => (await api.post<{ case: Draft }>(endpoint,
      kind === "rider" ? { kind, subjectId, mode } : { kind, subjectId })).data,
    onSuccess: ({ case: created }) => {
      openCase(created.id);
      setSubjectId("");
      setReason("");
      refreshApplications();
    },
  });
  const checking = !!subjectId && can("onboarding.view") && (existing.isPending || existing.isFetching);
  const canCreate = !!subjectId && !checking && !existing.data && !existing.isError && !create.isPending && !queue.isError;
  const transition = useMutation({
    mutationFn: ({ record, action }: { record: Draft; action: string }) => {
      const actionReason = ["request_correction", "reject"].includes(action) ? reason : undefined;
      const key = JSON.stringify([record.id, record.revision, action, actionReason]);
      if (attemptedAction.current?.key !== key) attemptedAction.current = { key, id: crypto.randomUUID() };
      return api.post(endpoint + "/" + record.id + "/actions", {
        revision: record.revision, action, reason: actionReason, operationId: attemptedAction.current.id,
      });
    },
    onSuccess: () => {
      attemptedAction.current = undefined;
      setReason("");
      refreshApplications();
    },
    onError: () => { void detail.refetch(); },
  });
  const record = detail.data?.case;
  const availableActions = detail.data?.availableActions.filter(action =>
    !status.data?.readiness || (action !== "request_correction" && action !== "reject")) ?? [];
  const needsReason = availableActions.some(action => action === "request_correction" || action === "reject");
  const label = kind === "partner" ? "Partner" : "Rider";
  const descriptions = {
    overview: "Start an application, see who needs a review, and follow each Partner or Rider through activation.",
    partners: "Start a kitchen application or reopen a saved draft. Invite the applicant when you’re ready for them to submit details.",
    riders: "Choose how the Rider will deliver, then guide them from document review to activation.",
    compliance: "Open submitted applications to review the latest evidence and request any corrections.",
    agreements: "Manage the terms that Partner and Rider applicants review during onboarding.",
    "partner-readiness": "Check evidence, acceptance and independent approval before a Partner goes live.",
    "rider-readiness": "Check eligibility and approval. Activated Riders start offline.",
  };


  return (
    <AdminLayout>
      <div className={`mx-auto w-full max-w-screen-2xl space-y-6 p-4 sm:p-6 lg:px-8 ${operationsTheme}`}>
        <header className="space-y-4">
          <div className="rounded-2xl border bg-gradient-to-br from-orange-100 to-card px-5 py-6 dark:from-orange-950 sm:px-8 sm:py-8">
            <p className="mb-2 text-sm font-semibold text-orange-900 dark:text-orange-200">Business Operations</p>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{legacyFilter === "activation" ? "Awaiting activation" : legacyFilter === "correction" ? "Corrections requested" : section.label}</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground sm:text-base">{descriptions[section.id]}</p>
          </div>
          <nav className="flex flex-wrap gap-2" aria-label="Business Operations">
            {operationsSections.slice(0,5).filter(item => can(item.id === "agreements" ? "agreements.view" : "onboarding.view")).map(item => <Link key={item.id} href={item.id==="compliance"?operationsPath+"?view=compliance":queueHref(item.id, "all")}
              aria-current={item.id === section.id ? "page" : undefined}
              className={item.id === section.id ? "rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground" : "rounded-md border px-3 py-2 text-sm hover:bg-muted"}>
              {item.label}
            </Link>)}
          </nav>
        </header>
        {section.id === "overview" && can("onboarding.view") && <>
          <div className="grid gap-5 lg:grid-cols-2">
            {(["Partner","Rider"] as const).map(name=>{
              const partner=name==="Partner", Icon=partner ? Store : Bike;
              const href=operationsPath+"?view="+name.toLowerCase()+"s";
              return <article key={name} className="flex flex-col gap-4 rounded-2xl border bg-card p-6 shadow-sm">
                <div className="flex items-center justify-between text-primary"><Icon size={32}/><span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold">{partner?9:8} steps</span></div>
                <h2 className="text-xl font-bold">Start {name} Onboarding</h2>
                <p>{partner?"For home chefs, hotels and restaurants. Gather the owner’s contact, kitchen address, pickup pin and menu.":"For delivery riders. Gather their mobile, emergency contact, travel mode and delivery area."}</p>
                <p className="grow text-sm text-muted-foreground">{partner?"Have identity, bank, food registration and applicable tax records ready.":"Have identity, age and bank evidence ready. Motor vehicles require additional documents."}</p>
                <div className="flex flex-wrap gap-2">{can("onboarding.create") && status.data?.draftWrites && <Button asChild><Link href={href+"&start=choose"}>Start new application</Link></Button>}
                  <Button variant="outline" asChild><Link href={href}>Resume application</Link></Button></div>
              </article>;
            })}
          </div>
          {status.data?.readiness && can("onboarding.view") && <section aria-label="Applications and approvals">
            <h2 className="text-xl font-bold">Where work is waiting</h2>
            <p className="mb-4 text-sm text-muted-foreground">Select a count to open its queue. An application can need several actions.</p>
            {dashboard.isError ? <button role="alert" onClick={()=>void dashboard.refetch()}>Counts unavailable · Retry</button> :
            dashboard.isPending ? <p role="status">Checking applications…</p> :
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {(Object.keys(metrics) as Metric[]).map(key=><Link key={key} href={operationsPath+"?view=compliance&metric="+key}
                className="rounded-xl border bg-card p-4 hover:border-primary">
                <span className="flex items-center justify-between text-2xl font-bold tabular-nums text-primary">{dashboard.data[key]}<ChevronRight size={16}/></span>
                <span className="text-sm">{metrics[key]}</span>
              </Link>)}
            </div>}
          </section>}
          {session?.role==="super_admin" && <DocumentStorage endpoint={endpoint}/>}
        </>}
        {status.isPending && <p role="status">Checking Business Operations availability…</p>}
        {status.isError && <div role="alert" className="rounded-lg border p-4">The operations backend is unavailable. <Button type="button" variant="outline" onClick={() => void status.refetch()}>Retry</Button></div>}
        {status.data && !status.data.queue && <p role="alert" className="rounded-lg border p-4">Onboarding is unavailable. Apply the reviewed Business Operations schema before opening the queue.</p>}
        {section.id !== "agreements" && status.data?.queue && !status.data.draftWrites && !status.data.reviewWrites && <div className="flex gap-3 rounded-xl border bg-card p-4">
          <AlertTriangle aria-hidden="true" className="size-5 shrink-0" /><div><p className="font-semibold">The application queue is read-only.</p>
          <ul className="mt-1 space-y-1 text-sm text-muted-foreground">{(status.data.draftBlockers ?? ["Draft changes require an enabled development or test pilot."]).map(reason => <li key={reason}>{reason}</li>)}</ul></div>
        </div>}
        {section.id !== "agreements" && status.data?.queue && !status.data.reviewWrites && <div className="rounded-xl border bg-card p-4">
          <p className="font-semibold">Invitations and reviews are unavailable.</p>
          <ul className="mt-1 space-y-1 text-sm text-muted-foreground">{(status.data.reviewBlockers ?? ["Readiness and agreements require the secured onboarding pilot."]).map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>}
        {creationSection && !selected && !showStarter && can("onboarding.create") && status.data?.newSubjectWrites && <div className="grid gap-3 sm:grid-cols-2">
          <Link className="rounded-xl border bg-card p-5 hover:border-primary" href={sectionPath+"&start=add"}><strong>Admin fills in the details →</strong><p className="mt-2 text-sm">Add details and documents with permission. The {label} verifies their mobile, accepts the agreement and submits.</p></Link>
          {status.data.reviewWrites && status.data.grants?.includes("invite") && <Link className="rounded-xl border bg-card p-5 hover:border-primary" href={sectionPath+"&start=invite"}><strong>{label} fills in the details →</strong><p className="mt-2 text-sm">Save basic details and share a private link. The {label} uploads documents and submits.</p></Link>}
        </div>}
        {creationSection && intent && status.data?.draftWrites && !status.data.newSubjectWrites &&
          <p role="alert">Creating a new record requires the onboarding markers from 02_PARTNER_ONBOARDING.sql and 03_RIDER_ONBOARDING.sql.</p>}
        {creationSection && intent && <Link className="inline-block text-sm font-medium underline" href={sectionPath}>Back to saved applications</Link>}
        {showStarter && <ApplicationDraftStart kind={kind} endpoint={endpoint} invite={intent === "invite"}
          onCreated={id => {
            void queries.invalidateQueries({ queryKey: [subjectEndpoint] });
            void queries.invalidateQueries({ queryKey: ["/api/admin", kind === "partner" ? "chefs" : "delivery-personnel"] });
            openCase(id);
            refreshApplications();
          }} />}
        {section.id === "agreements" && status.data?.readiness && can("agreements.view") && <OnboardingAgreements />}
        {creationSection && !selected && !showStarter && can("onboarding.create") && can(kind==="partner"?"partners.view":"riders.view") && status.data?.draftWrites && <form className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          onSubmit={event => { event.preventDefault(); if (canCreate) create.mutate(); }}>
          <label className="grid gap-1 text-sm">
            Already listed? Choose a name
            <select required className="h-10 rounded-md border bg-background px-2" value={subjectId}
              disabled={subjects.isPending || subjects.isError || create.isPending} onChange={event => { create.reset(); setSubjectId(event.target.value); }}>
              <option value="">Select an existing profile</option>
              {subjects.data?.filter(item => item.isActive === false || (kind==="partner" && item.legacyOperational)).map(item =>
                <option key={item.id} value={item.id}>{item.name}{kind==="partner" && item.legacyOperational ? " · Active · Complete onboarding" : ""}</option>)}
            </select>
            {kind==="partner" && subjects.data?.some(item=>item.id===subjectId && item.legacyOperational) &&
              <span className="text-muted-foreground">This Partner stays active while you collect documents. Existing hours and order checks still apply.</span>}
          </label>
          {kind === "rider" && !existing.data && <label className="grid gap-1 text-sm">
            Delivery mode
            <select className="h-10 rounded-md border bg-background px-2" value={mode}
              onChange={event => setMode(event.target.value)}>
              <option value="bicycle">Bicycle</option><option value="walking">Walking</option>
              <option value="motor_vehicle">Motor vehicle</option>
            </select>
          </label>}
          {existing.data ? <div className="col-span-full flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3">
            <div role="status">
              <p className="font-medium">{existing.data.subject_name} · {applicationStatus(existing.data)}</p>
              {!create.isError && <p className="text-sm">An open application already exists for this record.</p>}
            </div>
            <Button asChild><Link href={queueHref(section.id,"all",{caseId:existing.data.id})}>Open existing application</Link></Button>
            {status.data.reviewWrites && status.data.grants?.includes("invite") && ["draft","needs_correction"].includes(existing.data.state) &&
              <Button variant="outline" asChild><Link href={queueHref(section.id,"all",{caseId:existing.data.id})+"&invite=1"}>Invite {label}</Link></Button>}
          </div> : existing.isError ? <div className="col-span-full">
            <p role="alert">{hybridPolicyError(existing.error, "Could not check this profile for an open application.")}</p>
            <Button type="button" variant="outline" onClick={()=>void existing.refetch()}>Retry lookup</Button>
          </div> : <Button type="submit" disabled={!canCreate}>{checking ? "Checking applications…" : create.isPending ? "Creating draft…" : "Create draft"}</Button>}
          {subjects.isError && <p role="alert" className="text-sm text-destructive">Records could not be loaded.</p>}
          {create.isError && <p role="alert" className="col-span-full text-sm text-destructive">{hybridPolicyError(create.error, "Could not create this application.")}</p>}
        </form>}


        {status.data?.queue && showQueue && !selected && <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-label="Application work queue">
          <h2 className="text-xl font-semibold">{metric ? metrics[metric] : inbox ? "Submitted and under review" : "Application work queue"}</h2>{metric && <Link className="text-sm underline" href={operationsPath+"?view=compliance"}>Clear filter</Link>}
          <nav className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Filter application work">
            {Object.entries(queueFilters).map(([filter, item]) => {
              const active = queueFilter === filter && !inbox && !metric && !legacyFilter;
              return <Button key={filter} asChild variant={active ? "default" : "outline"} className="h-auto min-h-10 justify-start whitespace-normal text-left">
                <Link href={queueHref(section.id, filter as QueueFilter)} aria-current={active ? "page" : undefined} onClick={() => { setPageOffsets([0]); setSearch(""); create.reset(); }}>{item.title}</Link>
              </Button>;
            })}
          </nav>
          <div className="flex flex-wrap items-end gap-3 border-b py-4">
            <label className="grid min-w-0 flex-1 basis-full gap-1 text-sm sm:min-w-[16rem] sm:basis-auto">Find an application
              <input className="h-10 min-w-0 rounded-md border bg-background px-2" maxLength={100} value={search}
                onChange={event => { setSearch(event.target.value); setPageOffsets([0]); }} placeholder="Name, mobile or application ID" />
            </label>
            <label className="grid gap-1 text-sm">Sort by
              <select className="h-10 rounded-md border bg-background px-2" value={order} onChange={event => { setOrder(event.target.value); setPageOffsets([0]); }}>
                <option value="newest">Recently updated</option><option value="oldest">Oldest update</option>
              </select>
            </label>
          </div>
          {(queue.isPending || (queue.isFetching && !queue.data?.cases.length)) && <p role="status" className="pt-4">Loading applications…</p>}
          {queue.isError && <div className="flex flex-wrap items-center gap-3 pt-4">
            <p role="alert">{hybridPolicyError(queue.error, "Applications could not be loaded.")}</p>
            <Button variant="outline" onClick={() => void queue.refetch()}>Retry</Button>
          </div>}
          {!queue.isError && !queue.isFetching && queue.data?.cases.length === 0 && <div className="py-5 text-sm text-muted-foreground">
            <p>{queueFilters[queueFilter].empty}</p>
            {(search || queueFilter !== "all" || metric || legacyFilter || inbox) && <Link className="mt-2 inline-block font-medium underline" href={queueHref(section.id,"all")} onClick={()=>{setSearch(""); setPageOffsets([0]);}}>Show all applications</Link>}
          </div>}
          {!!queue.data?.cases.length && <ul className="divide-y" aria-label="Matching applications">
            {queue.data.cases.map(item => <li key={item.id} className="grid gap-2 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] lg:items-center lg:gap-4">
              <div className="min-w-0">
                <p className="break-words font-medium">{item.subject_name || item.rider_id || item.chef_id}</p>
                <p className="text-sm text-muted-foreground">{item.rider_id ? "Rider" : "Partner"}
                   · {item.progress?.method}
                  {item.localQa && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-200">Local QA</span>}</p>
              </div>
              <div className="min-w-0 text-sm">
                <p className="break-all text-xs text-muted-foreground">{item.id}</p>
                <p className="font-medium">{applicationStatus(item)}</p>
                {item.progress && <p>{item.progress.title} · {item.progress.verified}/{item.progress.total} verified · {item.progress.owner}</p>}
                {!!item.progress?.assigned.length && <p className="text-xs">Assigned role · {item.progress.assigned.join(", ")}</p>}
                <p className="text-xs text-muted-foreground">Updated {new Date(item.updated_at).toLocaleString("en-IN")}</p>
                {item.pending_since && item.state!=="rejected" && item.approval_state==="pending" &&
                  <p className="text-xs text-muted-foreground">In this status for {Math.max(0,Math.floor((Date.now()-Date.parse(item.pending_since))/3600000))} hours</p>}
                {item.approvalQueueLabel && item.approvalQueueLabel !== applicationStatus(item) && <p className="mt-1 break-words text-muted-foreground">{item.approvalQueueLabel}</p>}
              </div>
              <Button asChild size="sm" variant="outline" className="justify-self-start sm:justify-self-end">
                <Link href={casePath(item.id)} onClick={() => { setReason(""); transition.reset(); }}>
                  {item.state==="draft"?"Continue onboarding":item.approval_state==="active"?"View profile":item.state==="under_review"?"Review application":"Open application"} <span className="sr-only">for {item.subject_name || item.id}</span><ChevronRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
            </li>)}
          </ul>}
          {(pageOffsets.length > 1 || queue.data?.nextOffset !== undefined) && <nav aria-label="Application result pages" className="flex flex-wrap gap-2 border-t pt-4">
            <Button type="button" size="sm" variant="outline" disabled={pageOffsets.length === 1 || queue.isPending}
              onClick={() => setPageOffsets(pages => pages.slice(0, -1))}><ArrowLeft aria-hidden="true" className="size-4" /> Previous</Button>
            <Button type="button" size="sm" variant="outline" disabled={queue.data?.nextOffset === undefined || queue.isPending}
              onClick={() => { const next = queue.data?.nextOffset; if (next !== undefined) setPageOffsets(pages => [...pages, next]); }}>
              Next <ArrowRight aria-hidden="true" className="size-4" />
            </Button>
          </nav>}
        </section>}

        {selected && <Button asChild variant="outline"><Link href={sectionPath}>Back to applications</Link></Button>}
        {record && <section className="rounded-xl border bg-card p-5" aria-label="Selected application">
          <h2 className="text-xl font-semibold">{record.subject_name ?? "Application"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{applicationStatus(record)}</p>
          <p className="mt-1 break-all text-xs text-muted-foreground">Application {record.id} · Updated {new Date(record.updated_at).toLocaleString("en-IN")}</p>
          {record.business_type === "restaurant" && record.chef_id && can("delivery.view") && <Link className="mt-2 inline-block text-sm font-medium underline"
            href={`/admin/delivery-settings?view=hotel&hotel=${encodeURIComponent(record.chef_id)}`}>Configure Hotel delivery and agreement</Link>}
          {record.chef_id && <div className="mt-3 flex flex-wrap gap-3 text-sm">
            {can("partners.view") && <Link className="underline" href={`/admin/chefs?chef=${encodeURIComponent(record.chef_id)}`}>Prepare kitchen profile</Link>}
            {can("catalog.view") && <Link className="underline" href="/admin/products">Prepare the menu</Link>}
            {can("partners.view") && <Link className="underline" href={`/admin/partners?chef=${encodeURIComponent(record.chef_id)}`}>Set up Partner sign-in</Link>}
          </div>}
        </section>}
        {selected && record && status.data?.readiness &&
          <OnboardingReadiness exitPath={sectionPath} category={record.rider_mode || record.business_type} endpoint={endpoint} id={selected} writable={status.data.reviewWrites} canManageAccess={session?.role === "super_admin"}
            grants={status.data.grants} retention={status.data.retentionWrites} key={selected} />}
        {selected && record?.chef_id && !record.localQa && status.data?.reviewWrites && (session?.managed ? can("onboarding.moderate") : status.data.grants?.includes("approve")) &&
          (registrationOptions.managed || registrationOptions.partner) &&
          <PartnerMenuReview route={endpoint + "/" + selected} key={selected + "-menu"} />}
        {selected && detail.isPending && <p role="status">Loading application…</p>}
        {detail.isError && <p role="alert">Application could not be loaded.</p>}
        {record && detail.data && <section className="grid gap-4 rounded-lg border bg-card p-4 md:grid-cols-2"
          id="onboarding-application-actions" aria-label="Application detail">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold">{applicationStatus(record)}</h2>
            <details><summary className="cursor-pointer font-medium">All requirements</summary>
            <ul className="list-disc pl-5 text-sm">{record.requirements.map(requirement =>
              <li className="capitalize" key={requirement}>{requirement.replaceAll("_", " ")}</li>)}</ul></details>
          </div>
          <div className="space-y-2">
            <h3 className="font-medium">Review history</h3>
            <ol className="space-y-1 text-sm">{detail.data.history.map(item => <li key={item.revision}>
              {statuses[item.to_state]}{item.reason && " · " + reasons[item.reason]}
              {" · "}<time dateTime={item.created_at}>
                {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })
                  .format(new Date(item.created_at))}
              </time>
            </li>)}</ol>
            {needsReason && <label className="grid gap-1 text-sm">
              Review reason
              <select className="h-10 rounded-md border bg-background px-2" value={reason}
                onChange={event => setReason(event.target.value)}>
                <option value="">Select a reason</option>
                {Object.entries(reasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
            <div className="flex flex-wrap gap-2 pt-2">
              {availableActions.map(action => <Button key={action} size="sm"
                variant={action === "reject" ? "outline" : "default"}
                disabled={transition.isPending || (["request_correction", "reject"].includes(action) && !reason)}
                onClick={() => {
                  if (["request_correction", "reject"].includes(action) && !window.confirm(`${actions[action]} for this application?`)) return;
                  transition.mutate({ record, action });
                }}>{actions[action]}</Button>)}
            </div>
            {transition.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(transition.error, "The decision could not be saved.")}</p>}
          </div>
        </section>}
      </div>
    </AdminLayout>
  );
}
