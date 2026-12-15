import { businessOn, managedChoices } from "./businessSwitchState";
import { randomUUID } from "node:crypto";
import type { Express, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { currentNamedAccess } from "./adminAccessPolicy";
import { digest } from "./onboardingPrivateData";
import { hostedQaAgreementWritesEnabled, onboardingRuntimeEnabled } from "./hostedQaPolicy";

const path = "/api/admin/business-operations/agreements";
const kind = z.enum(["partner", "rider"]);
const uuid = z.string().uuid();
const offset = z.coerce.number().int().min(0).max(100000);
const content = z.object({
  terms: z.string().trim().min(40).max(20000),
  effectiveFrom: z.string().datetime({ offset: true }).nullable(),
  supersede: z.array(uuid).max(100).default([]),
});
const revision = z.object({ revision: z.number().int().positive(), digest: z.string().regex(/^[a-f0-9]{64}$/) });
const approval = revision.extend({ reviewed: z.literal(true), reference: z.string().trim().min(3).max(250) }).strict();
const publication = revision.extend({ confirmed: z.literal(true) }).strict();
const changeRequest = z.object({ operationId: uuid, digest: revision.shape.digest,
  reason: z.string().trim().min(3).max(500), confirmed: z.literal(true) });
const lifecycleTable = sql`public.business_onboarding_agreement_lifecycle_events`;
const draftActions = [
  { route: "discard", action: "discard", from: "Draft", to: "Discarded", capability: "agreements.prepare" },
  { route: "withdraw", action: "withdraw", from: "Under review", to: "Withdrawn from review", capability: "agreements.prepare" },
  { route: "return-for-revision", action: "return_for_revision", from: "Approved", to: "Returned for revision", capability: "agreements.approve" },
] as const;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

class AgreementError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function parse<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new AgreementError(400, "Check the agreement fields and try again.");
  return result.data;
}

function endpoint(work: (req: AuthenticatedAdminRequest, res: Response) => Promise<unknown>) {
  return async (req: AuthenticatedAdminRequest, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    try { await work(req, res); }
    catch (error) {
      if (error instanceof AgreementError) return res.status(error.status).json({ message: error.message });
      const constraint = (error as { constraint?: string; cause?: { constraint?: string } })?.cause?.constraint ??
        (error as { constraint?: string })?.constraint;
      if (constraint === "agreement_cancel_state") return res.status(409).json({ message: "Only a future, unused schedule can be cancelled." });
      if (constraint === "agreement_schedule_changed") return res.status(409).json({ message: "The effective time is no longer available. Revise the time and submit it for independent review." });
      if (constraint === "agreement_archived" || constraint === "business_onboarding_agreement_lifecycle_events_pkey") {
        return res.status(409).json({ message: "This agreement action has already moved forward. Refresh the agreement and check its timeline." });
      }
      return res.status(503).json({ message: "Agreement management is temporarily unavailable." });
    }
  };
}

export function onboardingPilotEnabled() {
  return onboardingRuntimeEnabled(process.env) &&
    (managedChoices() || process.env.ROTIHAI_BUSINESS_ONBOARDING_ENABLED === "true") &&
    /^[A-Za-z0-9+/]{43}=$/.test(process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY ?? "");
}

function agreementWritesEnabled() {
  return (["development", "test"].includes(process.env.NODE_ENV ?? "") && onboardingPilotEnabled()) ||
    businessOn("agreements", hostedQaAgreementWritesEnabled(process.env));
}

export async function agreementWorkflowInstalled(executor: Pick<Tx, "execute">) {
  const { rows } = await executor.execute(sql`SELECT to_regclass('public.business_onboarding_agreement_drafts') IS NOT NULL AS installed`);
  return rows[0]?.installed === true;
}

export async function agreementScheduleInstalled(executor: Pick<Tx, "execute">) {
  const { rows } = await executor.execute(sql`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('public.business_onboarding_agreement_drafts') AND attname='superseded_scheduled_ids'
      AND NOT attisdropped) AS installed`);
  return rows[0]?.installed === true;
}

export async function agreementLifecycleInstalled(executor: Pick<Tx, "execute">) {
  const { rows } = await executor.execute(sql`SELECT to_regclass('public.business_onboarding_agreement_lifecycle_events') IS NOT NULL AS installed`);
  return rows[0]?.installed === true;
}

