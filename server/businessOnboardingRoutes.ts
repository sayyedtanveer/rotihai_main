import { classify, guide, metrics, type Metric } from "@shared/operationsGuide";
import { managedChoices, onBusinessSetup } from "./businessSwitchState";
import { Router } from "express";
import { onboardingRuntimeEnabled } from "./hostedQaPolicy";
import { randomUUID } from "node:crypto";
import type { Express } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { availableDraftActions, draftCommand, draftInput, newDraftInput, nextDraftState, onboardingRequirements, type DraftState } from "./businessOnboardingPolicy";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { hashPassword } from "./deliveryAuth";
import { hybridDeliveryOn, validateNewChefType } from "./adminHybridDelivery";
import { riderPhoneMatch } from "./adminRiderRecords";
import { deliveryPersonnel } from "@shared/schema";
import { HybridPolicyError } from "@shared/hybridDeliveryPolicy";
import { invalidateCachePrefix } from "./cache";
import { eligibleDecisionAdmins, hasAssistedIntake, hasDecisionPermission, onboardingActivationBlockers, onboardingDecisionContext, passport, type Case } from "./businessReadiness";
import { localQaEvidenceRequest, localQaInstalled, localQaState } from "./localQaOnboarding";

import { currentNamedAccess } from "./adminAccessPolicy";

const caseIdSchema = z.string().uuid();
const approvalQueues = ["my_action", "independent", "all", "completed"] as const;
type ApprovalQueue = typeof approvalQueues[number];
type QueueCase = Case & { localQa?: boolean; invited?: boolean; ever_invited?: boolean; pending_since?: string };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function approvalQueueItem(tx: Tx, record: QueueCase, options: {
  guided: boolean; roster: boolean; actor: string; canChangeDraft: boolean; readinessInstalled: boolean; qaWritable: boolean;
  permissions: { review: boolean; approve: boolean };
}) {
  let snapshot: Awaited<ReturnType<typeof passport>> | undefined;
  const load = async () => snapshot ??= await passport(tx, record);
  let assigned: string[] = [];
  let eligible = false;
  let label: string;
  let mine = false;
  let independent = false;
  let qaPhase: string | undefined;
  let completed = record.state === "rejected" || ["approved", "active", "suspended"].includes(record.approval_state);
  if (record.state === "rejected") label = "Application closed";
  else if (record.approval_state === "active") label = "Operationally active";
  else if (record.approval_state === "suspended") label = "Activation suspended";
  else if (record.state === "draft" || record.state === "needs_correction" || record.state === "submitted") {
    label = { draft: "Prepare application for review", needs_correction: "Applicant correction needed", submitted: "Start application review" }[record.state];
    if (record.localQa && record.state === "draft" && options.readinessInstalled) {
      const readiness = await load();
      label = readiness.agreement ? "Complete the local QA checklist" : "Awaiting effective agreement";
    }
    mine = options.canChangeDraft && (!record.localQa || options.qaWritable) && record.state === "submitted";
  } else if (!options.readinessInstalled) {
    label = "Readiness checks are unavailable";
  } else {
    const readiness = await load();
    const activationBlockers = (record.approval_state === "approved" || (record.chef_id && readiness.ready)) ? await onboardingActivationBlockers(tx, record, readiness) : [];
    eligible = readiness.ready && !activationBlockers.length && !readiness.localQa;
    const decision = await onboardingDecisionContext(tx, record, readiness, { ...options, activationBlockers });
    if (options.roster && decision.permission) {
      const roster = await eligibleDecisionAdmins(tx,decision.permission,decision.independent ? decision.reviewerIds : []);
      assigned = roster.assignedAdmins.map(a=>a.name);
    }
    if (readiness.localQa) {
      const qa = readiness.localQa;
      qaPhase = qa.phase;
      if (qa.phase === "local_qa_activate") {
        label = "Local QA completed";
        completed = true;
      } else if (qa.missing.length > 0) {
        label = readiness.agreement ? "Complete the local QA checklist" : "Awaiting effective agreement";
      } else if (qa.next === "local_qa_approve") {
        label = "Independent QA approval";
        independent = true;
        mine = decision.canApprove;
      } else if (qa.next === "local_qa_activate") {
        label = "Complete local QA acceptance";
        mine = decision.canActivate;
        completed = true;
      } else {
        label = "Review the local QA checklist";
        mine = decision.canReview;
      }
    } else if (record.approval_state === "approved") {
      label = "Approved, check activation readiness";
      mine = decision.canActivate;
    } else if (readiness.ready) {
      label = "Independent onboarding approval";
      independent = true;
      mine = decision.canApprove;
    } else {
      label = "Review evidence and readiness";
      mine = decision.canReview && readiness.steps.some(step => step.status === "submitted");
    }
  }
  const approvalQueue = mine ? "my_action" : independent ? "independent" : completed ? "completed" : "waiting";
  const matches: Record<ApprovalQueue, boolean> = { all: true, my_action: mine, independent, completed };
  const data = options.guided && options.readinessInstalled ? await load() : undefined;
  const checks = data?.steps ?? [];
  const tags = classify(record.state,record.approval_state,checks,independent,eligible,!!record.invited);
  const path = guide(!!record.rider_id,checks,record.state,record.approval_state);
  const owner = record.approval_state==="suspended" ? "Supervisor" : completed && record.approval_state!=="approved" ? "Closed" : independent ? "Independent approver" :
    tags.includes("applicant") ? "Applicant" : record.state==="draft" ? "Intake team" :
    record.approval_state==="approved" ? "Activation team" : "Reviewer";
  if(options.roster && record.state==="submitted" && options.readinessInstalled){
    assigned=(await eligibleDecisionAdmins(tx,"onboarding.review",[])).assignedAdmins.map(a=>a.name);
  }
  const progress = data && !data.localQa ? {
    assigned, title:path.stages[path.current].title, verified:checks.filter(c=>c.status==="verified").length,
    total:checks.length, owner, method:data.assisted ? "Admin-assisted" : record.ever_invited ? "Invited" : "Method not recorded"
  } : undefined;
  return { tags, item: { ...record, progress, approvalQueue, approvalQueueLabel: label, qaPhase }, matches };
}

