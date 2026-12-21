import { useLocation, useSearch } from "wouter";
import type { guide } from "@shared/operationsGuide";
import { protectedProof } from "@shared/onboardingFields";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
const ClearedPdf=lazy(()=>import("./ClearedPdf"));
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import api from "@/lib/apiClient";
import { getApiUrl } from "@/lib/apiBase";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";
import { OnboardingApprovalJourney, type ApprovalJourneyData } from "./OnboardingApprovalJourney";
import { AdminAssistedIntake } from "./AdminAssistedIntake";

type Step = {
  requirement: string; status: string; revision: number | null;
  evidenceId: string | null; evidenceState: string | null; evidenceMedia?: string | null; reviewer: string | null; reviewerName?: string | null;
};
type Readiness = { billingProfile?:string; decisionFingerprint?: string; qaOtpUntil?: number; needsTestPhone?: boolean; guide: ReturnType<typeof guide>; ready: boolean; state: string; approvalState: string; steps: Step[];
  assistedIntake?: { active: boolean; canRequestChange?: boolean; canEdit: boolean };
  revision?: number; approvalJourney?: ApprovalJourneyData;
  agreement?: {terms:string; version: number; content_digest: string}; acceptedAt?: string | null;
  activationBlockers?: string[];
  reviewNotes?: Record<string, string>;
  localQa?: { writable: boolean; missing: string[]; next?: string;
    decisions: { action: string; actor: string; at: string; reference: string; agreementId: string }[] };
  timeline?: {id: string; action: string; actor_id: string; actor?: string; created_at: string}[] };
const label = (key: string) => key.replaceAll("_", " ");
const evidenceExtensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const field = "rounded-md border bg-background px-3 py-2";

function QaInvitationOtp({ route, until, needsPhone }: { route: string; until: number; needsPhone?: boolean }) {
  const [testPhone, setPhone] = useState("");
  const [grant, setGrant] = useState<{expires: number; code?: string}>({expires: until});
  const [now, setNow] = useState(Date.now);
  const active = grant.expires > now;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const update = useMutation({
    retry: false, gcTime: 0,
    mutationFn: async (enabled: boolean) => {
      const {data} = await api.post(route + "/qa-invitation-otp", {enabled, ...(enabled && needsPhone ? {testPhone} : {})});
      setGrant(data);
      setNow(Date.now());
    }
  });
  return <section className="rounded-lg border border-amber-400 p-3 text-sm space-y-2">
    <strong>QA test OTP · {active ? "ON" : "OFF"}</strong>
    <p>Only for this test application. Turn on before requesting a code in the invitation. No SMS is sent in test mode. Expires after five minutes or one successful verification.</p>
    {needsPhone && !active && <label className="grid gap-1">QA test mobile
      <input className="rounded-md border bg-background p-2" type="tel" maxLength={10} value={testPhone}
        onChange={e=>setPhone(e.target.value.replace(/\D/g,""))} placeholder="10-digit test number"/>
      <span>This Partner has no valid mobile. This number stays on the test application only. The account is unchanged.</span>
    </label>}
    {active && grant.code && <div role="status">Test code <strong className="tracking-widest">{grant.code}</strong> · {Math.ceil((grant.expires-now)/1000)}s left</div>}
    {active && !grant.code && <p>Turn off and on again for a new code.</p>}
    <Button type="button" variant="outline" disabled={update.isPending || (!active && needsPhone && !/^[6-9]\d{9}$/.test(testPhone))} onClick={()=>update.mutate(!active)}>
      {active ? "Turn off test OTP" : "Turn on test OTP"}
    </Button>
    {update.isError && <p role="alert">{(update.error as any)?.response?.data?.message || "Refresh to check the test setting."}</p>}
  </section>;
}

export function readinessQuery(endpoint:string, id:string) {
  return {queryKey:[endpoint,id,"readiness"],retry:false,staleTime:10_000,
    queryFn:async()=> (await api.get<Readiness>(endpoint+"/"+id+"/readiness")).data};
}