export function agreementCancelled(version: ReturnType<typeof sql>, lifecycle = false) {
  if (lifecycle) return sql`public.onboarding_agreement_schedule_excluded(${version})`;
  return sql`EXISTS (SELECT 1 FROM public.business_onboarding_agreement_drafts replacement
    WHERE replacement.published_id IS NOT NULL AND ${version}=ANY(replacement.superseded_scheduled_ids))`;
}

function reviewedTargets(input: { effectiveFrom: string | null; supersede?: string[] }, installed: boolean) {
  const requested = input.supersede ?? [];
  const ids = [...new Set(requested.map(id => id.toLowerCase()))].sort();
  if (input.effectiveFrom === null && !installed) throw new AgreementError(503, "Apply the reviewed Agreement Schedule migration first.");
  if (ids.length !== requested.length || (input.effectiveFrom !== null && ids.length)) {
    throw new AgreementError(400, "Choose the versions being replaced for immediate publication only.");
  }
  return sql`ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`;
}

// Serialize publication with applicant acceptance and case activation for the same audience.
export async function lockAgreementSchedule(tx: Tx, audience: z.infer<typeof kind>, shared = false) {
  const key = `rotihai:onboarding-agreement:${audience}`;
  await tx.execute(shared ? sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`
    : sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

const legacyGrants = {
  "agreements.prepare": "review", "agreements.approve": "approve",
  "agreements.publish": "approve", "onboarding.read_evidence": "read_evidence",
} as const;
type AgreementCapability = keyof typeof legacyGrants;

async function hasAccess(tx: Tx, actor: string, capability: AgreementCapability) {
  const named = await currentNamedAccess(tx, actor, capability);
  if (named !== null) return named;
  if (capability === "agreements.approve") return false;
  const { rows } = await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
    WHERE admin_id=${actor} AND permission=${legacyGrants[capability]} FOR SHARE`);
  return rows.length > 0;
}

async function permitWrite(tx: Tx, actor: string, capability: AgreementCapability) {
  // Finish the decision under the same role configuration used to authorize it.
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rotihai.admin.access', 0))`);
  if (!await hasAccess(tx, actor, capability)) throw new AgreementError(403, "Your account does not have permission for this agreement step.");
  if (!agreementWritesEnabled()) throw new AgreementError(503, "Agreement changes require an enabled local pilot or the hosted QA agreement flag.");
  if (!await agreementWorkflowInstalled(tx)) throw new AgreementError(503, "Apply the reviewed Agreement Workflow migration first.");
}

async function requireLifecycle(tx: Tx) {
  if (!await agreementLifecycleInstalled(tx)) throw new AgreementError(503, "Apply the reviewed Agreement Lifecycle migration first.");
}

async function timeline(id: unknown) {
  return (await db.execute(sql`WITH RECURSIVE lineage(id) AS (
      SELECT ${id}::uuid UNION
      SELECT e.draft_id FROM ${lifecycleTable} e JOIN lineage l ON e.successor_id=l.id
    ), activity AS (
      SELECT t.label,t.occurred_at,t.actor_id,t.reference,NULL::text AS from_state,NULL::text AS to_state
      FROM lineage l JOIN public.business_onboarding_agreement_drafts d ON d.id=l.id
      CROSS JOIN LATERAL (VALUES ('Draft created',d.created_at,d.created_by,NULL::text),
        ('Submitted for review',d.submitted_at,d.created_by,NULL::text),
        ('Approval recorded',d.approved_at,d.approved_by,d.approval_reference),
        ('Published',d.published_at,d.published_by,NULL::text)) t(label,occurred_at,actor_id,reference)
      WHERE t.occurred_at IS NOT NULL
      UNION ALL
      SELECT e.to_state,e.occurred_at,e.actor_id,e.reason,e.from_state,e.to_state
      FROM ${lifecycleTable} e WHERE e.draft_id IN (SELECT id FROM lineage) OR e.version_id=${id}
    )
    SELECT activity.*,coalesce(a.username,activity.actor_id) AS actor FROM activity
    LEFT JOIN public.admin_users a ON a.id=activity.actor_id
    ORDER BY occurred_at,label`)).rows;
}

