import { businessOn, managedChoices, onBusinessSetup } from "./businessSwitchState";
import { pilotRuntime } from "./hostedQaPolicy";
import { currentNamedAccess } from "./adminAccessPolicy";
import { createHash } from "node:crypto";
import type { Express } from "express";
import { db, sql } from "@shared/db";
import { z } from "zod";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { sendOperationsEmail } from "./emailService";

const events = sql`
  SELECT 'case:' || e.case_id || ':' || e.revision AS key, e.case_id, e.created_at,
    CASE WHEN e.action='submit' AND e.from_state='needs_correction' THEN 'resubmitted'
      WHEN e.action='submit' THEN 'submitted'
      ELSE e.action END AS event
  FROM public.business_onboarding_events e
  WHERE e.action IN ('submit','start_review','request_correction','reject')
  UNION ALL
  SELECT 'audit:' || e.id, e.case_id, e.created_at, e.action
  FROM public.business_onboarding_security_events e
  WHERE e.action IN ('application_approved','application_active','application_suspended')
`;

export async function applicantOnboardingTimeline(tx: Pick<typeof db, "execute">, caseId: string) {
  return (await tx.execute(sql`SELECT event,created_at FROM (${events}) journal
    WHERE case_id=${caseId} ORDER BY created_at DESC,key DESC LIMIT 30`)).rows;
}

export function registerOnboardingNotifications(app: Express) {
  const route = "/api/admin/business-operations/notifications";
  const authorize = requireAdminOrManager();
  async function allowed(adminId: string) {
    const review = await currentNamedAccess(db, adminId, "onboarding.review");
    if (review !== null) return review || await currentNamedAccess(db, adminId, "onboarding.approve");
    return (await db.execute(sql`SELECT 1 FROM public.business_operations_permissions
      WHERE admin_id=${adminId} AND permission IN ('review','approve') LIMIT 1`)).rows.length > 0;
  }
  app.get(route, authorize, async (req: AuthenticatedAdminRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const id = req.admin!.adminId;
      const access = await allowed(id);
      if (!access) return res.sendStatus(403);
      const result = await db.execute(sql`WITH visible AS (
        SELECT e.key,e.case_id,e.created_at,e.event,
          CASE WHEN c.rider_id IS NOT NULL THEN 'rider' ELSE 'partner' END AS kind,
          (r.read_at IS NOT NULL) AS read
        FROM (${events}) e JOIN public.business_onboarding_cases c ON c.id=e.case_id
        LEFT JOIN public.business_onboarding_notification_reads r ON r.admin_id=${id} AND r.event_key=e.key
      ), recent AS (SELECT * FROM visible ORDER BY created_at DESC,key DESC LIMIT 40)
      SELECT (SELECT count(*)::int FROM visible WHERE NOT read) AS unread,
        COALESCE((SELECT jsonb_agg(to_jsonb(recent) ORDER BY created_at DESC,key DESC) FROM recent),'[]'::jsonb) AS items`);
      return res.json(result.rows[0]);
    } catch { return res.status(503).json({ message: "Application notifications are unavailable." }); }
  });
  app.post(route + "/read", authorize, async (req: AuthenticatedAdminRequest, res) => {
    res.set("Cache-Control", "private, no-store");
    const key = z.string().regex(/^(?:case:[a-f0-9-]{36}:\d+|audit:\d+)$/).safeParse(req.body?.key);
    if (!key.success) return res.sendStatus(400);
    try {
      const id = req.admin!.adminId;
      const access = await allowed(id);
      if (!access) return res.sendStatus(403);
      await db.execute(sql`INSERT INTO public.business_onboarding_notification_reads(admin_id,event_key)
        SELECT ${id},key FROM (${events}) e WHERE key=${key.data} ON CONFLICT DO NOTHING`);
      return res.json({ read: true });
    } catch { return res.status(503).json({ message: "Could not update application notifications." }); }
  });
}

