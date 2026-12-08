import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileCheck2, FileDown, FileText, Printer, ShieldCheck } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import api from "@/lib/apiClient";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";

const endpoint = "/api/admin/business-operations/agreements";
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Kolkata" });
const when = (value: string) => `${dateFormat.format(new Date(value))} IST`;
const audienceName = { partner: "Partner", rider: "Rider" };
type Audience = keyof typeof audienceName;
type Version = { id: string; kind: Audience; version: number; effective_from: string; content_digest: string;
  status: "Published" | "Scheduled" | "Effective" | "Superseded" | "Schedule replaced" | "Schedule cancelled"; acceptances: number };
type Event = { label: string; occurred_at: string; actor: string; reference?: string; from_state?: string; to_state?: string };
type History = { timeline?: Event[]; server_now?: string; created_at?: string; author?: string; created_by?: string; submitted_at?: string; approved_at?: string;
  approver?: string; approved_by?: string; approval_reference?: string; published_at?: string; publisher?: string; published_by?: string };
type Draft = History & { id: string; kind: Audience; revision: number; content_digest: string; effective_from: string | null;
  terms: string; status?: string; successor_id?: string; published_id?: string; superseded_scheduled_ids?: string[] };
type Agreement = Version & History & { terms: string; integrityVerified: boolean; policy_reference?: string; superseded_by_version?: number };
type Acceptance = { case_id: string; applicant_name?: string; agreement_id: string; version: number; accepted_at: string;
  identity_revision: number; content_digest: string };
type Workflow = { installed: boolean; writesEnabled: boolean; actor: string; canPrepare: boolean; canApprove: boolean;
  canPublish: boolean; canViewAcceptances: boolean; drafts: Draft[]; more: boolean; scheduleInstalled?: boolean;
  lifecycleInstalled?: boolean; canManageOthers?: boolean; serverNow?: string;
  scheduled?: Pick<Version, "id" | "version" | "effective_from">[] };
type Editor = { draft?: Draft; copiedTerms?: string };