function replay(event: Record<string, unknown>, input: z.infer<typeof changeRequest>, actor: string, action: string) {
  if (event.id !== input.operationId.toLowerCase() || event.actor_id !== actor || event.action !== action || event.reason !== input.reason) {
    throw new AgreementError(409, "An authorized Admin already completed an action on this agreement. Refresh to see its history.");
  }
  return event;
}

async function validateSchedule(tx: Tx, id: string, audience: z.infer<typeof kind>, lifecycle: boolean) {
  const schedule = await agreementScheduleInstalled(tx);
  const { rows } = await tx.execute(sql`SELECT CASE
      WHEN d.effective_from IS NULL THEN ${schedule ? sql`d.superseded_scheduled_ids=coalesce(active.pending,'{}'::uuid[])` : sql`false`}
      ELSE d.effective_from>statement_timestamp() AND d.effective_from>coalesce(active.latest,'-infinity'::timestamptz)
        AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_agreement_versions used
          WHERE used.kind=d.kind AND used.effective_from=d.effective_from)
      END AS valid
    FROM public.business_onboarding_agreement_drafts d
    CROSS JOIN LATERAL (SELECT max(v.effective_from) AS latest,
      array_agg(v.id ORDER BY v.id) FILTER (WHERE v.effective_from>statement_timestamp()) AS pending
      FROM public.business_onboarding_agreement_versions v WHERE v.kind=${audience}
      ${schedule ? sql`AND NOT ${agreementCancelled(sql`v.id`, lifecycle)}` : sql``}) active
    WHERE d.id=${id}`);
  if (rows[0]?.valid !== true) throw new AgreementError(409,
    "This effective time or replacement list is no longer available. Revise the schedule and submit it for independent review.");
}

