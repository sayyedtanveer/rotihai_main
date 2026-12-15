import { businessOn, managedChoices } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import { operationCapability } from "../shared/adminCapabilities";
import { onboardingRuntimeEnabled } from "./hostedQaPolicy";
import type { Express } from "express";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { agreementCancelled, agreementLifecycleInstalled, agreementScheduleInstalled } from "./onboardingAgreements";

export function registerBusinessOperationsStatus(app: Express) {
  const role = requireAdminOrManager();
  app.get("/api/admin/business-operations/status", role, async (req: AuthenticatedAdminRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const { rows } = await db.execute(sql`
        SELECT to_regclass('public.business_onboarding_cases') IS NOT NULL
          AND to_regclass('public.business_onboarding_events') IS NOT NULL AS queue,
          to_regclass('public.business_onboarding_agreement_versions') IS NOT NULL
          AND to_regclass('public.business_onboarding_reviews') IS NOT NULL
          AND to_regclass('public.business_onboarding_invites') IS NOT NULL
          AND to_regclass('public.business_onboarding_acceptances') IS NOT NULL
          AND to_regclass('public.business_onboarding_submissions') IS NOT NULL
          AND to_regclass('public.business_onboarding_evidence') IS NOT NULL
          AND to_regclass('public.business_operations_permissions') IS NOT NULL AS readiness,
          EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.chefs')
            AND attname='onboarding_required' AND NOT attisdropped)
          AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.delivery_personnel')
            AND attname='onboarding_required' AND NOT attisdropped) AS draft_master,
          to_regclass('public.business_onboarding_retention_holds') IS NOT NULL AS retention,
          to_regclass('public.business_finance_permissions') IS NOT NULL AS finance,
          to_regclass('public.business_gst_rules') IS NOT NULL AS gst,
          to_regclass('public.business_invoices') IS NOT NULL AS invoices,
          to_regclass('public.business_settlement_statements') IS NOT NULL AS settlements
      `);
      const pilot = pilotRuntime();
      const onboardingPilot = onboardingRuntimeEnabled(process.env);
      const row = rows[0];
      const draftBlockers = [
        !row.queue && "Apply the reviewed Business Operations schema (02_PARTNER_ONBOARDING.sql).",
        !onboardingPilot && "Draft changes require a local pilot or verified hosted QA onboarding opt-in.",
        !managedChoices() && process.env.ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED !== "true" && "Enable ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED in the onboarding pilot.",
      ].filter(Boolean);
      const reviewBlockers = [
        !row.readiness && "Apply the Partner and Rider onboarding schema (02_PARTNER_ONBOARDING.sql and 03_RIDER_ONBOARDING.sql).",
        !onboardingPilot && "Invitations and reviews require a local pilot or verified hosted QA onboarding opt-in.",
        !managedChoices() && process.env.ROTIHAI_BUSINESS_ONBOARDING_ENABLED !== "true" && "Enable ROTIHAI_BUSINESS_ONBOARDING_ENABLED in the onboarding pilot.",
        !/^[A-Za-z0-9+/]{43}=$/.test(process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY ?? "") &&
          "Configure ROTIHAI_ONBOARDING_EVIDENCE_KEY with a 32-byte base64 key in the onboarding pilot.",
      ].filter(Boolean);
      const reviewWrites = reviewBlockers.length === 0;
      const identity = req.admin!;
      const grants = !reviewWrites ? [] : identity.role === "super_admin" ? [...Object.keys(operationCapability), "publish"] :
        identity.managed ? [
          ...Object.entries(operationCapability).filter(([, key]) => req.adminAccess?.[key]).map(([permission]) => permission),
          ...(req.adminAccess?.["agreements.publish"] ? ["publish"] : []),
        ] : (await db.execute(sql`SELECT permission FROM public.business_operations_permissions
          WHERE admin_id=${identity.adminId}`)).rows.flatMap(row => row.permission === "approve" ? ["approve", "publish"] : [row.permission]);
      return res.json({
        queue: row.queue === true,
        readiness: row.readiness === true,
        draftWrites: draftBlockers.length === 0 && (!identity.managed || !!req.adminAccess?.["onboarding.create"]),
        newSubjectWrites: draftBlockers.length === 0 && row.draft_master === true && (!identity.managed || !!req.adminAccess?.["onboarding.create"]),
        draftBlockers, reviewBlockers, grants,
        reviewWrites,
        retentionWrites: reviewWrites && row.retention === true &&
          /^[A-Za-z0-9:_-]{6,100}$/.test(process.env.ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE ?? "") &&
          /^[1-9]\d{0,4}$/.test(process.env.ROTIHAI_ONBOARDING_RETENTION_DAYS ?? ""),
        finance: row.finance === true,
        financeWrites: row.finance === true && pilot && businessOn("finance",process.env.ROTIHAI_BUSINESS_FINANCE_ENABLED === "true"),
        gst: row.gst === true, invoices: row.invoices === true,
        invoiceIssue: row.invoices === true && pilot && businessOn("finance",process.env.ROTIHAI_BUSINESS_FINANCE_ENABLED === "true") &&
          businessOn("invoices",process.env.ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED === "true"),
        settlements: row.settlements === true,
      });
    } catch {
      return res.status(503).json({ message: "Business operations cannot read the database schema." });
    }
  });

  app.get("/api/admin/business-operations/agreements", role, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const kind = req.query.kind;
    const offset = Number(req.query.offset ?? 0);
    if ((kind !== undefined && kind !== "partner" && kind !== "rider") || !Number.isInteger(offset) || offset < 0 || offset > 100000) {
      return res.status(400).json({ message: "Choose an agreement type and a valid page." });
    }
    try {
      const schema = await db.execute(sql`SELECT to_regclass('public.hybrid_delivery_partner_events') IS NOT NULL AS ready`);
      const hybridAcceptances = schema.rows[0]?.ready === true ? sql`(SELECT count(DISTINCT event.actor_id)::integer
        FROM public.hybrid_delivery_partner_events event WHERE event.agreement_id=v.id AND event.kind='accepted')` : sql`0`;
      const schedule = await agreementScheduleInstalled(db);
      const lifecycle = schedule && await agreementLifecycleInstalled(db);
      const records = await db.execute(sql`SELECT v.id,v.kind,v.version,v.content_digest,v.effective_from,
        v.policy_reference, CASE WHEN v.kind = 'hybrid_delivery' THEN ${hybridAcceptances} ELSE count(a.agreement_id)::integer END AS acceptances,
        CASE ${lifecycle ? sql`WHEN EXISTS (SELECT 1 FROM public.business_onboarding_agreement_lifecycle_events e WHERE e.version_id=v.id) THEN 'Schedule cancelled'` : sql``}
          ${schedule ? sql`WHEN v.kind IN ('partner','rider') AND ${agreementCancelled(sql`v.id`)} THEN 'Schedule replaced'` : sql``}
          WHEN v.kind IN ('partner','rider') AND v.effective_from>statement_timestamp() THEN 'Scheduled'
          WHEN v.effective_from>statement_timestamp() THEN 'Published'
          WHEN v.kind IN ('partner','rider') AND EXISTS (SELECT 1 FROM public.business_onboarding_agreement_versions newer
            WHERE newer.kind=v.kind AND newer.effective_from>v.effective_from AND newer.effective_from<=statement_timestamp()
              ${schedule ? sql`AND NOT ${agreementCancelled(sql`newer.id`, lifecycle)}` : sql``}) THEN 'Superseded'
          ELSE 'Effective' END AS status
        FROM public.business_onboarding_agreement_versions v
        LEFT JOIN public.business_onboarding_acceptances a ON v.id=a.agreement_id
        ${kind ? sql`WHERE v.kind=${kind}` : sql``}
        GROUP BY v.id ORDER BY v.effective_from DESC,v.id DESC LIMIT 101 OFFSET ${offset}`);
      return res.json({ agreements: records.rows.slice(0, 100), more: records.rows.length > 100 });
    } catch {
      return res.status(503).json({ message: "Agreement records are unavailable. Check the onboarding migration." });
    }
  });
}