class DraftError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function reply(error: unknown) {
  if (error instanceof DraftError || error instanceof HybridPolicyError) return { status: error.status, message: error.message };
  const databaseError = error as { code?: string; cause?: { code?: string } } | null;
  if ((databaseError?.cause?.code ?? databaseError?.code) === "23505") {
    return { status: 409, message: "An application or record already exists. Open it from the applications queue." };
  }
  return { status: 503, message: "Onboarding drafts are temporarily unavailable." };
}

export function registerBusinessOnboardingRoutes(app: Express) {
  const writesEnabled = () => (managedChoices() || process.env.ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED === "true") &&
    onboardingRuntimeEnabled(process.env);

  const route = "/api/admin/business-operations/onboarding";
  const manager = requireAdminOrManager();

  app.get(route, manager, async (req: AuthenticatedAdminRequest, res) => {
    const filters = z.object({
      guided: z.enum(["queue","counts"]).optional(),
      metric: z.custom<Metric>(value=>typeof value==="string" && Object.hasOwn(metrics,value)).optional(),
      openSubjectId: z.string().trim().min(1).max(160).optional(),
      search: z.string().trim().max(100).optional(),
      tab: z.enum(["pending","awaiting_review","correction","approved","compliance","readiness","activation"]).optional(),
      kind: z.enum(["partner","rider"]).optional(),
      order: z.enum(["newest","oldest"]).optional(),
      approvalQueue: z.enum(approvalQueues).optional(),
      offset: z.coerce.number().int().min(0).max(100000).optional(),
    }).safeParse(req.query);
    if (!filters.success) return res.status(400).json({ message: "Choose valid application filters." });
    try {
      const { guided,metric,search,tab,order,kind,approvalQueue,offset = 0 } = filters.data;
      const { openSubjectId } = filters.data;
      if (openSubjectId && !kind) return res.status(400).json({ message: "Choose a Partner or Rider profile." });
      // Match the same role, record and open-state predicate as the two unique indexes.
      const openProfile = !openSubjectId ? sql`true` : kind === "partner"
        ? sql`c.chef_id = ${openSubjectId} AND c.state <> 'rejected'`
        : sql`c.rider_id = ${openSubjectId} AND c.state <> 'rejected'`;
      const approval = sql`coalesce(to_jsonb(c)->>'approval_state','pending')`;
      const kindFilter = kind === "partner" ? sql`c.chef_id IS NOT NULL` : kind === "rider" ? sql`c.rider_id IS NOT NULL` : sql`true`;
      const state = tab === "awaiting_review" ? sql`c.state IN ('submitted','under_review') AND ${approval}='pending'` :
        tab === "activation" ? sql`${approval} = 'approved'` :
        tab === "compliance" ? sql`c.state IN ('submitted','under_review','needs_correction') AND ${approval} = 'pending'` :
        tab === "approved" ? sql`${approval} IN ('approved','active')` :
        tab === "correction" ? sql`c.state = 'needs_correction' AND ${approval} <> 'active'` :
        tab === "pending" ? sql`c.state IN ('draft','submitted','under_review') AND ${approval} = 'pending'` : sql`true`;
      const queueState = approvalQueue === "independent" ? sql`c.state='under_review' AND ${approval}='pending'` :
        approvalQueue === "completed" ? sql`(c.state IN ('under_review','rejected') OR ${approval} IN ('approved','active','suspended'))` :
        approvalQueue === "my_action" ? sql`(c.state IN ('submitted','under_review') AND ${approval} IN ('pending','approved'))` : sql`true`;
      const direction = order === "oldest" ? sql`ASC` : sql`DESC`;
      const list = (limit: number, qaInstalled = false, withInvites = false) => sql`SELECT c.*, coalesce(chef.name,rider.name) AS subject_name
        ${qaInstalled ? sql`,(qa.case_id IS NOT NULL) AS "localQa"` : sql``}
${withInvites ? sql`,EXISTS (SELECT 1 FROM public.business_onboarding_invites i WHERE i.case_id=c.id AND i.revoked_at IS NULL AND i.expires_at>now()) AS invited,
          EXISTS (SELECT 1 FROM public.business_onboarding_invites i WHERE i.case_id=c.id) AS ever_invited,
          (SELECT max(e.created_at) FROM public.business_onboarding_events e WHERE e.case_id=c.id) AS pending_since` : sql``}
        FROM public.business_onboarding_cases c LEFT JOIN public.chefs chef ON chef.id=c.chef_id
        LEFT JOIN public.delivery_personnel rider ON rider.id=c.rider_id
        ${qaInstalled ? sql`LEFT JOIN public.business_onboarding_local_qa qa ON qa.case_id=c.id` : sql``}
        WHERE ${state} AND ${queueState} AND ${kindFilter} AND ${openProfile} AND
          (${search ?? ""}='' OR strpos(lower(concat_ws(' ',chef.name,rider.name,chef.phone,rider.phone,c.id,c.chef_id,c.rider_id)),lower(${search ?? ""}))>0)
        ORDER BY CASE WHEN ${tab ?? ""}='pending' AND c.state='draft' THEN 1 ELSE 0 END,
          c.updated_at ${direction},c.id ${direction} LIMIT ${limit} OFFSET ${offset}`;
      res.set("Cache-Control", "no-store");
      if (!approvalQueue) return res.json({ cases: (await db.execute(list(50))).rows });
      return res.json(await db.transaction(async tx => {
        const installed = (await tx.execute(sql`SELECT
          to_regclass('public.business_onboarding_agreement_versions') IS NOT NULL
          AND to_regclass('public.business_onboarding_reviews') IS NOT NULL
          AND to_regclass('public.business_onboarding_submissions') IS NOT NULL
          AND to_regclass('public.business_onboarding_acceptances') IS NOT NULL
          AND to_regclass('public.business_onboarding_evidence') IS NOT NULL
          AND to_regclass('public.business_operations_permissions') IS NOT NULL AS readiness`)).rows[0];
        const actor = req.admin!.adminId;
        const readinessInstalled = installed?.readiness === true;
        const permissions = { review: readinessInstalled && await hasDecisionPermission(tx, actor, "review"),
          approve: readinessInstalled && await hasDecisionPermission(tx, actor, "approve") };
        const options = { guided: !!guided, roster: guided==="queue", actor, canChangeDraft: writesEnabled() && permissions.review, readinessInstalled,
          qaWritable: localQaEvidenceRequest(req), permissions };
        // Filter before returning the page. A cursor tracks the candidates examined even when some do not match.
        const pageSize = 20;
        const rows = (await tx.execute<QueueCase>(list(pageSize + 1, await localQaInstalled(tx), !!guided && readinessInstalled))).rows;
        const page = await Promise.all(rows.slice(0, pageSize).map(record => approvalQueueItem(tx, record, options)));
        if (guided==="counts") {
          const counts: Partial<Record<Metric,number>> = {};
          for (const {tags} of page) for (const tag of tags) counts[tag]=(counts[tag]??0)+1;
          return {counts, nextOffset:rows.length>pageSize ? offset+pageSize : undefined};
        }
        return {
          cases: page.filter(entry => entry.matches[approvalQueue] && (!metric || entry.tags.includes(metric))).map(entry => entry.item),
          ...(rows.length > pageSize && offset + pageSize <= 100000 ? { nextOffset: offset + pageSize } : {}),
        };
      }));
    } catch (error) {
      const failure = reply(error);
      return res.status(failure.status).json({ message: failure.message });
    }
  });

  app.get(route + "/:id", manager, async (req, res) => {
    const id = caseIdSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Invalid onboarding case ID." });
    try {
      const data = await db.transaction(async tx => {
        const record = (await tx.execute(sql`SELECT c.*, coalesce(chef.name,rider.name) AS subject_name,
          chef.chef_type AS business_type FROM public.business_onboarding_cases c
          LEFT JOIN public.chefs chef ON chef.id=c.chef_id
          LEFT JOIN public.delivery_personnel rider ON rider.id=c.rider_id
          WHERE c.id = ${id.data} FOR SHARE OF c`)).rows[0];
        if (!record) throw new DraftError(404, "Onboarding draft not found.");
        const history = (await tx.execute(sql`SELECT revision, action, from_state, to_state, reason, actor_id, created_at
          FROM public.business_onboarding_events WHERE case_id = ${record.id} ORDER BY revision`)).rows;
        const auth = req as AuthenticatedAdminRequest;
        const qa = await localQaState(tx, String(record.id), undefined, true);
        const canReview = writesEnabled() && await hasDecisionPermission(tx, auth.admin!.adminId, "review") &&
          (!qa || localQaEvidenceRequest(req) && qa.phase !== "local_qa_activate") &&
          record.approval_state !== "approved" && record.approval_state !== "active";
        const qaPhase = qa && record.state === "under_review" ? (await passport(tx, record as unknown as Case)).localQa?.phase : undefined;
        const assisted = await hasAssistedIntake(tx, String(record.id));
        return { case: { ...record, localQa: Boolean(qa), qaPhase }, history,
          availableActions: canReview ? availableDraftActions(record.state as DraftState).filter(action => !assisted || action !== "submit") : [] };
      });
      res.set("Cache-Control", "no-store");
      return res.json(data);
    } catch (error) {
      const failure = reply(error);
      return res.status(failure.status).json({ message: failure.message });
    }
  });

  if (!writesEnabled()) {
    if(process.env.ROTIHAI_HOSTED_QA==="true" && !managedChoices()) {
      const late=Router();
      app.use(late);
      onBusinessSetup(()=>{if(writesEnabled()) installDrafts(late as unknown as Express);});
    }
    return;
  }
  installDrafts(app);
  function installDrafts(app:Express) {

  app.post(route, manager, async (req: AuthenticatedAdminRequest, res) => {
    const input = draftInput.safeParse(req.body);
    const fresh = newDraftInput.safeParse(req.body);
    if (!input.success && !fresh.success) {
      return res.status(400).json({ message: "Check the name, 10-digit phone number, and the required application details." });
    }

    try {
      const newDraft = fresh.data;
      const draft = input.data ?? (newDraft?.kind === "rider"
        ? { kind: "rider" as const, subjectId: newDraft.caseId, mode: newDraft.mode }
        : { kind: "partner" as const, subjectId: newDraft!.caseId });
      const actor = req.admin!.adminId;
      const caseId = newDraft?.caseId ?? randomUUID();
      const passwordHash = newDraft?.kind === "rider" ? await hashPassword(newDraft.initialPassword) : undefined;
      const record = await db.transaction(async tx => {
        if (newDraft) {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:" + caseId},0))`);
          const existing = (await tx.execute(sql`SELECT c.*,e.actor_id AS maker,
            coalesce(chef.name,rider.name) AS subject_name,coalesce(chef.phone,rider.phone) AS phone,
            chef.chef_type,chef.category_id FROM public.business_onboarding_cases c
            JOIN public.business_onboarding_events e ON e.case_id=c.id AND e.revision=1
            LEFT JOIN public.chefs chef ON chef.id=c.chef_id
            LEFT JOIN public.delivery_personnel rider ON rider.id=c.rider_id WHERE c.id=${caseId}`)).rows[0];
          if (existing) {
            const matches = existing.maker === actor && existing.subject_name === newDraft.name && existing.phone === newDraft.phone &&
              (newDraft.kind === "partner" ? existing.chef_id === caseId && existing.chef_type === newDraft.businessType &&
                existing.category_id === newDraft.categoryId : existing.rider_id === caseId && existing.rider_mode === newDraft.mode);
            if (!matches) throw new DraftError(409, "This draft request was already used. Open the existing application or start a new one.");
            const { maker: _maker, phone: _phone, chef_type: _type, category_id: _category, ...result } = existing;
            return result;
          }
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:" + newDraft.kind + ":" + newDraft.phone},0))`);
          if (newDraft.kind === "partner") {
            if (!["home", "restaurant"].includes(newDraft.businessType)) {
              if (!hybridDeliveryOn()) throw new DraftError(409, "Approve this business type in Delivery Management first.");
              await validateNewChefType(newDraft.businessType);
            }
            const category = (await tx.execute(sql`SELECT id FROM public.categories WHERE id=${newDraft.categoryId} FOR SHARE`)).rows[0];
            if (!category) throw new DraftError(400, "Select an existing food category.");
            if ((await tx.execute(sql`SELECT id FROM public.chefs WHERE regexp_replace(phone,'[^0-9]','','g')
                IN (${newDraft.phone}, ${"91" + newDraft.phone}) LIMIT 1`)).rows.length) {
              throw new DraftError(409, "A Partner already uses this phone number. Attach the existing record to an application.");
            }
            await tx.execute(sql`INSERT INTO public.chefs
              (id,name,phone,description,image,rating,review_count,category_id,chef_type,is_active,onboarding_required)
              VALUES (${draft.subjectId},${newDraft.name},${newDraft.phone},'','','0',0,${newDraft.categoryId},${newDraft.businessType},false,true)`);
          } else {
            const duplicate = await tx.select({ id: deliveryPersonnel.id }).from(deliveryPersonnel)
              .where(riderPhoneMatch(newDraft.phone)).limit(1);
            if (duplicate.length) {
              throw new DraftError(409, "A rider already uses this mobile number. Find their application or select their existing rider record.");
            }
            await tx.execute(sql`INSERT INTO public.delivery_personnel (id,name,phone,password_hash,status,is_active,onboarding_required)
              VALUES (${draft.subjectId},${newDraft.name},${newDraft.phone},${passwordHash},'offline',false,true)`);
          }
        }
        const source = draft.kind === "partner"
          ? sql`SELECT is_active, onboarding_required FROM public.chefs WHERE id = ${draft.subjectId} FOR UPDATE`
          : sql`SELECT is_active FROM public.delivery_personnel WHERE id = ${draft.subjectId} FOR UPDATE`;
        const subject = (await tx.execute(source)).rows[0];
        if (!subject) throw new DraftError(404, "The selected record does not exist.");
        // Preserve a pre-rollout kitchen's trading status until the reviewed activation.
        // Never accept a legacy marker from an HTTP request.
        const liveLegacy = draft.kind === "partner" && !newDraft &&
          subject.is_active === true && subject.onboarding_required === false;
        if (!liveLegacy && subject.is_active !== false) throw new DraftError(409, "This active record cannot start a new application. Check existing applications.");

        const inserted = (await tx.execute(sql`INSERT INTO public.business_onboarding_cases
          (id, chef_id, rider_id, rider_mode, requirements)
          VALUES (${caseId}, ${draft.kind === "partner" ? draft.subjectId : null},
            ${draft.kind === "rider" ? draft.subjectId : null}, ${draft.kind === "rider" ? draft.mode : null},
            ${JSON.stringify(onboardingRequirements(draft))}::jsonb)
          ON CONFLICT DO NOTHING RETURNING *`)).rows[0];

        if (!inserted) throw new DraftError(409, "An open application already exists for this record.");
        if (draft.kind === "partner" && !newDraft && !liveLegacy) {
          await tx.execute(sql`UPDATE public.chefs SET onboarding_required=true WHERE id=${draft.subjectId}`);
        }
        await tx.execute(sql`INSERT INTO public.business_onboarding_events
          (case_id, revision, action, to_state, actor_id)
          VALUES (${caseId}, 1, 'create', 'draft', ${actor})`);
        return inserted;
      });
      if (draft.kind === "partner") {
        invalidateCachePrefix("chefs");
        invalidateCachePrefix("pincode-");
        invalidateCachePrefix("products");
      }
      return res.status(201).json({ case: record });
    } catch (error) {
      const failure = reply(error);
      return res.status(failure.status).json({ message: failure.message });
    }
  });

  app.post(route + "/:id/actions", manager, async (req: AuthenticatedAdminRequest, res) => {
    const id = caseIdSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ message: "Invalid onboarding case ID." });
    const input = draftCommand.safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Select a valid review action and reason." });

    try {
      const { action, reason, revision, operationId } = input.data;
      const actor = req.admin!.adminId;
      const data = await db.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended('rotihai.admin.access', 0))`);
        const allowed = await currentNamedAccess(tx, actor, "onboarding.review");
        if (allowed === false || (allowed === null && !(await tx.execute(sql`SELECT 1 FROM public.business_operations_permissions
          WHERE admin_id=${actor} AND permission='review'`)).rows.length)) {
          throw new DraftError(403, "Your assigned roles need the Onboarding review permission.");
        }
        const record = (await tx.execute(sql`SELECT * FROM public.business_onboarding_cases
          WHERE id = ${id.data} FOR UPDATE`)).rows[0];
        if (!record) throw new DraftError(404, "Onboarding draft not found.");
        const qa = await localQaState(tx, String(record.id), undefined, true);
        if (qa && !localQaEvidenceRequest(req)) throw new DraftError(403, "Use the authorized local QA environment for this application.");
        const prior = (await tx.execute(sql`SELECT action, reason, revision, actor_id FROM public.business_onboarding_events
          WHERE case_id = ${record.id} AND operation_id = ${operationId}`)).rows[0];
        if (prior) {
          if (prior.action !== action || prior.reason !== (reason ?? null) ||
              prior.revision !== revision + 1 || prior.actor_id !== actor) {
            throw new DraftError(409, "This operation ID has already been used for a different decision.");
          }
          return { case: record, replayed: true, reference: operationId };
        }

        if (qa?.phase === "local_qa_activate") throw new DraftError(409, "This QA acceptance is complete.");
        if (action === "submit" && await hasAssistedIntake(tx, String(record.id))) {
          throw new DraftError(409, "The applicant must verify their mobile, accept the current agreement and submit this application.");
        }
        if (record.approval_state === "active" || record.approval_state === "approved") {
          throw new DraftError(409, "Suspend the current approval before reopening this application.");
        }
        if (record.approval_state === "suspended" && action === "request_correction") {
          await tx.execute(sql`UPDATE public.business_onboarding_cases SET approval_state='pending' WHERE id=${record.id}`);
        }
        const next = nextDraftState(record.state as DraftState, action);
        if (!next || record.revision !== revision) {
          throw new DraftError(409, "The case changed or this action is unavailable. Refresh and try again.");
        }
        const updated = (await tx.execute(sql`UPDATE public.business_onboarding_cases
          SET state = ${next}, revision = revision + 1, updated_at = CURRENT_TIMESTAMP
          WHERE id = ${record.id} RETURNING *`)).rows[0];
        await tx.execute(sql`INSERT INTO public.business_onboarding_events
          (case_id, revision, action, from_state, to_state, reason, actor_id, operation_id)
          VALUES (${record.id}, ${revision + 1}, ${action}, ${record.state}, ${next}, ${reason ?? null},
            ${actor}, ${operationId})`);
        return { case: updated, replayed: false, reference: operationId };
      });
      return res.json(data);
    } catch (error) {
      const failure = reply(error);
      return res.status(failure.status).json({ message: failure.message });
    }
  });
}

}
