import { useId, useRef, useState } from "react";
import { ArrowDownRight, Check, Circle, ClipboardCheck, Clock3, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { hybridPolicyError } from "@/lib/adminHybridDelivery";
import { onboardingDecisionReasons } from "@/lib/businessOperations";

type Admin = { id: string; name: string; roles?: string[] };
type Stage = { key: string; label: string; status: "completed" | "current" | "upcoming"; detail?: string };
type Outcome = { name: string; at: string; decision: string; reference?: string; requirement?: string; reason?: string };
export type ApprovalJourneyData = {
  stages: Stage[];
  permission?: string;
  eligibleAdmins?: Admin[];
  assignedAdmins?: Admin[];
  blocker?: string;
  nextStep: string;
  canReview?: boolean;
  canApprove?: boolean;
  canRequestCorrection?: boolean;
  canReject?: boolean;
  canActivate?: boolean;
  reviewers?: Outcome[];
};
type QaAction = "local_qa_review" | "local_qa_approve" | "local_qa_activate";
type Action = QaAction | "approve" | "activate" | "suspend" | "request_correction" | "reject";
type Command = { suffix: string; body: object };
type QaDecision = { action: string; actor: string; at: string; reference: string; agreementId: string };

export const qaActionLabels: Record<QaAction, string> = {
  local_qa_review: "Record QA review",
  local_qa_approve: "Record independent QA approval",
  local_qa_activate: "Complete local QA",
};
export const qaOutcomeLabels: Record<string, string> = {
  local_qa_review: "QA review recorded",
  local_qa_approve: "Independent QA approval recorded",
  local_qa_activate: "Local QA completed",
};

const outcomeLabels: Record<string, string> = {
  ...qaOutcomeLabels,
  start_review: "Review started",
  request_correction: "Correction requested",
  reject: "Application rejected",
  application_approved: "Application approved",
  application_active: "Account activated",
  application_suspended: "Approval suspended",
  verified: "Verified",
  correction_required: "Correction required",
  mismatch: "Mismatch recorded",
  rejected: "Rejected",
};

const actions: Record<Action, { label: string; description: string }> = {
  local_qa_review: {
    label: qaActionLabels.local_qa_review,
    description: "Record that you reviewed the synthetic application. An eligible Admin will record independent QA approval.",
  },
  local_qa_approve: {
    label: qaActionLabels.local_qa_approve,
    description: "Record an independent decision for this local QA application. The account will remain ineligible for operational use.",
  },
  local_qa_activate: {
    label: qaActionLabels.local_qa_activate,
    description: "Record completion of the local QA workflow. The account will stay inactive for orders, dispatch and payouts.",
  },
  approve: {
    label: "Approve application",
    description: "Record approval of the verified application. Activation is a separate step with its own readiness checks.",
  },
  activate: {
    label: "Activate account",
    description: "Activate this approved account after you verify its go-live requirements. An eligible Rider starts offline.",
  },
  suspend: {
    label: "Suspend approval",
    description: "Suspend this approval and stop the account from receiving new work.",
  },
  request_correction: {
    label: "Request correction",
    description: "Send the application back for corrections. The applicant can update the requested information and resubmit.",
  },
  reject: {
    label: "Reject application",
    description: "Close this application and record your reason in the decision history.",
  },
};

const inputClass = "w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm";
const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const permissionLabels: Record<string, string> = {
  "onboarding.review": "Review applications",
  "onboarding.approve": "Approve applications",
  "onboarding.activate": "Activate approved accounts",
  "onboarding.invite": "Issue applicant invitations",
};
const statusLabels = { completed: "Complete", current: "Current", upcoming: "Upcoming" };
const icons = { completed: Check, current: Clock3, upcoming: Circle };

function DecisionDialog({ action, revision, close, submit, fingerprint }: {
  fingerprint?:string;
  action: Action; revision?: number; close: () => void; submit: (command: Command) => Promise<unknown>;
}) {
  const referenceId = useId();
  const reasonId = useId();
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [hashing, setHashing] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ request: string; id: string } | undefined>(undefined);
  const qaAction = action.startsWith("local_qa_");
  const isOutcome = action === "request_correction" || action === "reject";
  const [snapshot] = useState(action==="approve" || action==="activate" ? fingerprint : undefined);
  const referenceDigest = !qaAction && !isOutcome && !snapshot;
  const trimmed = reference.trim();
  const blocker = snapshot && snapshot!==fingerprint ? "The application changed. Reopen this decision." : isOutcome && (!reason || !revision) ? "Select a reason to record this decision."
    : qaAction && trimmed && trimmed.length < 3 ? "Enter at least three characters, or leave the reference blank."
    : referenceDigest && !/^[0-9a-f]{64}$/.test(trimmed) ? "Choose the record you reviewed or enter its 64-character SHA-256 fingerprint."
    : "";
  const actionInfo = actions[action];

  async function send() {
    if (pending || hashing || blocker) return;
    setPending(true);
    setError("");
    try {
      if (isOutcome) {
        const request = JSON.stringify([action, revision, reason]);
        if (attempt.current?.request !== request) attempt.current = { request, id: crypto.randomUUID() };
        await submit({ suffix: "/actions", body: { action, revision, reason, operationId: attempt.current.id } });
      } else if (qaAction) {
        await submit({ suffix: action === "local_qa_review" ? "/local-qa/review" : "/local-qa/activation",
          body: { action, ...(trimmed ? { reference: trimmed } : {}) } });
      } else {
        await submit({ suffix: "/activation", body: { action, referenceDigest: snapshot ?? trimmed, ...(snapshot ? {automatic:true} : {}) } });
      }
      close();
    } catch (cause) {
      setError(hybridPolicyError(cause, "The decision could not be recorded. Refresh the application if its status changed."));
    } finally {
      setPending(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending && !hashing) close(); }}>
    <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{actionInfo.label}</DialogTitle>
        <DialogDescription>{actionInfo.description}</DialogDescription>
      </DialogHeader>
      <form className="grid min-w-0 gap-4" onSubmit={event => { event.preventDefault(); void send(); }}>
        {isOutcome && <>
          <div className="grid gap-1">
            <label htmlFor={reasonId} className="text-sm font-medium">Decision reason</label>
            <select id={reasonId} className={inputClass} required value={reason} onChange={event => setReason(event.target.value)}>
              <option value="">Choose a reason</option>
              {Object.entries(onboardingDecisionReasons).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
            </select>
          </div>
          <p className="text-sm text-muted-foreground">A decision reference is generated when you confirm.</p>
        </>}
        {qaAction && <div className="grid gap-1">
          <label htmlFor={referenceId} className="text-sm font-medium">QA decision reference (optional)</label>
          <input id={referenceId} className={inputClass} value={reference} maxLength={180} autoComplete="off"
            onChange={event => setReference(event.target.value)} aria-describedby={referenceId + "-help"} />
          <p className="text-sm text-muted-foreground" id={referenceId + "-help"}>Leave this blank to generate a reference when you confirm. Enter an existing reference if you have one.</p>
        </div>}
        {snapshot && <p className="rounded-lg bg-teal-50 p-3 text-sm text-teal-900">The current documents, reviews and accepted agreement will be linked to this decision automatically.</p>}
        {referenceDigest && <>
          <label className="grid gap-2 text-sm font-medium">Reviewed reference file · Optional if you enter its fingerprint · Up to 10 MB. Example: a signed decision record.
            <input type="file" className="w-full min-w-0 text-sm" disabled={pending || hashing} onChange={async event => {
              const file = event.target.files?.[0];
              setReference("");
              setError("");
              if (!file) return;
              if (file.size > 10 * 1024 * 1024) { setError("Choose a reference file up to 10 MB."); return; }
              setHashing(true);
              try {
                const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
                setReference(Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join(""));
              } catch {
                setError("Could not read the reference file. Enter the fingerprint if you have it.");
              } finally { setHashing(false); }
            }} />
          </label>
          <div className="grid gap-1">
            <label htmlFor={referenceId} className="text-sm font-medium">Reference fingerprint</label>
            <input id={referenceId} className={inputClass} value={reference} maxLength={64} autoComplete="off"
              onChange={event => setReference(event.target.value.toLowerCase().trim())} />
            <p className="text-sm text-muted-foreground">The server stores the fingerprint. The file stays on your device.</p>
          </div>
        </>}
        {blocker && <p role="status" className="text-sm text-muted-foreground">{blocker}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button>
          <Button type="submit" variant={action === "reject" ? "destructive" : "default"} disabled={Boolean(blocker) || pending || hashing}>
            {pending ? "Recording…" : "Confirm decision"}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}

export function OnboardingApprovalJourney({ fingerprint, journey, state, approvalState, revision, qa, canSuspend, canManageAccess, pending, submit }: {
  fingerprint?: string;
  journey?: ApprovalJourneyData;
  state: string;
  approvalState: string;
  revision?: number;
  qa?: { next?: string; decisions: QaDecision[] };
  canSuspend: boolean;
  canManageAccess?: boolean;
  pending: boolean;
  submit: (command: Command) => Promise<unknown>;
}) {
  const headingId = useId();
  const [action, setAction] = useState<Action>();
  const actionTrigger = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLElement | null>(null);
  function closeDecision() {
    setAction(undefined);
    requestAnimationFrame(() => {
      if (actionTrigger.current?.isConnected && !actionTrigger.current.disabled) actionTrigger.current.focus();
      else heading.current?.focus();
    });
  }
  const qaNext = qa?.next;
  const available: Action[] = [];
  if (qa) {
    if (qaNext === "local_qa_review" && journey?.canReview) available.push(qaNext);
    if (qaNext === "local_qa_approve" && journey?.canApprove) available.push(qaNext);
    if (qaNext === "local_qa_activate" && journey?.canActivate) available.push(qaNext);
  } else {
    if (journey?.canApprove) available.push("approve");
    if (journey?.canActivate) available.push("activate");
    if (canSuspend) available.push("suspend");
  }
  if (revision && journey?.canRequestCorrection) available.push("request_correction");
  if (revision && journey?.canReject) available.push("reject");

  const hasCompletedReview = qa ? qa.decisions.some(decision => decision.action === "local_qa_review") : approvalState !== "pending";
  const hasApproval = qa ? qa.decisions.some(decision => decision.action === "local_qa_approve") : approvalState !== "pending";
  const isComplete = qa ? qa.decisions.some(decision => decision.action === "local_qa_activate") : approvalState === "active";
  const started = ["under_review", "needs_correction", "rejected"].includes(state) || hasCompletedReview;
  const fallback: Stage[] = [
    { key: "submission", label: "Application submitted", status: state === "draft" ? "current" : "completed" },
    { key: "review", label: "Review", status: hasCompletedReview ? "completed" : started || state === "submitted" ? "current" : "upcoming" },
    { key: "approval", label: "Independent approval", status: hasApproval ? "completed" : hasCompletedReview ? "current" : "upcoming" },
    { key: "completion", label: qa ? "Local QA completion" : "Activation", status: isComplete ? "completed" : hasApproval ? "current" : "upcoming" },
  ];
  const stages = journey?.stages.length ? journey.stages : fallback;
  const outcomes: Outcome[] = journey?.reviewers ?? qa?.decisions.map(item => ({
    name: item.actor, at: item.at, decision: item.action, reference: item.reference,
  })) ?? [];
  const assigned = journey?.assignedAdmins ?? [];
  const eligible = (journey?.eligibleAdmins ?? []).filter(admin => !assigned.some(assignee => assignee.id === admin.id));
  const permission = journey?.permission ? permissionLabels[journey.permission] ?? journey.permission : undefined;

  return <section ref={heading} id="readiness-approval" tabIndex={-1} className="min-w-0 scroll-mt-4 overflow-hidden rounded-2xl border bg-card shadow-sm" aria-labelledby={headingId}>
    <div className="space-y-2 border-b bg-muted/30 px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="flex items-center gap-2 text-lg font-semibold"><ClipboardCheck size={20} aria-hidden="true" /> Approval Journey</h3>
        {qa && <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-950">
          <ShieldAlert size={14} aria-hidden="true" /> LOCAL QA / NOT PRODUCTION VERIFIED
        </span>}
      </div>
      {qa && <p className="text-sm text-muted-foreground">These decisions exercise the application workflow. QA completion leaves ordering, dispatch and payouts disabled.</p>}
    </div>
    <div className="grid min-w-0 gap-4 px-4 py-4 sm:px-6">
      <ol className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="Approval stages">
        {stages.map(stage => {
          const StageIcon = icons[stage.status];
          return <li key={stage.key} aria-current={stage.status === "current" ? "step" : undefined}
            className={"min-w-0 rounded-xl border p-3 " + (stage.status === "current" ? "border-primary/50 bg-primary/5" : "bg-background")}>
            <div className="flex items-center gap-2">
              <StageIcon size={16} aria-hidden="true" className={stage.status === "completed" ? "text-emerald-700" : "text-primary"} />
              <span className="text-xs font-medium text-muted-foreground">{statusLabels[stage.status]}</span>
            </div>
            <p className="mt-1 break-words text-sm font-semibold">{stage.label}</p>
            {stage.detail && <p className="mt-1 break-words text-xs text-muted-foreground">{stage.detail}</p>}
          </li>;
        })}
      </ol>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-2 rounded-xl border bg-background p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><ArrowDownRight size={17} aria-hidden="true" /> What happens next</h4>
          <p className="text-sm">{journey?.nextStep || "Reload the application to check the next action and its authorization."}</p>
          {permission && <p className="break-words text-sm text-muted-foreground">Required permission · <strong>{permission}</strong></p>}
          {!!assigned.length && <p className="break-words text-sm text-muted-foreground">Admins with an assigned role · {assigned.map(admin => admin.roles?.length ? `${admin.name} (${admin.roles.join(", ")})` : admin.name).join(", ")}</p>}
          {!!eligible.length && <p className="break-words text-sm text-muted-foreground">Eligible Admins · {eligible.map(admin => admin.roles?.length ? `${admin.name} (${admin.roles.join(", ")})` : admin.name).join(", ")}</p>}
          {journey?.eligibleAdmins && !journey.eligibleAdmins.length && !assigned.length && permission && (
            <p className="text-sm text-muted-foreground">No eligible Admin is currently listed for this action. A Super Admin can review role assignments in the Permission Matrix.</p>
          )}
          {canManageAccess && permission && <a href="/admin/settings/access-management/matrix" className="inline-block text-sm font-medium underline underline-offset-2">Open Permission Matrix</a>}
          {journey?.blocker && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">{journey.blocker}</p>}
          {state === "submitted" && <a href="#onboarding-application-actions" className="inline-block text-sm font-medium underline underline-offset-2">Go to application actions</a>}
          {!!available.length && <div className="flex flex-wrap gap-2 pt-1">
            {available.map(choice => <Button key={choice} size="sm" variant={choice === "reject" || choice === "request_correction" || choice === "suspend" ? "outline" : "default"}
              disabled={pending} onClick={event => { actionTrigger.current = event.currentTarget; setAction(choice); }}>{actions[choice].label}</Button>)}
          </div>}
        </div>
        <div className="min-w-0 rounded-xl border bg-background p-4">
          <h4 className="text-sm font-semibold">Decision timeline</h4>
          {outcomes.length ? <ol className="mt-3 space-y-3 border-l pl-3" aria-label="Recorded decisions">
            {outcomes.map(entry => <li key={[entry.at, entry.name, entry.decision, entry.requirement, entry.reference].join("|")} className="min-w-0 text-sm">
              <p className="break-words font-medium">{outcomeLabels[entry.decision] ?? entry.decision.replaceAll("_", " ")}
                {entry.requirement && <span className="font-normal"> · {entry.requirement.replaceAll("_", " ")}</span>}
              </p>
              <p className="break-words text-muted-foreground">{entry.name} · <time dateTime={entry.at}>{date.format(new Date(entry.at))} IST</time></p>
              {entry.reason && <p className="text-xs text-muted-foreground">Reason · {onboardingDecisionReasons[entry.reason] ?? entry.reason}</p>}
              {entry.reference && <p className="break-all text-xs text-muted-foreground">Reference · {entry.reference}</p>}
            </li>)}
          </ol> : <p className="mt-2 text-sm text-muted-foreground">Reviewer names and decisions appear after a review is recorded.</p>}
        </div>
      </div>
    </div>
    {action && <DecisionDialog fingerprint={fingerprint} action={action} revision={revision} close={closeDecision} submit={submit} />}
  </section>;
}