export function OnboardingReadiness({ category, exitPath, endpoint, id, writable, grants, retention, canManageAccess }: {
  category?: string | null; exitPath: string; endpoint: string; id: string; writable: boolean; grants?: string[]; retention?: boolean; canManageAccess?: boolean;
}) {
  const [path, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const [dirty,setDirty] = useState(false);
  const [saving,setSaving] = useState(false);
  const [formVisit, setFormVisit] = useState(0);
  const [opened,setOpened] = useState<number>();
  const queries = useQueryClient();
  const allowed = (permission: string) => writable && grants?.includes(permission)===true;
  const route = endpoint + "/" + id;
  const [selected, setSelected] = useState("");
  const sectionView = useRef(0);
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState("verified");
  const [provenance, setProvenance] = useState("official_record");
  const [digest, setDigest] = useState("");
  const [reviewRef,setReviewRef] = useState<{key:string; hash:string; url?:string}>();
  const [rendered,setRendered] = useState<string>();
  const [hashing, setHashing] = useState(false);
  const [bank, setBank] = useState({ beneficiary: "", account: "", ifsc: "" });
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<string>();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const [message, setMessage] = useState("");
  const [retentionReference, setRetentionReference] = useState("");
  const [viewedRevision,setViewedRevision]=useState<number>();
  const [snapshot, setSnapshot] = useState<Record<string, unknown>>();
  const view = useQuery(readinessQuery(endpoint,id));
  const [showDocuments,setShowDocuments]=useState(false);
  const [pdf,setPdf]=useState(false);
  const history=useQuery({queryKey:[endpoint,id,"evidence-history"],enabled:showDocuments && allowed("read_evidence"),retry:false,
    queryFn:async()=> (await api.get<{id:string;requirement:string;revision:number;state:string;media_type:string}[]>(route+"/evidence-history")).data});
  const command = useMutation({
    mutationFn: async (input: { suffix: string; body?: unknown }) =>
      (await api.post<{ token?: string; reference?: string; decisionReference?: string }>(route + input.suffix, input.body)).data,
    onSuccess: async (result, input) => {
      if (input.suffix === "/review") setNote("");
      if (input.suffix === "/review" || input.suffix.startsWith("/evidence/")) setDigest("");
      if (result.token) {
        setToken(result.token);
        requestAnimationFrame(() => document.getElementById("share-invitation")?.scrollIntoView({block:"center"}));
      }
      setBank({ beneficiary: "", account: "", ifsc: "" });
      if (result.token) setMessage("Invitation created.");
      else {
        const reference = result.decisionReference ?? result.reference;
        setMessage(reference ? `Decision recorded. Reference ${reference}.` : "Action recorded.");
      }
      await queries.invalidateQueries({ queryKey: [endpoint] });
      void queries.invalidateQueries({ queryKey: ["/api/admin/business-operations/dashboard"] });
    },
  });
  const selectedStep = view.data?.steps.find(step => step.requirement === selected);
  const referenceKey = JSON.stringify([id,selected,selectedStep?.revision,selectedStep?.evidenceId,selectedStep?.evidenceState]);
  const automatic = allowed("read_evidence") && (selectedStep?.evidenceState === "clean" || !selectedStep?.evidenceId);
  const readyHash = reviewRef?.key === referenceKey && (!selectedStep?.evidenceId || (rendered && rendered===reviewRef.url)) ? reviewRef.hash : undefined;
  const validDigest = /^[0-9a-f]{64}$/.test(digest);
  const evidenceExtension = evidenceExtensions[selectedStep?.evidenceMedia ?? ""];
  const completed = view.data?.steps.filter(step => step.status === "verified").length ?? 0;

  const evidence = async (showPreview = false, step = selectedStep, bind = false) => {
    if (!step?.evidenceId) return;
    const requestedView = showPreview ? ++sectionView.current : sectionView.current;
    if (showPreview) { setReviewRef(undefined); setRendered(undefined); setPreview(undefined); setMessage(""); }
    if (bind) setHashing(true);
    try {
      const response = await fetch(getApiUrl(route + "/evidence/" + step.evidenceId + (showPreview ? "?preview=1" : "")), {
        cache: "no-store", headers: { Authorization: "Bearer " + localStorage.getItem("adminToken") },
      });
      if (!response.ok) throw new Error((await response.json()).message || "Evidence unavailable.");
      const blob = await response.blob();
      if (requestedView !== sectionView.current) return;
      if (showPreview && !["image/png", "image/jpeg","application/pdf"].includes(blob.type)) throw new Error("Choose a cleared PDF, JPG or PNG for preview.");
      const hash = bind ? await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()) : undefined;
      if (requestedView !== sectionView.current) return;
      const url = URL.createObjectURL(blob);
      if (hash) setReviewRef({key:referenceKey,url,hash:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")});
      if (showPreview) { requestAnimationFrame(()=>document.getElementById("approved-preview")?.scrollIntoView({block:"center"}));setPdf(blob.type==="application/pdf");setPreview(url); return; }
      const download = document.createElement("a");
      download.href = url;
      download.download = step.requirement.replaceAll("_", "-") + "-r" + step.revision + "." +
        (evidenceExtensions[step.evidenceMedia ?? ""] ?? evidenceExtensions[blob.type] ?? "bin");
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (requestedView === sectionView.current) setMessage(error instanceof Error ? error.message : "Evidence unavailable.");
    } finally { if (bind) setHashing(false); }
  };

  const unsaved = dirty || !!note.trim() || !!bank.account;
  useEffect(()=>{
    if(!unsaved && !saving) return;
    function warn(event:BeforeUnloadEvent){event.preventDefault();event.returnValue="";}
    function leave(event:MouseEvent){
      if(event.target instanceof Element && event.target.closest("a[href]") && (saving || !confirm("Leave and discard unsaved changes?"))){
        event.preventDefault();event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload",warn);
    document.addEventListener("click",leave,true);
    return ()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",leave,true);};
  },[unsaved,saving]);
  useEffect(()=>{
    if(view.data?.guide && opened===undefined) setOpened(view.data.guide.current);
  },[view.data,opened]);
  if (view.isPending) return <p role="status">Loading readiness…</p>;
  if (view.isError) return <p role="alert">Readiness is unavailable. <button onClick={()=>void view.refetch()}>Retry</button></p>;
  const passport = view.data;
  const approvalJourney = <OnboardingApprovalJourney
    fingerprint={passport.decisionFingerprint} journey={passport.approvalJourney} state={passport.state} approvalState={passport.approvalState} revision={passport.revision}
    qa={passport.localQa} canSuspend={allowed("approve") && ["active", "approved"].includes(passport.approvalState)}
    canManageAccess={canManageAccess} pending={command.isPending} submit={command.mutateAsync} />;
  if (passport.localQa) {
    const qa = passport.localQa;
    const identity = passport.steps.find(step => step.requirement === "legal_identity");
    return <div className="min-w-0 space-y-3">
      {approvalJourney}
      <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5" aria-label="Local QA readiness">
        <h3 className="font-semibold">Local QA readiness</h3>
        {passport.agreement
          ? <p className="text-sm">Agreement version {passport.agreement.version} · {passport.acceptedAt
            ? "Accepted " + new Date(passport.acceptedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
            : "Acceptance pending"}</p>
          : <p className="text-sm">Waiting for an effective onboarding agreement before applicant acceptance can continue.</p>}
        {!!qa.missing.length && <p className="text-sm text-muted-foreground">Remaining application steps · {qa.missing.map(label).join(", ")}</p>}
        {identity?.evidenceId && qa.writable && allowed("read_evidence") && <Button type="button" variant="outline" onClick={() => void evidence(false, identity)}>Open local QA evidence PDF</Button>}
        {message && <p role="status" className="break-words text-sm">{message}</p>}
      </section>
    </div>;
  }
  if(!passport.guide) return <p role="alert">The guided review requires the updated onboarding service.</p>;
  const {stages,current}=passport.guide;
  const requested = Number(params.get("step"))-1;
  const last = stages.length-1;
  const position = stages[requested] ? requested : params.has("invite") ? last-1 : opened ?? current;
  const stage = stages[position];
  const visible = passport.steps.filter(c=>stage.keys.includes(c.requirement));
  function go(index:number, saved=false, exit=false, documentKey?:string){
    if(!saved && index===position && !exit && !selected && !documentKey) return;
    if(!saved && (saving || hashing || command.isPending || (unsaved && !confirm("Discard unsaved changes?")))) return;
    sectionView.current++;
    setDirty(false);setSelected("");setNote("");setDigest("");setReviewRef(undefined);setSnapshot(undefined);setPreview(undefined);setMessage("");
    setBank({beneficiary:"",account:"",ifsc:""});
    if(documentKey){setFormVisit(v=>v+1);params.set("document",documentKey);setShowDocuments(false);}else params.delete("document");
    params.delete("invite");params.set("step",String(index+1));
    navigate(exit ? exitPath : path+"?"+params.toString(),{replace:!exit});
    requestAnimationFrame(()=>{
      const target = document.getElementById(documentKey ? "intake-form" : "guide-heading");
      target?.focus();
      if (documentKey) target?.scrollIntoView({block:"start"});
    });
  }
  const supportsReviewNotes = passport.reviewNotes !== undefined;
  const bankMatch = selected === "bank_beneficiary" && decision === "verified";
  const exceptions = passport.steps.filter(step => ["mismatch","rejected","correction_required"].includes(step.status)).length;
  const live = passport.approvalState === "active";
  const reviewOpen = live || passport.state === "under_review" && passport.approvalState === "pending";
  const requiredSource = selected === "bank_beneficiary" ? "bank_statement"
    : decision === "verified" && ["legal_identity","fssai_standing","age_eligibility","driving_licence","vehicle_registration","vehicle_insurance"].includes(selected)
      ? "official_record" : undefined;
  const autoReview = automatic && decision === "verified";
  const reference = autoReview ? readyHash : digest;
  const reviewBlocker = viewedRevision!==undefined && viewedRevision!==selectedStep?.revision ? "Open the latest submission before reviewing." : command.isPending || hashing ? "Wait for the current action to finish."
    : decision === "verified" && protectedProof.has(selected) && selectedStep?.evidenceState !== "clean"
      ? "Clear the supporting evidence before marking this step Verified."
    : autoReview && !readyHash ? selectedStep?.evidenceId ? "Preview the latest document before verifying." : "Review the latest details before verifying."
    : !autoReview && !validDigest ? "Choose the reference file you reviewed."
    : bankMatch && (!bank.beneficiary.trim() || !/^\d{6,24}$/.test(bank.account) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bank.ifsc.trim().toUpperCase()))
      ? "Enter the account holder name, account number and IFSC from the bank record."
    : supportsReviewNotes && !autoReview && !note.trim() ? "Write a short note about what you checked and what you found."
    : "";
  const inviteStage = ["draft", "needs_correction"].includes(passport.state);
  const applicant = passport.steps.some(s=>s.requirement==="business_profile") ? "Partner" : "Rider";
  const inviteLink = window.location.origin + "/business-application#" + token;
  const invitationText = [
    "RotiHai " + applicant + " onboarding",
    "1. Apne phone par neeche ka private link Chrome ya Safari mein kholein. Link issue hone se 48 ghante tak valid hai.",
    "2. Agar mobile verification maange, registered number par aaya OTP khud enter karein.",
    "3. Details check karein, missing documents upload karein aur agreement padhein. Sahmat hon toh accept karke application submit karein.",
    "Link aur OTP kisi ko forward na karein.",
    inviteLink
  ].join("\n\n");
  async function copyInvite(message: boolean) {
    try {
      await navigator.clipboard.writeText(message ? invitationText : inviteLink);
      setMessage((message ? "Message" : "Link") + " copied. Paste it in a private chat with the applicant.");
    } catch { setMessage("Copy failed. Select and copy the private link above."); }
  }
  function issueInvitation() {
    if (confirm("Create a private link? Any previous invitation will stop working. Share the new link with the applicant.")) command.mutate({ suffix: "/invite" });
  }
  function missingAction(step: Step, target: number) {
    if (step.status !== "missing" || !inviteStage) return null;
    const personal = step.requirement==="verified_mobile" || step.requirement==="agreement";
    if (personal && !allowed("invite")) return <span className="text-xs">Applicant action required</span>;
    if (!personal && !passport.assistedIntake?.canEdit) return <span className="text-xs">Intake access required</span>;
    return <Button type="button" size="sm" variant="outline" className="shrink-0 text-primary"
      disabled={saving || hashing || command.isPending || (personal && dirty)}
      onClick={()=>{
        if (!personal) return go(target,false,false,step.requirement);
        if (!token) return issueInvitation();
        const invite = document.getElementById("share-invitation");
        invite?.focus();
        invite?.scrollIntoView({block:"center"});
      }}>
      {personal ? (token ? "Share invitation" : "Invite " + applicant) : protectedProof.has(step.requirement) ? "Upload document" : "Add details"}
    </Button>;
  }
  const index = visible.findIndex(step => step.requirement === selected);
  const nextPending = visible.find(step => step.status === "submitted" && step.requirement !== selected);
  async function readSubmittedDetails(revision?: number) {
    const requestedView = ++sectionView.current;
    setViewedRevision(0);setSnapshot(undefined);setReviewRef(undefined);setPreview(undefined);
    try {
      const response = await api.get<{ revision:number; submissionDigest?: string; data: Record<string, unknown> }>(route + "/steps/" + selected + (revision ? "?revision="+revision : ""));
      if (requestedView === sectionView.current) {setViewedRevision(response.data.revision); setSnapshot(response.data.data);
        if (!selectedStep?.evidenceId && response.data.revision===selectedStep?.revision && response.data.submissionDigest)
          setReviewRef({key:referenceKey, hash:response.data.submissionDigest});
      }
    } catch (error) {
      if (requestedView === sectionView.current) setMessage(hybridPolicyError(error, "Submitted details are unavailable."));
    }
  }
  function openStep(step: Step) {
    if (hashing || command.isPending || selected === step.requirement) return;
    if (note.trim() && !window.confirm("Leave this section and discard the unsaved review note?")) return;
    sectionView.current += 1;
    setViewedRevision(undefined);setSelected(step.requirement); setSnapshot(undefined); setPreview(undefined); setReviewRef(undefined); setDigest(""); setMessage(""); setNote("");
    setDecision("verified");
    setProvenance(step.requirement === "bank_beneficiary" ? "bank_statement" : ["legal_identity","fssai_standing","age_eligibility","driving_licence","vehicle_registration","vehicle_insurance"].includes(step.requirement) ? "official_record" : "operational_review");
    setBank({ beneficiary: "", account: "", ifsc: "" });
    requestAnimationFrame(() => document.getElementById("readiness-section")?.focus());
  }
  const referencePicker = <div className="min-w-0 rounded-lg border p-3">
    <label className="grid gap-2 text-sm">Reviewed reference file · Optional if you enter its fingerprint · Up to 10 MB. Example: a saved review report.
      <input key={selectedStep ? `${selectedStep.requirement}:${selectedStep.revision}:${selectedStep.evidenceState}:${selectedStep.status}` : "application"} type="file" className="w-full min-w-0" disabled={hashing} onChange={async event => {
        const file = event.target.files?.[0];
        setDigest("");
        if (!file) return;
        setHashing(true);
        try {
          if (file.size > 10 * 1024 * 1024) throw new Error("Choose a reference file up to 10 MB.");
          const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
          setDigest(Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join(""));
          setMessage("Reference fingerprint ready.");
        } catch (error) { setMessage(error instanceof Error ? error.message : "Could not read the reference file."); }
        finally { setHashing(false); }
      }} />
    </label>
    <p className="mt-1 text-sm text-muted-foreground">Use the scan report for a scan decision, or the authoritative record for a review. Only the fingerprint is recorded. The file stays on your device.</p>
    <details className="mt-2"><summary className="cursor-pointer text-sm">Enter an existing fingerprint</summary>
      <input aria-label="Review reference fingerprint" className={field + " mt-2 w-full"} value={digest}
        autoComplete="off" onChange={e => setDigest(e.target.value.trim())} />
    </details>
  </div>;
  const canReference = allowed("review") || allowed("scan") || allowed("approve");
  return <div className="min-w-0 space-y-4">
    <section className="rounded-2xl border bg-card p-4">
      <button className="w-full text-left font-semibold text-primary" aria-expanded={showDocuments} onClick={()=>setShowDocuments(v=>!v)}>
        Documents · Upload, replace and check versions {showDocuments?"−":"+"}
      </button>
      {showDocuments && <div className="mt-3 space-y-3">
        <p className="text-sm">Choose a document to open its application section. Save a replacement as a new revision. Only cleared versions have a preview.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {passport.steps.filter(c=>c.requirement!=="verified_mobile" && c.requirement!=="agreement").map(c=>
            <button key={c.requirement} className="rounded-lg border p-3 text-left text-sm capitalize hover:bg-muted" onClick={()=>{
              const target=stages.findIndex(g=>g.keys.includes(c.requirement));
              if(target>=0)go(target,false,false,c.requirement);
            }}>{label(c.requirement)} · {c.evidenceState??(protectedProof.has(c.requirement)?"Required":"Optional")}</button>)}
        </div>
        {allowed("read_evidence") && <><h3 className="font-medium">Version history</h3>
          {history.isError && <button onClick={()=>void history.refetch()}>Retry history</button>}
          {history.data?.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm capitalize">
            {label(row.requirement)} · v{row.revision} · {row.state}
            {row.state==="clean" && <Button variant="outline" onClick={()=>void evidence(true,{requirement:row.requirement,revision:row.revision,status:"",evidenceId:row.id,evidenceState:row.state,evidenceMedia:row.media_type,reviewer:null})}>Preview</Button>}
          </div>)}</>}
      </div>}
    </section>
    <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Onboarding steps" className="hidden rounded-2xl border bg-card p-2 shadow-sm lg:grid">
        {stages.map((step,i)=><button type="button" key={step.title} onClick={()=>go(i)} aria-current={position===i?"step":undefined}
          className="flex gap-3 rounded-xl p-3 text-left text-sm hover:bg-muted aria-[current=step]:bg-primary aria-[current=step]:text-primary-foreground">
          <span className="grid size-7 shrink-0 place-items-center rounded-full border">{step.status==="Verified"?"✓":i+1}</span>
          <span><strong className="block">{step.title}</strong>{step.status}</span>
        </button>)}
      </nav>
      <div className="min-w-0 space-y-4">
      <select aria-label="Go to step" className={field+" w-full lg:hidden"} value={position} onChange={e=>go(Number(e.target.value))}>
        {stages.map((step,i)=><option key={i} value={i}>{i+1}. {step.title} · {step.status}</option>)}
      </select>
      <header className="rounded-2xl border bg-orange-50 p-5 text-orange-950">
        <p className="text-sm font-semibold">Step {position+1} of {stages.length} · {stage.status}</p>
        <h2 id="guide-heading" tabIndex={-1} className="my-2 text-2xl font-bold">{stage.title}</h2>
        <p>{stage.help}</p>
        {stage.title==="Partner type" && <p className="mt-2 text-sm">Already recorded. No document is needed here. Continue to Owner &amp; contact.</p>}
        {stage.keys.includes("confirmed_kitchen") && <p className="mt-2 text-sm">An active delivery area is required for the pickup PIN. The service checks it again before activation.</p>}
        {position===last && exceptions>0 && <p className="mt-2 font-semibold">Review the {exceptions} flagged checks below. Request correction so the applicant can update the affected sections.</p>}
        <p className="mt-2 text-sm">{passport.approvalJourney?.nextStep}</p>
        {passport.approvalJourney?.blocker && !inviteStage && <p className="mt-2 text-sm font-semibold">{passport.approvalJourney.blocker}</p>}
        {category && <p className="mt-2 text-sm font-medium capitalize">{label(category)}</p>}
        {position===last && !passport.ready && <p className="mt-2 font-semibold">Activation locked · Complete verification and independent approval first.</p>}
        {position===last && <div className="mt-4 grid gap-2 sm:grid-cols-2">{stages.slice(0,last).map((group,i)=>
          <div className="rounded-lg border border-orange-200 bg-white p-3 text-sm" key={i}>
            <button type="button" className="font-semibold hover:underline" onClick={()=>go(i)}>{group.title} · {group.status} →</button>
            {passport.steps.filter(c=>group.keys.includes(c.requirement)).map(c=><div className="mt-2 flex flex-wrap items-center justify-between gap-1" key={c.requirement}>
              <span className="capitalize">{label(c.requirement)} · {label(c.status)}</span>{missingAction(c,i)}
            </div>)}
          </div>)}</div>}
      </header>
      {position===last && approvalJourney}
      {live && <p className="rounded-lg bg-blue-50 p-3 text-sm">Active account · Approved details stay in use until a different authorized Admin approves the change. Mobile verification and signed agreements stay locked.</p>}
      {(passport.assistedIntake?.canEdit || (passport.assistedIntake?.canRequestChange && allowed("read_evidence"))) && visible.some(c=>!["verified_mobile","agreement"].includes(c.requirement)) &&
        <AdminAssistedIntake change={live} preview={key=>{const item=visible.find(s=>s.requirement===key);if(item?.evidenceState==="clean")void evidence(true,item);}} rider={applicant==="Rider"} key={position+"-"+params.get("document")+"-"+formVisit} preferred={params.get("document")??undefined} endpoint={endpoint} route={route} steps={visible} canRead={allowed("read_evidence")}
          onDirty={setDirty} onSaving={setSaving} advance={exit=>go(Math.min(last,position+1),true,exit)} />}
      {inviteStage && !passport.assistedIntake?.canEdit && <p className="text-sm">Only the applicant or an authorized intake operator can update eligible details.</p>}
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-3 sm:p-5" aria-label="Readiness passport">
    <div className="flex flex-wrap items-start justify-between gap-3">
      {applicant==="Partner" && (stage.keys.includes("tax_profile")||position===last) && <aside className="rounded-lg border p-3 text-sm">
          <strong>Partner billing · {passport.billingProfile || "Check Finance"}</strong>
          <p>Verify the legal constitution, signatory, business state and food licence. For GST registration check the certificate, type and dates. An unregistered Partner can declare that status without a GSTIN.</p>
          <a className="underline" href="/admin/business-finance?view=gst-overview">Check billing coverage in Finance</a>
        </aside>}
        <div><h2 className="font-semibold">Verification status</h2>
        <p className="text-sm capitalize">{label(passport.approvalState)} · {live ? passport.steps.filter(s=>s.status==="submitted").length+" changes pending" : completed+" / "+passport.steps.length+" verified"}</p>
        {exceptions > 0 && <p className="text-sm text-destructive">{exceptions} steps require attention.</p>}
      </div>
      {allowed("invite") && inviteStage && !token && <Button disabled={command.isPending || saving || dirty}
        onClick={issueInvitation}>Issue invitation</Button>}
    </div>
    {position===last && Boolean(passport.activationBlockers?.length) && <ul className="space-y-1 rounded-lg bg-orange-50 p-3 text-sm text-orange-950" aria-label="Activation blockers">
      {passport.activationBlockers?.map(reason => <li key={reason}>{reason}</li>)}
    </ul>}
    {!writable && <p className="text-sm text-muted-foreground">Review actions and private document access require the secured pilot configuration.</p>}
    {writable && inviteStage && !allowed("invite") && <p className="text-sm">An operator with onboarding invitation permission must issue the link.</p>}
    {position===last-1 && passport.agreement && <details><summary className="cursor-pointer font-medium">Preview agreement</summary><p className="whitespace-pre-wrap break-words">{passport.agreement.terms}</p></details>}
    {position>=last-1 && passport.agreement && <p className="text-sm">Current agreement version {passport.agreement.version} · {passport.acceptedAt ? "Accepted " + new Date(passport.acceptedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "Acceptance pending"}</p>}
    {!passport.agreement && <p className="text-sm">No onboarding agreement is effective yet. Ask an authorized approver to publish the reviewed terms.</p>}
    {inviteStage && passport.qaOtpUntil !== undefined && passport.steps.some(step=>step.requirement==="verified_mobile" && step.status==="missing") &&
      <QaInvitationOtp key={id} route={route} until={passport.qaOtpUntil} needsPhone={passport.needsTestPhone}/>}
    {token && <div id="share-invitation" tabIndex={-1} className="grid gap-2 rounded-md border p-3">
      <strong>Send the invitation privately</strong>
      <p className="text-sm">Copy the message and paste it in the {applicant}’s WhatsApp chat or SMS. They open the link in Chrome or Safari. Nothing is sent automatically.</p>
      <label className="grid gap-1 text-sm">Invitation link · valid for 48 hours
        <input className={field} readOnly value={inviteLink} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={()=>void copyInvite(true)}>Copy message</Button>
        <Button type="button" variant="outline" onClick={()=>void copyInvite(false)}>Copy link</Button>
        <Button variant="ghost" onClick={() => {setToken("");setMessage("");}}>Hide link</Button>
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>}
    <div className="grid gap-2 sm:grid-cols-2">{visible.map(step => <div key={step.requirement} className="flex flex-wrap items-center gap-2"><button type="button"
      className="flex flex-1 flex-wrap justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm capitalize aria-pressed:border-primary aria-pressed:bg-primary/10"
      aria-pressed={selected === step.requirement}
      disabled={hashing}
      onClick={() => openStep(step)}>
      <span>{label(step.requirement)}</span><strong>{label(step.status)}</strong>
    </button>{missingAction(step,position)}</div>)}</div>
    {visible.length>0 && <div id="readiness-section" tabIndex={-1} className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
      <Button variant="outline" size="sm" disabled={index <= 0 || hashing || command.isPending}
        onClick={() => openStep(visible[index - 1])}>Previous section</Button>
      <span className="text-sm text-muted-foreground">{index < 0 ? "Choose a section to review" : "Section " + (index + 1) + " of " + visible.length}</span>
      <Button variant="outline" size="sm" disabled={index < 0 || index + 1 >= visible.length || hashing || command.isPending}
        onClick={() => openStep(visible[index + 1])}>Next section</Button>
      {selected && <Button variant="ghost" size="sm" disabled={hashing || command.isPending}
        onClick={() => {
          go(last);
        }}>Go to application decision</Button>}
      {nextPending && <Button variant="secondary" size="sm" disabled={hashing || command.isPending}
        onClick={() => openStep(nextPending)}>{index < 0 ? "Open first pending section" : "Open next pending section"}</Button>}
    </div>}
    {selectedStep && !selectedStep.revision && <p className="text-sm text-muted-foreground">
      {selectedStep.status === "verified" ? "This section is already verified." : "This section has no submitted details to review."}
    </p>}
    {preview && <div id="approved-preview" className="space-y-2"><Button type="button" variant="outline" onClick={() => setPreview(undefined)}>Close preview</Button>{pdf?<Suspense fallback={<p>Loading PDF…</p>}><ClearedPdf key={preview} url={preview} onReady={setRendered}/></Suspense>:<img onLoad={()=>setRendered(preview)} onError={()=>setMessage("Preview unavailable. Please retry.")} className="max-h-[65vh] rounded border object-contain" src={preview} alt="Cleared onboarding evidence" />}</div>}
    {writable && selectedStep?.revision && <div className="space-y-3 rounded-md border p-3">
      <h3 className="font-medium capitalize">{label(selectedStep.requirement)} · revision {selectedStep.revision}</h3>
      {reviewOpen && selectedStep.status==="submitted" && automatic && selectedStep.evidenceId && decision==="verified" &&
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950" role="status">
          {readyHash ? "Document loaded. Check the details against the proof before approving." :
            "Step 1 of 2 · Preview document is required. Opening the details or downloading the file won’t enable approval."}
          {live && " Only a different authorized Admin can approve this change."}
        </p>}
      <p className="text-sm text-muted-foreground">{selectedStep.evidenceState ? "Evidence " + label(selectedStep.evidenceState) : "No document attached"}{evidenceExtension && " · " + evidenceExtension.toUpperCase()}
        {(selectedStep.reviewerName ?? selectedStep.reviewer) && " · reviewed by " + (selectedStep.reviewerName ?? selectedStep.reviewer)}</p>
      <div className="flex flex-wrap gap-2">
        {allowed("read_evidence") && <Button variant="outline" size="sm" onClick={() => void readSubmittedDetails()}>Review latest details</Button>}
        {selectedStep.evidenceId && (selectedStep.evidenceState === "clean" && allowed("read_evidence") || selectedStep.evidenceState === "quarantined" && allowed("scan")) &&
          <Button variant="outline" size="sm" onClick={() => void evidence()}>Download uploaded document</Button>}
        {allowed("read_evidence") && selectedStep.evidenceState === "clean" && ["image/png","image/jpeg","application/pdf"].includes(selectedStep.evidenceMedia ?? "") &&
          <Button variant="outline" size="sm" disabled={hashing} onClick={() => void evidence(true,selectedStep,true)}>{hashing?"Opening…":"Preview document"}</Button>}
      </div>
      {allowed("read_evidence") && selectedStep.revision>1 && <label className="block text-sm">View previous submission <select className={field} value={snapshot?viewedRevision:""} onChange={e=>{if(e.target.value)void readSubmittedDetails(Number(e.target.value));}}><option value="">Choose revision</option>{Array.from({length:selectedStep.revision},(_,i)=><option key={i} value={i+1}>Revision {i+1}</option>)}</select></label>}
      {snapshot && <p role="status">Showing revision {viewedRevision} of {selectedStep.revision}</p>}
      {snapshot && <dl className="grid gap-2 text-sm sm:grid-cols-2">{Object.entries(snapshot).map(([name, value]) =>
        <div key={name}><dt className="font-medium">{label(name)}</dt>
          <dd className="break-words">{typeof value === "object" ? JSON.stringify(value) : String(value ?? "")}</dd></div>)}</dl>}
      {passport.reviewNotes?.[selected] && <div className="rounded border p-3 text-sm">
        <h4 className="font-medium">Recorded review note</h4>
        <p className="whitespace-pre-wrap break-words">{passport.reviewNotes[selected]}</p>
      </div>}
      {canReference && (selectedStep.evidenceState==="quarantined" || (reviewOpen && selectedStep.status==="submitted" && !autoReview)) && referencePicker}
      {automatic && readyHash && <p className="rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-900" role="status">
        {selectedStep.evidenceId ? "Document fingerprint ready" : "Submission fingerprint ready"} · Revision {selectedStep.revision}
      </p>}
      {selectedStep.evidenceState === "quarantined" && <div className="space-y-2 rounded-lg border p-3">
        <p className="text-sm">This upload is quarantined. Download it for authorized scanning, then use the scan report to record its fingerprint and the scan result.</p>
        {allowed("scan") && ["clean", "rejected"].map(state => <Button variant="outline" disabled={command.isPending || hashing || !validDigest}
          key={state} onClick={() => command.mutate({
            suffix: "/evidence/" + selectedStep.evidenceId + "/decision", body: { state, scanReferenceDigest: digest },
          })}>{state === "clean" ? "Record cleared scan" : "Reject evidence"}</Button>)}
      </div>}
      {allowed("review") && reviewOpen && selectedStep.status === "submitted" && <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Review outcome<select className={field} value={decision} onChange={e => setDecision(e.target.value)}>
          <option value="verified">Verified</option><option value="correction_required">Correction required</option>
          <option value="mismatch">Mismatch</option><option value="rejected">Rejected</option>
        </select></label>
        <label className="grid gap-1 text-sm">Source reviewed<select className={field} disabled={!!requiredSource} value={requiredSource ?? provenance} onChange={e => setProvenance(e.target.value)}>
          <option value="official_record">Official record</option><option value="bank_statement">Bank statement</option>
          <option value="signed_record">Signed record</option><option value="operational_review">Operational review</option>
        </select></label>
        {bankMatch && Object.entries(bank).map(([key, value]) => <label className="grid gap-1 text-sm" key={key}>Confirmed {key}
          <input className={field} type={key === "account" ? "password" : "text"} autoComplete={key==="account"?"new-password":"off"} value={value}
            onChange={e => setBank(prev => ({ ...prev, [key]: e.target.value }))} />
        </label>)}
        {supportsReviewNotes && snapshot && viewedRevision===selectedStep.revision && <label className="grid gap-1 text-sm sm:col-span-2">Comment on a field
          <select className={field} value="" onChange={e=>{if(e.target.value)setNote(prev=>(prev+"\n"+label(e.target.value)+": ").trimStart().slice(0,1000));}}>
            <option value="">Choose a field to add to the review note</option>
            {Object.keys(snapshot).map(key=><option key={key} value={key}>{label(key)}</option>)}
          </select>
        </label>}
        {supportsReviewNotes && <label className="grid min-w-0 gap-1 text-sm sm:col-span-2">Internal review note{autoReview?" (optional)":""}
          <textarea className={field + " w-full min-w-0"} rows={3} maxLength={1000} value={note}
            placeholder="What did you check, and what did you find?"
            onChange={event => setNote(event.target.value)} />
          <span className="text-muted-foreground">Summarize your findings. Keep identity numbers and bank details out of the note.</span>
        </label>}
        {!supportsReviewNotes && <p className="text-sm text-muted-foreground sm:col-span-2">Notes become available after this pilot loads the updated backend.</p>}
        {requiredSource && <p className="text-sm sm:col-span-2">Check the {requiredSource==="bank_statement"?"bank statement":"official record"} before approving. This section requires that source.</p>}
        {reviewBlocker && <div className="rounded-lg bg-amber-50 p-3 text-amber-950 text-sm sm:col-span-2" role="status">
          <p>{reviewBlocker}</p>
          {autoReview && !readyHash && !hashing && !command.isPending &&
            <Button className="mt-2" type="button" variant="outline" onClick={()=>{
              if (selectedStep.evidenceId && (viewedRevision===undefined || viewedRevision===selectedStep.revision))
                void evidence(true,selectedStep,true);
              else void readSubmittedDetails();
            }}>{selectedStep.evidenceId && (viewedRevision===undefined || viewedRevision===selectedStep.revision)
              ? "Preview document to continue" : "Review latest details"}</Button>}
        </div>}
        <Button disabled={Boolean(reviewBlocker)} onClick={() => command.mutate({ suffix: "/review", body: {
          requirement: selected, revision: selectedStep.revision, outcome: decision, provenance:requiredSource ?? provenance, referenceDigest: reference, ...(autoReview ? {automatic:true} : {}),
          ...(supportsReviewNotes && note.trim() ? { note: note.trim() } : {}),
          ...(bankMatch ? { bankMatch: { ...bank, ifsc: bank.ifsc.trim().toUpperCase() } } : {}),
        } })}>{decision==="verified" ? (live ? "Approve change" : "Verify") : "Record review"}</Button>
      </div>}
    </div>}
    {command.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(command.error, "Could not record this action.")}</p>}
    {retention && allowed("retention") && passport.state === "rejected" && <details className="rounded-md border p-3">
      <summary className="cursor-pointer font-medium">Retention actions</summary>
      <form className="mt-3 grid gap-2" onSubmit={event=>{
        event.preventDefault();
        if (window.confirm("Permanently purge the eligible documents and encrypted answers for this rejected application?")) {
          command.mutate({ suffix:"/retention", body:{reference:retentionReference.trim()} });
        }
      }}>
        <p className="text-sm text-muted-foreground">The audit record is retained. The server checks the approved policy and legal holds.</p>
        <label className="grid gap-1 text-sm">Retention authorization reference
          <input className={field} required value={retentionReference} onChange={event=>setRetentionReference(event.target.value)} />
        </label>
        <Button type="submit" variant="destructive" className="justify-self-start" disabled={command.isPending ||
          !/^[A-Za-z0-9:_-]{6,100}$/.test(retentionReference.trim())}>Purge eligible files</Button>
      </form>
    </details>}
    {position===last && !!passport.timeline?.length && <div><h3 className="font-medium">Approval timeline</h3><ol className="space-y-1 text-sm">{passport.timeline.map(event => <li key={event.id}><span className="capitalize">{label(event.action)}</span> · {event.actor ?? event.actor_id} · {new Date(event.created_at).toLocaleString("en-IN", {timeZone:"Asia/Kolkata"})}</li>)}</ol></div>}
    {!token && message && <p role="status" className="text-sm">{message}</p>}
    </section>
    <footer className="flex flex-wrap gap-2"><Button variant="outline" disabled={!position} onClick={()=>go(position-1)}>Previous</Button><Button variant="ghost" onClick={()=>go(position,false,true)}>Exit to queue</Button>{position<last && <Button className="ml-auto" onClick={()=>go(position+1)}>Next step →</Button>}</footer>
    </div></div>
  </div>;
}