function Status({ value }: { value: string }) {
  const style = value === "Effective" || value === "Approved" ? "bg-emerald-100 text-emerald-900" :
    value === "Under review" || value === "Scheduled" || value === "Published" ? "bg-amber-100 text-amber-950" : "bg-muted text-foreground";
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${style}`}>{value}</span>;
}

function WorkflowHistory({ record }: { record: History }) {
  if (record.timeline?.length) return <section>
    <h3 className="font-semibold">Workflow timeline</h3>
    <ol className="mt-2 grid gap-3 border-l pl-4 text-sm">
      {record.timeline.map((event, index) => <li key={index} className="break-words">
        <p><strong>{event.label}</strong> <span className="text-muted-foreground">· {event.actor} · {when(event.occurred_at)}</span></p>
        {event.from_state && <p className="text-muted-foreground">{event.from_state} → {event.to_state}</p>}
        {event.reference && <p>{event.from_state ? "Reason" : "Approval reference"} · {event.reference}</p>}
      </li>)}
    </ol>
  </section>;
  const entries = [
    ["Draft created", record.created_at, record.author ?? record.created_by],
    ["Submitted for review", record.submitted_at, record.author ?? record.created_by],
    ["Approval recorded", record.approved_at, record.approver ?? record.approved_by],
    ["Published", record.published_at, record.publisher ?? record.published_by],
  ];
  return <section>
    <h3 className="font-semibold">Approval and publication history</h3>
    {record.created_at ? <ol className="mt-2 grid gap-2 border-l pl-4 text-sm">
      {entries.filter(([, date]) => date).map(([label, date, actor]) => <li key={label} className="break-words">
        <span className="font-medium">{label}</span> <span className="text-muted-foreground">· {actor} · {when(date!)}</span>
      </li>)}
    </ol> : <p className="mt-2 text-sm text-muted-foreground">Published by {record.publisher ?? record.published_by}. This version predates separate approval and publication records.</p>}
    {record.approval_reference && <p className="mt-2 break-words text-sm">Approval reference <span className="font-medium">{record.approval_reference}</span></p>}
  </section>;
}

function DraftEditor({ audience, draft, copiedTerms, workflow, close }: Editor & { audience: Audience; workflow: Workflow; close: () => void }) {
  const queries = useQueryClient();
  const [draftId] = useState(() => draft?.id ?? crypto.randomUUID());
  const termsId = useId();
  const [terms, setTerms] = useState(draft?.terms ?? copiedTerms ?? "");
  const [immediate, setImmediate] = useState(draft?.effective_from === null);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const scheduled = workflow.scheduled ?? [];
  const [effective, setEffective] = useState(() => draft?.effective_from ?
    new Date(Date.parse(draft.effective_from) + 330 * 60_000).toISOString().slice(0, 19) : "");
  const [preview, setPreview] = useState(false);
  const save = useMutation({
    mutationFn: () => {
      const input = { terms, effectiveFrom: immediate ? null : new Date(`${effective}+05:30`).toISOString(),
        ...(immediate ? { supersede: scheduled.map(version => version.id) } : {}) };
      return draft ? api.patch(`${endpoint}/drafts/${draft.id}`, { ...input, revision: draft.revision, digest: draft.content_digest }) :
        api.post(`${endpoint}/drafts`, { ...input, id: draftId, kind: audience });
    },
    onSuccess: async () => { await queries.invalidateQueries({ queryKey: [endpoint] }); close(); },
  });
  const needsConfirmation = immediate && scheduled.length > 0;
  const submit = (event: FormEvent) => { event.preventDefault(); if (!save.isPending && (!needsConfirmation || replaceConfirmed)) save.mutate(); };
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
    <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
      <DialogHeader><DialogTitle>{draft ? "Edit" : "Create"} {audienceName[audience]} agreement draft</DialogTitle>
        <DialogDescription>{copiedTerms ? "This copy starts a new review with its own approval and publication history." : "Prepare the full terms and choose when they should become effective."}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="grid gap-4">
        {workflow.scheduleInstalled && <fieldset className="grid gap-2 rounded-xl border p-3 text-sm">
          <legend className="px-1 font-medium">When should applicants see these terms?</legend>
          <label className="flex items-center gap-2"><input type="radio" name="effective-mode" checked={immediate}
            onChange={() => { setImmediate(true); setReplaceConfirmed(false); }} /> Effective immediately after publication</label>
          <label className="flex items-center gap-2"><input type="radio" name="effective-mode" checked={!immediate}
            onChange={() => setImmediate(false)} /> Schedule for date and time</label>
        </fieldset>}
        {!immediate && <label className="grid gap-1 text-sm font-medium">Effective date and time (Asia/Kolkata, IST)
          <Input required type="datetime-local" step={1} value={effective} onChange={event => setEffective(event.target.value)} />
        </label>}
        {workflow.serverNow && <p className="text-sm text-muted-foreground">Server time at last check · {when(workflow.serverNow)}</p>}
        {!immediate && scheduled.length > 0 && <p className="text-sm text-muted-foreground">The latest scheduled version takes effect {when(scheduled[scheduled.length - 1].effective_from)}. A new schedule must follow it. To schedule earlier, have an authorized publisher cancel the conflicting schedule first.</p>}
        {needsConfirmation && <div className="space-y-2 rounded-lg border p-3 text-sm">
          <p>Immediate publication replaces the following schedules. Their terms and approval history stay in the library.</p>
          <ul className="list-disc pl-5">{scheduled.map(version => <li key={version.id}>Version {version.version} · {when(version.effective_from)}</li>)}</ul>
          <label className="flex items-start gap-2"><input type="checkbox" checked={replaceConfirmed} onChange={event => setReplaceConfirmed(event.target.checked)} />Send these schedule replacements for independent review.</label>
        </div>}
        <div className="grid gap-1">
          <label htmlFor={termsId} className="text-sm font-medium">Full agreement terms</label>
          <Textarea id={termsId} rows={10} required minLength={40} maxLength={20000} value={terms} onChange={event => setTerms(event.target.value)} />
        </div>
        {preview && <section className="grid gap-2"><h3 className="font-semibold">Applicant preview</h3>
          <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-4 text-sm leading-relaxed">{terms.trim() || "Enter the full terms to preview them."}</p>
        </section>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setPreview(value => !value)}>{preview ? "Hide preview" : "Preview terms"}</Button>
          <Button disabled={save.isPending || (needsConfirmation && !replaceConfirmed)}>{save.isPending ? "Saving…" : "Save draft"}</Button>
        </div>
        {save.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(save.error, "The draft could not be saved.")}</p>}
      </form>
    </DialogContent>
  </Dialog>;
}

function DraftPreview({ draft, workflow, close, edit, openRevision, change }: {
  draft: Draft; workflow: Workflow; close: () => void; edit: (draft: Draft) => void;
  openRevision: (id: string) => void; change: (action: Change) => void;
}) {
  const queries = useQueryClient();
  const [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const action = !draft.submitted_at ? "submit" : !draft.approved_at ? "approve" : "publish";
  const label = { submit: "Submit for review", approve: "Record approval", publish: "Publish agreement" }[action];
  const ownDraft = workflow.actor === draft.created_by;
  const timing = draft.effective_from ? when(draft.effective_from) : "immediately upon publication";
  const state = draftStatus(draft);
  const actionable = workflow.writesEnabled && !draft.status && !draft.published_id;
  const serverNow = draft.server_now ?? workflow.serverNow;
  const expired = !!(draft.effective_from && serverNow && Date.parse(draft.effective_from) <= Date.parse(serverNow));
  const canWithdraw = (ownDraft || workflow.canManageOthers) && workflow.canPrepare;
  const lifecycleAction = actionable && workflow.lifecycleInstalled
    ? state === "Draft" && canWithdraw ? "discard" : state === "Under review" && canWithdraw ? "withdraw"
      : state === "Approved" && workflow.canApprove ? "return-for-revision" : undefined
    : undefined;
  const changeLabel = lifecycleAction && expired && state !== "Draft" ? "Revise effective time & resubmit" : undefined;
  const allowed = actionable && !expired && (action === "submit" ? ownDraft && workflow.canPrepare :
    action === "approve" ? !ownDraft && workflow.canApprove : workflow.canPublish);
  const step = useMutation({
    mutationFn: () => api.post(`${endpoint}/drafts/${draft.id}/${action}`, {
      revision: draft.revision, digest: draft.content_digest,
      ...(action === "approve" ? { reference, reviewed: confirmed } : {}), ...(action === "publish" ? { confirmed } : {}),
    }),
    onSuccess: async () => { await queries.invalidateQueries({ queryKey: [endpoint] }); close(); },
  });
  return <Dialog open onOpenChange={open => { if (!open && !step.isPending) close(); }}>
    <DialogContent className="max-h-[88dvh] max-w-3xl overflow-y-auto">
      <DialogHeader><DialogTitle>{audienceName[draft.kind]} agreement preview</DialogTitle>
        <DialogDescription>Proposed effective time · {timing}. The version number is assigned at publication.</DialogDescription></DialogHeader>
      <div className="flex flex-wrap items-center gap-2"><Status value={state} /><span className="text-sm text-muted-foreground">Draft revision {draft.revision} · {draft.author ?? draft.created_by}</span></div>
      {serverNow && <p className="text-sm text-muted-foreground">Server time at last check · {when(serverNow)}</p>}
      {expired && actionable && <p role="status" className="rounded-lg border p-3 text-sm">The proposed effective time has passed. {state === "Draft" ? "Edit the effective time before submitting." : "Open a revision, choose a new time and submit for independent review. Your terms will carry forward."}</p>}
      {!!draft.superseded_scheduled_ids?.length && <div className="space-y-2 rounded-lg border p-3 text-sm">
        <p>This draft replaces these scheduled versions on publication. Review the replacement as part of the approval.</p>
        <ul className="list-disc break-all pl-5">{draft.superseded_scheduled_ids.map(id => {
          const scheduled = workflow.scheduled?.find(item => item.id === id);
          return <li key={id}>{scheduled ? `Version ${scheduled.version} · ${when(scheduled.effective_from)}` : `Agreement ${id}`}</li>;
        })}</ul>
      </div>}
      <div className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 p-4 text-sm leading-relaxed sm:p-6">{draft.terms}</div>
      <WorkflowHistory record={draft} />
      <div className="flex flex-wrap gap-2">
        {actionable && state === "Draft" && ownDraft && workflow.canPrepare && <Button variant="outline" onClick={() => edit(draft)}>Edit draft</Button>}
        {draft.successor_id && <Button variant="outline" onClick={() => openRevision(draft.successor_id!)}>Open later revision</Button>}
        {lifecycleAction && <Button variant="outline" onClick={() => change({ record: draft, action: lifecycleAction, label: changeLabel })}>{changeLabel ?? actionLabels[lifecycleAction]}</Button>}
      </div>
      {allowed ? <form className="grid gap-3 border-t pt-4" onSubmit={event => { event.preventDefault(); if (!step.isPending) step.mutate(); }}>
        {action === "approve" && <label className="grid gap-1 text-sm font-medium">Existing approval reference
          <Input required minLength={3} maxLength={250} value={reference} onChange={event => setReference(event.target.value)} />
        </label>}
        {action !== "submit" && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {action === "approve" ? "I reviewed these exact terms and verified the approval under the applicable policy." :
            `I confirm these approved terms should reach ${audienceName[draft.kind]} applicants ${draft.effective_from ? "from " : ""}${timing}.`}
        </label>}
        <Button className="justify-self-start" disabled={step.isPending || (action !== "submit" && !confirmed)}>{label}</Button>
        {step.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(step.error, "The agreement step could not be saved.")}</p>}
      </form> : actionable && !expired && <p className="rounded-lg border p-3 text-sm">{!workflow.writesEnabled ? "Agreement changes require the enabled onboarding pilot." :
        action === "approve" && ownDraft ? "Ask a different authorized Admin to review and record the approval." : `The next step is assigned to an Admin authorized to ${action} this agreement.`}</p>}
    </DialogContent>
  </Dialog>;
}

function printableAgreement(record: Agreement) {
  return `${audienceName[record.kind]} onboarding agreement · Version ${record.version}\nStatus ${record.status}\nRecorded effective time ${when(record.effective_from)}\n` +
    `Published by ${record.publisher ?? record.published_by}\nAgreement ID ${record.id}\nSHA-256 ${record.content_digest}\n\n${record.terms}`;
}

function downloadAgreement(record: Agreement) {
  const url = URL.createObjectURL(new Blob([printableAgreement(record)], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `rotihai-${record.kind}-agreement-v${record.version}.txt`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}


function printAgreement(record: Agreement) {
  const printable = window.open("", "_blank");
  if (!printable) return false;
  printable.opener = null;
  printable.document.title = `RotiHai ${audienceName[record.kind]} agreement v${record.version}`;
  const content = printable.document.createElement("pre");
  content.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;font:12pt/1.5 system-ui";
  content.textContent = printableAgreement(record);
  printable.document.body.append(content);
  printable.focus();
  printable.print();
  return true;
}

function AcceptanceHistory({ id }: { id: string }) {
  const [offset, setOffset] = useState(0);
  const history = useQuery({ queryKey: [endpoint, id, "acceptances", offset], retry: false,
    queryFn: async () => (await api.get<{ acceptances: Acceptance[]; more: boolean }>(`${endpoint}/${id}/acceptances`, { params: { offset } })).data });
  return <section className="grid gap-2 rounded-xl border p-4 text-sm">
    <h3 className="font-semibold">Acceptance history</h3>
    {history.isPending && <p role="status">Loading acceptance history…</p>}
    {history.isError && <p role="alert">{hybridPolicyError(history.error, "Acceptance history could not be opened.")}</p>}
    {history.data?.acceptances.length === 0 && <p>No applications have accepted this version.</p>}
    <ul className="divide-y">{history.data?.acceptances.map(item => <li key={`${item.case_id}-${item.identity_revision}`} className="break-words py-2">
      <p className="font-medium">{item.applicant_name ?? "Applicant"} · Version {item.version}</p>
      <p>{when(item.accepted_at)} · Identity revision {item.identity_revision}</p>
      <p className="text-xs text-muted-foreground">Application {item.case_id} · SHA-256 {item.content_digest}</p>
    </li>)}</ul>
    {(offset > 0 || history.data?.more) && <div className="flex gap-2">
      <Button variant="outline" size="sm" disabled={!offset} onClick={() => setOffset(offset - 50)}>Previous</Button>
      <Button variant="outline" size="sm" disabled={!history.data?.more} onClick={() => setOffset(offset + 50)}>Next</Button>
    </div>}
  </section>;
}

const draftStatus = (draft: Draft) => draft.status ?? (draft.published_id ? "Published" : draft.approved_at ? "Approved" : draft.submitted_at ? "Under review" : "Draft");
const actionLabels = { discard: "Discard draft", withdraw: "Withdraw from review",
  "return-for-revision": "Withdraw approval and return for revision", cancel: "Cancel scheduled publication" };
type Change = { record: Pick<Agreement, "id" | "content_digest"> & { revision?: number }; action: keyof typeof actionLabels; label?: string };

function ConfirmLifecycle({ change, close, saved }: { change: Change; close: () => void; saved: (successor?: string) => void }) {
  const [reason, setReason] = useState("");
  const [operationId] = useState(() => crypto.randomUUID());
  const queries = useQueryClient();
  const isCancel = change.action === "cancel";
  const save = useMutation({
    mutationFn: () => api.post<{ successor_id?: string }>(`${endpoint}${isCancel ? "" : "/drafts"}/${change.record.id}/${change.action}`, {
      reason, operationId, digest: change.record.content_digest, confirmed: true,
      ...(change.record.revision === undefined ? {} : { revision: change.record.revision }),
    }),
    onSuccess: async result => {
      await queries.invalidateQueries({ queryKey: [endpoint] });
      saved(result.data.successor_id);
    },
  });
  const detail = {
    discard: "This closes the draft. Its terms, your name and your reason stay in the archive.",
    withdraw: "This closes the current review and opens an editable copy for the original author. The timeline retains the earlier submission.",
    "return-for-revision": "This closes the approved draft and opens an editable copy for the original author. The previous approval stays in the timeline. The revision needs independent approval.",
    cancel: "This stops the version from taking effect. Its stored terms, approval and SHA-256 stay in the agreement library.",
  }[change.action];
  return <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
    <DialogContent className="max-h-[88dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{change.label ?? actionLabels[change.action]}</DialogTitle><DialogDescription>{detail}</DialogDescription></DialogHeader>
      <form className="grid min-w-0 gap-4" onSubmit={event => { event.preventDefault(); if (!save.isPending && reason.trim().length >= 3) save.mutate(); }}>
        <label className="grid gap-1 text-sm font-medium">Reason
          <Textarea required rows={3} minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
        </label>
        {save.isError && <p role="alert" className="text-sm text-destructive">{hybridPolicyError(save.error, "The agreement action could not be saved.")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>Go back</Button>
          <Button variant="destructive" disabled={save.isPending || reason.trim().length < 3}>{save.isPending ? "Saving…" : isCancel ? "Confirm cancellation" : "Confirm action"}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

function PublishedDocument({ id, workflow, clone, change, close }: {
  id: string; workflow?: Workflow; clone?: (terms: string) => void; change: (action: Change) => void; close: () => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const result = useQuery({ queryKey: [endpoint, id], retry: false, refetchInterval: 5000,
    queryFn: async () => (await api.get<Agreement>(`${endpoint}/${id}`)).data });
  const record = result.data;
  const scheduled = record?.status === "Scheduled" || record?.status === "Published";
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[88dvh] max-w-3xl overflow-y-auto">
      <DialogHeader><DialogTitle>{record ? `${audienceName[record.kind]} agreement · Version ${record.version}` : "View agreement"}</DialogTitle>
        <DialogDescription>{record ? `Recorded effective time · ${when(record.effective_from)}` : "Published terms and approval details"}</DialogDescription></DialogHeader>
      {result.isPending && <p role="status">Loading the agreement…</p>}
      {result.isError && <p role="alert" className="text-destructive">{hybridPolicyError(result.error, "The agreement could not be opened.")}</p>}
      {record && <>
        <div className="flex flex-wrap items-center gap-2">
          <Status value={record.status} />
          <Button variant="outline" size="sm" disabled={!record.integrityVerified} onClick={() => setPopupBlocked(!printAgreement(record))}><Printer size={16} /> Print / PDF</Button>
          <Button variant="outline" size="sm" disabled={!record.integrityVerified} onClick={() => downloadAgreement(record)}><FileDown size={16} /> Download text</Button>
          {clone && record.status !== "Superseded" && <Button variant="outline" size="sm" disabled={!record.integrityVerified} onClick={() => clone(record.terms)}>Create replacement draft</Button>}
          {scheduled && workflow?.lifecycleInstalled && workflow.writesEnabled && workflow.canPublish &&
            <Button variant="outline" size="sm" onClick={() => change({ record, action: "cancel" })}>Cancel scheduled publication</Button>}
        </div>
        <dl className="grid gap-2 rounded-xl border p-3 text-sm sm:grid-cols-2">
          {[
            ["Author", record.author ?? record.created_by ?? "Unavailable for this version"],
            ["Reviewer", record.approver ?? record.approved_by ?? "Unavailable"],
            ["Publisher", record.publisher ?? record.published_by ?? "Unavailable"],
            ["Acceptance records", record.acceptances],
            ["Server time at last check", record.server_now && when(record.server_now)],
          ].map(([label, value]) => value != null && <div key={label}><dt className="font-medium">{label}</dt><dd className="break-words text-muted-foreground">{value}</dd></div>)}
        </dl>
        {record.status === "Effective" && <p className="rounded-lg border p-3 text-sm">This agreement is effective. To change the terms, publish a newly approved version. This version and its acceptances stay in the library.</p>}
        {record.status === "Schedule cancelled" && <p className="rounded-lg border p-3 text-sm">This schedule cannot take effect. To set a new effective time, create a replacement draft and send it for independent approval.</p>}
        {record.superseded_by_version && <p className="rounded-lg border p-3 text-sm">Version {record.superseded_by_version} replaced this schedule.</p>}
        {popupBlocked && <p role="alert" className="text-sm">Allow pop-ups for this Admin page and try Print / PDF again.</p>}
        <article className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 p-4 text-sm leading-relaxed sm:p-6" aria-label="Full agreement terms">{record.terms}</article>
        <WorkflowHistory record={record} />
        <section className="rounded-xl border p-4 text-sm">
          <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} /> Document integrity</h3>
          <p className="mt-1" role={record.integrityVerified ? undefined : "alert"}>{record.integrityVerified ? "The full stored terms match the recorded SHA-256." : "The stored terms fail the SHA-256 check. Ask the system owner to investigate."}</p>
          <p className="mt-2 break-all text-xs">Agreement ID {record.id}</p>
          <p className="break-all text-xs">SHA-256 {record.content_digest}</p>
          {record.policy_reference && <p className="break-all text-xs">Policy reference {record.policy_reference}</p>}
        </section>
        {workflow?.canViewAcceptances ? <>
          <Button className="justify-self-start" variant="outline" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}>{showHistory ? "Hide acceptance history" : "View acceptance history"}</Button>
          {showHistory && <AcceptanceHistory id={id} />}
        </> : <p className="text-sm text-muted-foreground">Applicant names and individual acceptance records require onboarding evidence access.</p>}
      </>}
    </DialogContent>
  </Dialog>;
}

function DraftDocument({ id, workflow, close, ...actions }: {
  id: string; workflow: Workflow; close: () => void; edit: (draft: Draft) => void;
  openRevision: (id: string) => void; change: (action: Change) => void;
}) {
  const query = useQuery({ queryKey: [endpoint, "draft", id], retry: false, refetchInterval: 5000,
    queryFn: async () => (await api.get<Draft>(`${endpoint}/drafts/${id}`)).data });
  if (query.data) return <DraftPreview key={id} draft={query.data} workflow={workflow} close={close} {...actions} />;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent><DialogHeader><DialogTitle>Agreement draft</DialogTitle><DialogDescription>Terms and workflow history</DialogDescription></DialogHeader>
      {query.isError ? <p role="alert">{hybridPolicyError(query.error, "The draft could not be opened.")}</p> : <p role="status">Loading the draft…</p>}
    </DialogContent>
  </Dialog>;
}

export function OnboardingAgreements() {
  const [audience, setAudience] = useState<Audience>("partner");
  const [offset, setOffset] = useState(0);
  const [draftOffset, setDraftOffset] = useState(0);
  const [archive, setArchive] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const [preview, setPreview] = useState<string>();
  const [published, setPublished] = useState<string>();
  const [change, setChange] = useState<Change>();
  const [notice, setNotice] = useState("");
  const versions = useQuery({ queryKey: [endpoint, audience, offset], retry: false, refetchInterval: 30_000,
    queryFn: async () => (await api.get<{ agreements: Version[]; more: boolean }>(endpoint, { params: { kind: audience, offset } })).data });
  const workflow = useQuery({ queryKey: [endpoint, "workflow", audience, draftOffset, archive], retry: false, refetchInterval: 30_000,
    queryFn: async () => (await api.get<Workflow>(`${endpoint}/workflow`, { params: { kind: audience, offset: draftOffset, archive: archive ? 1 : 0 } })).data });
  const access = workflow.data;
  const canEdit = access?.installed && access.writesEnabled && access.canPrepare;
  const edit = (draft: Draft) => { setPreview(undefined); setEditor({ draft }); };
  return <div className="space-y-5">
    <section className="rounded-2xl border bg-card p-4 sm:p-6" aria-label="Agreement process">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-xl font-semibold"><BookOpen size={21} /> Agreement workspace</h2>
          <p className="mt-1 text-sm text-muted-foreground">Manage the terms seen by Partner and Rider applicants.</p></div>
        {canEdit && <Button onClick={() => setEditor({})}><FileText size={16} /> Create {audienceName[audience]} draft</Button>}
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-3">
        {[
          ["Prepare terms", "The author previews the document and submits it for review."],
          ["Record independent approval", "A different authorized Admin verifies the terms, effective time and approval reference."],
          ["Publish", "An authorized publisher publishes the approved terms. Applicants see them from the effective time."],
        ].map(([label, detail]) => <li key={label} className="rounded-xl bg-muted/60 p-3">
          <h3 className="text-sm font-semibold">{label}</h3><p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </li>)}
      </ol>
      {workflow.isError && <p role="alert" className="mt-3 text-sm">{hybridPolicyError(workflow.error, "Agreement permissions could not be checked.")} <button className="font-medium underline" onClick={() => void workflow.refetch()}>Retry</button></p>}
      {access && !access.installed && <p role="status" className="mt-3 text-sm">Drafts and staged approval require the Agreement Workflow migration.</p>}
      {access?.installed && !access.writesEnabled && <p role="status" className="mt-3 text-sm">Agreement changes require the enabled onboarding pilot.</p>}
      {access?.installed && !access.scheduleInstalled && <p role="status" className="mt-3 text-sm">Immediate publication requires the Agreement Schedule migration.</p>}
      {access?.scheduleInstalled && !access.lifecycleInstalled && <p role="status" className="mt-3 text-sm">Discard, withdrawal and schedule cancellation require the Agreement Lifecycle migration.</p>}
      {access?.installed && access.writesEnabled && !access.canPrepare && !access.canApprove && !access.canPublish &&
        <p className="mt-3 text-sm">Your account can view agreements. Each workflow step requires its corresponding agreement permission.</p>}
    </section>
    {notice && <p role="status" className="rounded-lg border bg-muted/60 p-3 text-sm">{notice}</p>}
    <div className="flex gap-2" aria-label="Agreement audience">
      {(["partner", "rider"] as const).map(value => <Button key={value} variant={audience === value ? "default" : "outline"}
        aria-pressed={audience === value} onClick={() => { setAudience(value); setOffset(0); setDraftOffset(0); setArchive(false); setNotice(""); }}>{audienceName[value]}</Button>)}
    </div>
    {access?.installed && <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-label="Drafts and approvals">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{archive ? "Draft archive" : "Drafts and approvals"}</h3>
        {access.lifecycleInstalled && <Button size="sm" variant="outline" onClick={() => { setArchive(value => !value); setDraftOffset(0); }}>{archive ? "View open drafts" : "View draft archive"}</Button>}
      </div>
      {access.drafts.length === 0 && <p className="mt-2 text-sm text-muted-foreground">There are no {archive ? "archived" : "open"} {audienceName[audience]} drafts on this page.</p>}
      {access.drafts.map(draft => <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3" key={draft.id}>
        <div><Status value={draftStatus(draft)} />
          <p className="mt-2 text-sm">{draft.effective_from ? `Proposed for ${when(draft.effective_from)}` : "Effective on publication"} · Draft revision {draft.revision}</p>
          <p className="text-sm text-muted-foreground">Author · {draft.author ?? draft.created_by}{draft.approved_by && ` · Reviewer · ${draft.approver ?? draft.approved_by}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && draft.created_by === access.actor && draftStatus(draft) === "Draft" && <Button size="sm" variant="outline" onClick={() => edit(draft)}>Edit draft</Button>}
          <Button size="sm" variant="outline" onClick={() => setPreview(draft.id)}>{archive ? "View history" : "Preview and review"}</Button>
        </div>
      </div>)}
      {(draftOffset > 0 || access.more) && <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" disabled={!draftOffset} onClick={() => setDraftOffset(draftOffset - 50)}>Previous drafts</Button>
        <Button variant="outline" size="sm" disabled={!access.more} onClick={() => setDraftOffset(draftOffset + 50)}>Next drafts</Button>
      </div>}
    </section>}
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-label="Published agreements">
      <h3 className="flex items-center gap-2 text-lg font-semibold"><FileCheck2 size={20} /> Published agreements</h3>
      {versions.isPending && <p role="status" className="mt-2 text-sm">Loading published versions…</p>}
      {versions.isError && <p role="alert" className="mt-2 text-sm text-destructive">{hybridPolicyError(versions.error, "Published agreements could not be loaded.")}</p>}
      {versions.data?.agreements.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No {audienceName[audience]} agreements are published on this page.</p>}
      {versions.data?.agreements.map(record => <div key={record.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div><p className="flex flex-wrap items-center gap-2 font-semibold">Version {record.version} <Status value={record.status} /></p>
          <p className="mt-1 text-sm text-muted-foreground">{when(record.effective_from)} · {record.acceptances} acceptance records</p></div>
        <Button variant="outline" size="sm" onClick={() => setPublished(record.id)}>View agreement</Button>
      </div>)}
      {(offset > 0 || versions.data?.more) && <div className="mt-3 flex gap-2">
        <Button variant="outline" size="sm" disabled={!offset} onClick={() => setOffset(offset - 100)}>Previous versions</Button>
        <Button variant="outline" size="sm" disabled={!versions.data?.more} onClick={() => setOffset(offset + 100)}>Next versions</Button>
      </div>}
      <p className="mt-4 text-sm text-muted-foreground">In-progress applications use the latest effective terms. Active accounts keep their accepted version. <Link className="font-medium underline" href="/admin/delivery-settings?view=hotel">Hotel Delivery Policies</Link> contains the terms for Hotel self-delivery.</p>
    </section>
    {editor && access && <DraftEditor audience={audience} {...editor} workflow={access} close={() => setEditor(undefined)} />}
    {!change && preview && access && <DraftDocument id={preview} workflow={access} close={() => setPreview(undefined)} edit={edit} openRevision={setPreview} change={setChange} />}
    {!change && published && <PublishedDocument id={published} workflow={access} change={setChange}
      clone={canEdit ? terms => { setEditor({ copiedTerms: terms }); setPublished(undefined); } : undefined} close={() => setPublished(undefined)} />}
    {change && <ConfirmLifecycle change={change} close={() => setChange(undefined)} saved={successor => {
      setChange(undefined);
      if (successor) setPreview(successor);
      setNotice(successor ? "Editable revision ready. The author can update it and submit it for independent review." :
        change.action === "cancel" ? "Schedule cancelled. The version stays in the agreement library." : "Draft discarded. Its timeline is in the draft archive.");
    }} />}
  </div>;
}