export function startOnboardingEmailDelivery() {
  if (!pilotRuntime()) return;
  if (!managedChoices() && process.env.ROTIHAI_ONBOARDING_EMAIL_ENABLED !== "true") {
    onBusinessSetup(startOnboardingEmailDelivery);
    return;
  }
  const recipients = [...new Set((process.env.ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS ?? "")
    .split(",").map(email => email.trim().toLowerCase()).filter(Boolean))];
  const sender = process.env.ROTIHAI_ONBOARDING_EMAIL_FROM ?? "";
  const start = process.env.ROTIHAI_ONBOARDING_EMAIL_START_AT ?? "";
  const origin = z.string().url().safeParse(process.env.ROTIHAI_ONBOARDING_ADMIN_ORIGIN);
  if (!process.env.RESEND_API_KEY || !origin.success || !z.string().email().safeParse(sender).success ||
      !z.string().datetime({offset:true}).safeParse(start).success ||
      !recipients.length || recipients.some(email => !z.string().email().safeParse(email).success) ||
      new URL(origin.data).protocol !== "https:") {
    console.warn("[onboarding-email] Configure RESEND_API_KEY, an HTTPS admin origin, authorized recipients, sender and start timestamp.");
    return;
  }
  const adminOrigin = origin.data;
  let running = false;
  async function drain() {
    if (running || !businessOn("email")) return;
    running = true;
    try {
      await deliverOnboardingEmail({ recipients, sender, start, adminOrigin }, sendOperationsEmail);
    } catch { console.warn("[onboarding-email] Delivery queue unavailable. Check the onboarding notification schema."); }
    finally { running = false; }
  }
  const interval = setInterval(() => void drain(), 5000);
  interval.unref();
}

type DeliverySettings = { recipients: string[]; sender: string; start: string; adminOrigin: string };

export async function deliverOnboardingEmail(
  { recipients, sender, start, adminOrigin }: DeliverySettings,
  send: typeof sendOperationsEmail,
) {
  for (const recipient of recipients) {
    await db.execute(sql`INSERT INTO public.business_onboarding_email_deliveries(case_id,revision,recipient)
      SELECT e.case_id,e.revision,${recipient} FROM public.business_onboarding_events e
      WHERE e.action='submit' AND e.created_at>=${start}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_security_events s
          WHERE s.case_id=e.case_id AND s.action='local_qa_identity_evidence_saved') ON CONFLICT DO NOTHING`);
  }
  await db.transaction(async tx => {
    const job = (await tx.execute(sql`SELECT d.*,e.created_at,e.from_state,c.rider_id
      FROM public.business_onboarding_email_deliveries d
      JOIN public.business_onboarding_events e USING(case_id,revision)
      JOIN public.business_onboarding_cases c ON c.id=d.case_id
      WHERE d.accepted_at IS NULL AND d.attempts<8 AND d.next_attempt_at<=now()
        AND d.recipient IN (${sql.join(recipients.map(email => sql`${email}`), sql`,`)})
        AND NOT EXISTS (SELECT 1 FROM public.business_onboarding_security_events s
          WHERE s.case_id=d.case_id AND s.action='local_qa_identity_evidence_saved')
      ORDER BY d.next_attempt_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`)).rows[0];
    if (!job) return;
    const kind = job.rider_id ? "Rider" : "Partner";
    const review = new URL("/admin/onboarding-drafts", adminOrigin);
    review.searchParams.set("view", job.rider_id ? "rider-readiness" : "partner-readiness");
    review.searchParams.set("case", String(job.case_id));
    const key = createHash("sha256").update([job.case_id,job.revision,job.recipient].join(":")).digest("hex");
    const resent = job.from_state === "needs_correction";
    const providerId = await send({
      from: sender, to: String(job.recipient),
      subject: "RotiHai — " + (resent ? "Resubmitted " : "New ") + kind + " Application",
      text: `${kind} application ${job.case_id}\nSubmitted ${new Date(String(job.created_at)).toISOString()}\nStatus: submitted for review\n${review.href}`,
    }, key).catch(() => null);
    await tx.execute(sql`UPDATE public.business_onboarding_email_deliveries
      SET attempts=attempts+1,
        next_attempt_at=now()+make_interval(secs => LEAST(3600, 30 * (1 << attempts))),
        provider_id=${providerId}, accepted_at=CASE WHEN ${providerId}::text IS NULL THEN NULL ELSE now() END
      WHERE case_id=${job.case_id} AND revision=${job.revision} AND recipient=${job.recipient}`);
  });
}