export function registerOnboardingAgreements(app: Express) {
  const role = requireAdminOrManager();

  app.get(path + "/workflow", role, endpoint(async (req, res) => {
    const audience = parse(kind, req.query.kind);
    const actor = req.admin!.adminId;
    return res.json(await db.transaction(async tx => {
      const installed = await agreementWorkflowInstalled(tx);
      const scheduleInstalled = installed && await agreementScheduleInstalled(tx);
      const lifecycleInstalled = scheduleInstalled && await agreementLifecycleInstalled(tx);
      const archive = req.query.archive === "1";
      const serverNow = (await tx.execute(sql`SELECT statement_timestamp() AS time`)).rows[0]?.time;
      const canPrepare = await hasAccess(tx, actor, "agreements.prepare");
      const canApprove = await hasAccess(tx, actor, "agreements.approve");
      const canPublish = await hasAccess(tx, actor, "agreements.publish");
      const canViewAcceptances = await hasAccess(tx, actor, "onboarding.read_evidence");
      const drafts = installed ? (await tx.execute(sql`SELECT d.id,d.kind,d.revision,d.terms,d.content_digest,d.effective_from,
        d.created_at,d.created_by,a.username AS author,d.submitted_at,d.approved_at,d.approved_by,b.username AS approver,d.approval_reference,
        ${lifecycleInstalled ? sql`e.to_state AS status,e.successor_id,` : sql``}
        ${scheduleInstalled ? sql`d.superseded_scheduled_ids` : sql`'{}'::uuid[] AS superseded_scheduled_ids`}
        FROM public.business_onboarding_agreement_drafts d
        LEFT JOIN public.admin_users a ON a.id=d.created_by LEFT JOIN public.admin_users b ON b.id=d.approved_by
        ${lifecycleInstalled ? sql`LEFT JOIN ${lifecycleTable} e ON e.draft_id=d.id` : sql``}
        WHERE d.kind=${audience} AND d.published_id IS NULL
          ${lifecycleInstalled ? (archive ? sql`AND e.id IS NOT NULL` : sql`AND e.id IS NULL`) : sql``}
        ORDER BY d.updated_at DESC,d.id DESC
        LIMIT 51 OFFSET ${parse(offset, req.query.offset ?? 0)}`)).rows : [];
      const scheduled = scheduleInstalled ? (await tx.execute(sql`SELECT v.id,v.version,v.effective_from
        FROM public.business_onboarding_agreement_versions v WHERE v.kind=${audience} AND v.effective_from>statement_timestamp()
          AND NOT ${agreementCancelled(sql`v.id`, lifecycleInstalled)} ORDER BY v.effective_from`)).rows : [];
      return { installed, scheduleInstalled, lifecycleInstalled, serverNow, scheduled, canManageOthers: req.admin!.role === "super_admin", writesEnabled: agreementWritesEnabled(), canPrepare, canApprove, canPublish, canViewAcceptances, actor,
        drafts: drafts.slice(0, 50), more: drafts.length > 50 };
    }));
  }));

  app.get(path + "/drafts/:id", role, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    if (!await agreementWorkflowInstalled(db)) throw new AgreementError(404, "Agreement draft not found.");
    const schedule = await agreementScheduleInstalled(db);
    const lifecycle = schedule && await agreementLifecycleInstalled(db);
    const { rows } = await db.execute(sql`SELECT d.*,a.username AS author,b.username AS approver,
      ${lifecycle ? sql`e.to_state AS status,e.successor_id,` : sql``} statement_timestamp() AS server_now
      FROM public.business_onboarding_agreement_drafts d
      LEFT JOIN public.admin_users a ON a.id=d.created_by LEFT JOIN public.admin_users b ON b.id=d.approved_by
      ${lifecycle ? sql`LEFT JOIN ${lifecycleTable} e ON e.draft_id=d.id` : sql``}
      WHERE d.id=${id}`);
    if (!rows[0]) throw new AgreementError(404, "Agreement draft not found.");
    return res.json({ ...rows[0], timeline: lifecycle ? await timeline(id) : undefined });
  }));

  app.get(path + "/:id", role, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const workflow = await agreementWorkflowInstalled(db);
    const schedule = workflow && await agreementScheduleInstalled(db);
    const lifecycle = schedule && await agreementLifecycleInstalled(db);
    const { rows } = await db.execute(sql`SELECT v.id,v.kind,v.version,v.terms,v.content_digest,v.effective_from,v.approved_by,
      v.policy_reference, ${workflow ? sql`d.created_at,d.created_by,a.username AS author,d.submitted_at,d.approved_at,
        d.approval_reference,d.published_at,coalesce(d.published_by,v.approved_by) AS published_by` : sql`v.approved_by AS published_by`},
      p.username AS publisher, b.username AS approver,
      ${schedule ? sql`d.superseded_scheduled_ids, replacement.published_id AS superseded_by, next.version AS superseded_by_version` : sql`NULL::uuid AS superseded_by`},
      statement_timestamp() AS server_now,
      (SELECT count(*)::integer FROM public.business_onboarding_acceptances accepted WHERE accepted.agreement_id=v.id) AS acceptances,
      CASE ${lifecycle ? sql`WHEN cancellation.id IS NOT NULL THEN 'Schedule cancelled'` : sql``}
        ${schedule ? sql`WHEN replacement.published_id IS NOT NULL THEN 'Schedule replaced'` : sql``}
        WHEN v.effective_from>statement_timestamp() THEN 'Scheduled'
        WHEN EXISTS (SELECT 1 FROM public.business_onboarding_agreement_versions newer
          WHERE newer.kind=v.kind AND newer.effective_from>v.effective_from AND newer.effective_from<=statement_timestamp()
          ${schedule ? sql`AND NOT ${agreementCancelled(sql`newer.id`, lifecycle)}` : sql``}) THEN 'Superseded'
        ELSE 'Effective' END AS status
      FROM public.business_onboarding_agreement_versions v
      ${workflow ? sql`LEFT JOIN public.business_onboarding_agreement_drafts d ON d.published_id=v.id
        LEFT JOIN public.admin_users a ON a.id=d.created_by` : sql``}
      ${schedule ? sql`LEFT JOIN public.business_onboarding_agreement_drafts replacement
        ON replacement.published_id IS NOT NULL AND v.id=ANY(replacement.superseded_scheduled_ids)
        LEFT JOIN public.business_onboarding_agreement_versions next ON next.id=replacement.published_id` : sql``}
      ${lifecycle ? sql`LEFT JOIN ${lifecycleTable} cancellation ON cancellation.version_id=v.id` : sql``}
      LEFT JOIN public.admin_users b ON b.id=v.approved_by
      LEFT JOIN public.admin_users p ON p.id=${workflow ? sql`coalesce(d.published_by,v.approved_by)` : sql`v.approved_by`}
      WHERE v.id=${id} AND v.kind IN ('partner','rider')`);
    const record = rows[0];
    if (!record) throw new AgreementError(404, "Agreement version not found.");
    return res.json({ ...record, timeline: lifecycle ? await timeline(id) : undefined, integrityVerified: digest(String(record.terms)) === record.content_digest });
  }));

  app.get(path + "/:id/acceptances", role, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const pageOffset = parse(offset, req.query.offset ?? 0);
    const rows = await db.transaction(async tx => {
      if (!await hasAccess(tx, req.admin!.adminId, "onboarding.read_evidence")) {
        throw new AgreementError(403, "Your account needs onboarding evidence access to view applicants who accepted.");
      }
      const version = (await tx.execute(sql`SELECT id FROM public.business_onboarding_agreement_versions
        WHERE id=${id} AND kind IN ('partner','rider')`)).rows[0];
      if (!version) throw new AgreementError(404, "Agreement version not found.");
      return (await tx.execute(sql`SELECT t.case_id,v.id AS agreement_id,v.version,t.content_digest,t.identity_revision,t.accepted_at,
        coalesce(p.name,r.name) AS applicant_name
        FROM public.business_onboarding_acceptances t
        JOIN public.business_onboarding_agreement_versions v ON v.id=t.agreement_id
        JOIN public.business_onboarding_cases c ON c.id=t.case_id
        LEFT JOIN public.chefs p ON p.id=c.chef_id LEFT JOIN public.delivery_personnel r ON r.id=c.rider_id
        WHERE t.agreement_id=${id} ORDER BY t.accepted_at DESC,t.case_id,t.identity_revision DESC LIMIT 51 OFFSET ${pageOffset}`)).rows;
    });
    return res.json({ acceptances: rows.slice(0, 50), more: rows.length > 50 });
  }));

  app.post(path + "/drafts", role, endpoint(async (req, res) => {
    const input = parse(content.extend({ id: uuid, kind }).strict(), req.body);
    const actor = req.admin!.adminId;
    const hash = digest(input.terms);
    const created = await db.transaction(async tx => {
      await permitWrite(tx, actor, "agreements.prepare");
      const installed = await agreementScheduleInstalled(tx);
      const targets = reviewedTargets(input, installed);
      const inserted = await tx.execute(sql`INSERT INTO public.business_onboarding_agreement_drafts (id,kind,terms,content_digest,effective_from,created_by
        ${installed ? sql`,superseded_scheduled_ids` : sql``}) VALUES (${input.id},${input.kind},${input.terms},${hash},${input.effectiveFrom},${actor}
        ${installed ? sql`,${targets}` : sql``}) ON CONFLICT (id) DO NOTHING RETURNING id`);
      if (inserted.rows.length) return true;
      const existing = await tx.execute(sql`SELECT 1 FROM public.business_onboarding_agreement_drafts
        WHERE id=${input.id} AND created_by=${actor} AND revision=1 AND kind=${input.kind}
          AND content_digest=${hash} AND effective_from IS NOT DISTINCT FROM ${input.effectiveFrom}::timestamptz
          ${installed ? sql`AND superseded_scheduled_ids=${targets}` : sql``}`);
      if (!existing.rows.length) throw new AgreementError(409, "This draft request already exists. Close the editor and refresh the drafts list.");
      return false;
    });
    return res.status(created ? 201 : 200).json({ id: input.id, revision: 1 });
  }));

  app.patch(path + "/drafts/:id", role, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(content.merge(revision).strict(), req.body);
    const actor = req.admin!.adminId;
    const updated = await db.transaction(async tx => {
      await permitWrite(tx, actor, "agreements.prepare");
      const installed = await agreementScheduleInstalled(tx);
      const targets = reviewedTargets(input, installed);
      const lifecycle = installed && await agreementLifecycleInstalled(tx);
      return (await tx.execute(sql`UPDATE public.business_onboarding_agreement_drafts
        SET terms=${input.terms},content_digest=${digest(input.terms)},effective_from=${input.effectiveFrom},revision=revision+1,updated_at=statement_timestamp()
        ${installed ? sql`,superseded_scheduled_ids=${targets}` : sql``}
        WHERE id=${id} AND created_by=${actor} AND submitted_at IS NULL AND revision=${input.revision} AND content_digest=${input.digest}
          ${lifecycle ? sql`AND NOT EXISTS (SELECT 1 FROM ${lifecycleTable} e WHERE e.draft_id=business_onboarding_agreement_drafts.id)` : sql``}
        RETURNING id,revision`)).rows[0];
    });
    if (!updated) throw new AgreementError(409, "This draft changed or was submitted. Refresh it before saving.");
    return res.json(updated);
  }));

  for (const change of draftActions) {
    app.post(path + "/drafts/:id/" + change.route, role, endpoint(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const input = parse(changeRequest.extend({ revision: revision.shape.revision }).strict(), req.body);
      const actor = req.admin!.adminId;
      const result = await db.transaction(async tx => {
        await permitWrite(tx, actor, change.capability);
        await requireLifecycle(tx);
        const source = (await tx.execute(sql`SELECT * FROM public.business_onboarding_agreement_drafts WHERE id=${id} FOR UPDATE`)).rows[0];
        if (!source) throw new AgreementError(404, "Agreement draft not found.");
        if (change.action !== "return_for_revision" && source.created_by !== actor && req.admin!.role !== "super_admin") {
          throw new AgreementError(403, "Only the draft author or a Super Admin may take this step.");
        }
        if (source.content_digest !== input.digest || digest(String(source.terms)) !== input.digest) {
          throw new AgreementError(409, "Open the current terms before continuing.");
        }
        const existing = (await tx.execute(sql`SELECT * FROM ${lifecycleTable} WHERE draft_id=${id}`)).rows[0];
        if (existing && existing.source_revision === input.revision) return replay(existing, input, actor, change.action);
        const state = source.published_id ? "Published" : source.approved_at ? "Approved" : source.submitted_at ? "Under review" : "Draft";
        if (existing || source.revision !== input.revision || state !== change.from) {
          throw new AgreementError(409, "This draft changed. Refresh it before taking another action.");
        }
        const successor = change.action === "discard" ? null : randomUUID();
        if (successor) await tx.execute(sql`INSERT INTO public.business_onboarding_agreement_drafts
          (id,kind,terms,content_digest,effective_from,created_by,superseded_scheduled_ids)
          SELECT ${successor},kind,terms,content_digest,effective_from,created_by,superseded_scheduled_ids
          FROM public.business_onboarding_agreement_drafts WHERE id=${id}`);
        return (await tx.execute(sql`INSERT INTO ${lifecycleTable}
          (id,action,draft_id,successor_id,source_revision,actor_id,reason,from_state,to_state)
          VALUES (${input.operationId},${change.action},${id},${successor},${input.revision},${actor},${input.reason},${change.from},${change.to})
          RETURNING *`)).rows[0];
      });
      return res.json(result);
    }));
  }

  app.post(path + "/:id/cancel", role, endpoint(async (req, res) => {
    const id = parse(uuid, req.params.id);
    const input = parse(changeRequest.strict(), req.body);
    const actor = req.admin!.adminId;
    const result = await db.transaction(async tx => {
      await permitWrite(tx, actor, "agreements.publish");
      await requireLifecycle(tx);
      const version = (await tx.execute(sql`SELECT kind,content_digest FROM public.business_onboarding_agreement_versions
        WHERE id=${id} AND kind IN ('partner','rider')`)).rows[0];
      if (!version) throw new AgreementError(404, "Agreement version not found.");
      if (version.content_digest !== input.digest) throw new AgreementError(409, "Refresh the published agreement before cancelling its schedule.");
      await lockAgreementSchedule(tx, parse(kind, version.kind));
      const existing = (await tx.execute(sql`SELECT * FROM ${lifecycleTable} WHERE version_id=${id}`)).rows[0];
      if (existing) return replay(existing, input, actor, "cancel");
      return (await tx.execute(sql`INSERT INTO ${lifecycleTable}
        (id,action,version_id,actor_id,reason,from_state,to_state)
        VALUES (${input.operationId},'cancel',${id},${actor},${input.reason},'Scheduled','Schedule cancelled') RETURNING *`)).rows[0];
    });
    return res.json(result);
  }));

  for (const [action, capability] of [["submit", "agreements.prepare"], ["approve", "agreements.approve"], ["publish", "agreements.publish"]] as const) {
    app.post(path + "/drafts/:id/" + action, role, endpoint(async (req, res) => {
      const id = parse(uuid, req.params.id);
      const proof = action === "approve" ? parse(approval, req.body) : undefined;
      const input = proof ?? parse(action === "publish" ? publication : revision.strict(), req.body);
      const actor = req.admin!.adminId;
      const result = await db.transaction(async tx => {
        await permitWrite(tx, actor, capability);
        const draft = (await tx.execute(sql`SELECT * FROM public.business_onboarding_agreement_drafts WHERE id=${id} FOR UPDATE`)).rows[0];
        if (!draft) throw new AgreementError(404, "Agreement draft not found.");
        if (draft.content_digest !== input.digest || digest(String(draft.terms)) !== input.digest) {
          throw new AgreementError(409, "The terms changed. Open the current preview before continuing.");
        }
        if (action === "publish" && draft.published_id && Number(draft.revision) === input.revision + 1) {
          return (await tx.execute(sql`SELECT id,version FROM public.business_onboarding_agreement_versions WHERE id=${draft.published_id}`)).rows[0];
        }
        if (draft.revision !== input.revision || draft.published_id) throw new AgreementError(409, "This agreement has moved to a new step. Refresh to continue.");
        const lifecycle = await agreementLifecycleInstalled(tx);
        if (lifecycle && (await tx.execute(sql`SELECT 1 FROM ${lifecycleTable} WHERE draft_id=${id}`)).rows.length) {
          throw new AgreementError(409, "This draft is archived. Open its timeline to find the editable revision.");
        }
        const audience = parse(kind, draft.kind);
        if (action === "submit") {
          if (draft.created_by !== actor) throw new AgreementError(403, "Only the draft author can submit it for review.");
          if (draft.submitted_at) throw new AgreementError(409, "This agreement is already in review.");
          await lockAgreementSchedule(tx, audience);
          await validateSchedule(tx, id, audience, lifecycle);
          return (await tx.execute(sql`UPDATE public.business_onboarding_agreement_drafts SET submitted_at=statement_timestamp(),
            updated_at=statement_timestamp(),revision=revision+1 WHERE id=${id} RETURNING id,revision`)).rows[0];
        }
        if (action === "approve") {
          if (!draft.submitted_at || draft.approved_at) throw new AgreementError(409, "Open a submitted agreement awaiting approval.");
          if (draft.created_by === actor) throw new AgreementError(403, "A different authorized Admin must approve these terms.");
          await lockAgreementSchedule(tx, audience);
          await validateSchedule(tx, id, audience, lifecycle);
          return (await tx.execute(sql`UPDATE public.business_onboarding_agreement_drafts SET approved_at=statement_timestamp(),approved_by=${actor},
            approval_reference=${proof!.reference},updated_at=statement_timestamp(),revision=revision+1 WHERE id=${id} RETURNING id,revision`)).rows[0];
        }
        if (!draft.approved_at) throw new AgreementError(409, "The agreement needs independent approval before publishing.");
        await lockAgreementSchedule(tx, audience);
        await validateSchedule(tx, id, audience, lifecycle);
        const version = (await tx.execute(sql`INSERT INTO public.business_onboarding_agreement_versions
          (id,kind,version,terms,content_digest,effective_from,approved_by)
          SELECT d.id,d.kind,coalesce((SELECT max(v.version) FROM public.business_onboarding_agreement_versions v WHERE v.kind=d.kind),0)+1,
            d.terms,d.content_digest,coalesce(d.effective_from,statement_timestamp()),d.approved_by
          FROM public.business_onboarding_agreement_drafts d
          WHERE d.id=${id}
          ON CONFLICT DO NOTHING RETURNING id,version`)).rows[0];
        if (!version) throw new AgreementError(409, "This exact scheduled time is already reserved. Revise the time and submit it for independent review.");
        await tx.execute(sql`UPDATE public.business_onboarding_agreement_drafts SET published_at=coalesce(
          CASE WHEN effective_from IS NULL THEN (SELECT effective_from FROM public.business_onboarding_agreement_versions WHERE id=${id}) END,
          statement_timestamp()),published_by=${actor},
          published_id=${id},updated_at=statement_timestamp(),revision=revision+1 WHERE id=${id}`);
        return version;
      });
      return res.json(result);
    }));
  }
}
