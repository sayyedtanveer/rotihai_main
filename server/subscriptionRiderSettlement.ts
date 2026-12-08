import { requireApprovedPayoutEvidence, ReviewError } from "./payoutEvidence";
import { db, sql } from "@shared/db";
import { deliveryPersonnel, subscriptionDeliveryLogs, subscriptions } from "@shared/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Express } from "express";
import { requireAdminOrManager, requireSuperAdmin, type AuthenticatedAdminRequest } from "./adminAuth";
import { HybridDeliveryError } from "@shared/hybridDeliveryExecution";
import { respondHybridDeliveryError } from "./hybridDeliveryRoutes";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function installed(tx: Pick<Tx, "execute">) {
  const result = await tx.execute(sql`SELECT to_regclass('public.subscription_rider_agreements') IS NOT NULL
    AND to_regclass('public.subscription_rider_events') IS NOT NULL AS ready`);
  return result.rows[0]?.ready === true;
}
function conflict(message: string): never {
  throw new HybridDeliveryError(409, "SUBSCRIPTION_RIDER_CONFLICT", message);
}

// Serializes with agreement approval (subscription row first), then with existing delivery-log edits.
export async function completeCoveredSubscriptionDrop(dropId: string, subscriptionId: string, riderId: string, notes?: string) {
  if (!await installed(db)) return undefined;
  return db.transaction(async tx => {
    const [subscription] = await tx.select().from(subscriptions).where(eq(subscriptions.id, subscriptionId)).for("update");
    if (!subscription) return undefined;
    const [log] = await tx.select().from(subscriptionDeliveryLogs).where(eq(subscriptionDeliveryLogs.id, dropId)).for("update");
    if (!log || log.subscriptionId !== subscriptionId) conflict("The scheduled delivery changed. Refresh and try again.");
    const agreement = (await tx.execute(sql`
      SELECT a.payout_paise, a.funded_drops,
        (d.date::date <= (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date
          AND d.date::date >= s.start_date::date AND (s.end_date IS NULL OR d.date::date <= s.end_date::date)) AS due
      FROM subscription_rider_agreements a JOIN subscription_delivery_logs d ON d.subscription_id = a.subscription_id
      JOIN subscriptions s ON s.id = a.subscription_id
      WHERE a.subscription_id = ${subscriptionId} AND d.id = ${dropId} AND a.effective_date <= d.date::date`)).rows[0];
    if (!agreement) return undefined;
    if (log.deliveryPersonId !== riderId) throw new HybridDeliveryError(403, "SUBSCRIPTION_RIDER_NOT_ASSIGNED", "This drop belongs to another rider.");
    if (log.status === "delivered") {
      const prior = await tx.execute(sql`SELECT 1 FROM subscription_rider_events
        WHERE drop_id = ${dropId} AND kind = 'earned' AND rider_id = ${riderId}`);
      if (prior.rows.length) return log;
      conflict("An earlier delivery has no earned entry for this agreement. Contact support.");
    }
    const [rider] = await tx.select({ active: deliveryPersonnel.isActive }).from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.id, riderId)).for("update");
    if (!rider?.active || log.status !== "out_for_delivery" || !subscription.isPaid || subscription.status !== "active" ||
      subscription.remainingDeliveries <= 0 || agreement.due !== true) {
      conflict("This drop is not an active, due, prepaid assignment.");
    }
    const used = await tx.execute(sql`SELECT count(*) AS count FROM subscription_rider_events
      WHERE subscription_id = ${subscriptionId} AND kind = 'earned'`);
    if (Number(used.rows[0]?.count) >= Number(agreement.funded_drops)) conflict("The approved subscription rider funding is exhausted.");
    const now = new Date();
    const history = Array.isArray(subscription.deliveryHistory) ? subscription.deliveryHistory : [];
    const date = log.date.toISOString();
    const next = (await tx.execute(sql`SELECT date FROM subscription_delivery_logs WHERE subscription_id = ${subscriptionId}
      AND date > ${log.date} AND status NOT IN ('delivered','missed','skipped') ORDER BY date LIMIT 1`)).rows[0]?.date;
    await tx.execute(sql`SELECT set_config('rotihai.subscription_rider_completion', ${dropId}, true)`);
    const [updated] = await tx.update(subscriptionDeliveryLogs).set({
      status: "delivered", notes: notes || log.notes, updatedAt: now,
    }).where(eq(subscriptionDeliveryLogs.id, dropId)).returning();
    await tx.update(subscriptions).set({
      lastDeliveryDate: log.date, remainingDeliveries: subscription.remainingDeliveries - 1,
      ...(next instanceof Date ? { nextDeliveryDate: next } : {}), updatedAt: now,
      deliveryHistory: [...history.filter(item => (item as { date?: string } | null)?.date?.slice(0, 10) !== date.slice(0, 10)),
        { date, status: "delivered", notes: "Delivered by delivery personnel" }],
    }).where(eq(subscriptions.id, subscriptionId));
    await tx.execute(sql`INSERT INTO subscription_rider_events
      (drop_id, subscription_id, rider_id, operation_id, kind, amount_paise, actor_id)
      VALUES (${dropId}, ${subscriptionId}, ${riderId}, 'delivered:v1', 'earned', ${agreement.payout_paise}, ${riderId})`);
    return updated;
  });
}

const bank = z.string().trim().regex(/^bank:[A-Za-z0-9._-]{8,100}$/);
const amount = z.number().int().min(1).max(2147483647);
const audited = { evidenceReviewed: z.literal(true) };
const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve_agreement"), effectiveDate: z.string().date(),
    payoutPaise: amount, fundedDrops: z.number().int().min(1).max(10000),
    fundingPaise: z.number().int().positive().safe(), reference: z.string().trim().min(8).max(120), ...audited }).strict(),
  z.object({ type: z.literal("record_paid"), dropId: z.string().min(1).max(160), reference: bank,
    operationId: z.string().regex(/^[A-Za-z0-9._:-]{8,160}$/), amountPaise: amount, ...audited }).strict(),
  z.object({ type: z.literal("record_reversal"), dropId: z.string().min(1).max(160),
    reference: z.string().trim().regex(/^adjustment:[A-Za-z0-9._-]{8,100}$/),
    operationId: z.string().regex(/^[A-Za-z0-9._:-]{8,160}$/), amountPaise: amount,
    reason: z.string().trim().min(1).max(500), ...audited }).strict(),
]);

export function registerSubscriptionRiderReconciliation(app: Express) {
  const route = "/api/admin/subscriptions/:subscriptionId/rider-reconciliation";
  app.get(route, requireAdminOrManager(), async (req, res) => {
    try {
      if (!await installed(db)) return res.status(503).json({ message: "Subscription reconciliation schema is unavailable." });
      const id = req.params.subscriptionId;
      const agreement = await db.execute(sql`SELECT *, effective_date::text AS effective_day FROM subscription_rider_agreements WHERE subscription_id = ${id}`);
      const events = await db.execute(sql`SELECT * FROM subscription_rider_events WHERE subscription_id = ${id} ORDER BY created_at, operation_id`);
      const drops = await db.execute(sql`SELECT drop_id, rider_id,
        sum(amount_paise) FILTER (WHERE kind = 'earned') AS earned,
        COALESCE(sum(amount_paise) FILTER (WHERE kind = 'paid'), 0) AS paid,
        COALESCE(sum(amount_paise) FILTER (WHERE kind = 'reversed'), 0) AS reversed
        FROM subscription_rider_events WHERE subscription_id = ${id} GROUP BY drop_id, rider_id ORDER BY drop_id`);
      return res.json({
        agreement: agreement.rows[0] ?? null, events: events.rows,
        canRecord: (req as AuthenticatedAdminRequest).admin?.role === "super_admin",
        enrollmentOpen: process.env.ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED === "true" &&
          ["development", "test"].includes(process.env.NODE_ENV ?? ""),
        drops: drops.rows.map(row => ({
          id: String(row.drop_id), riderId: String(row.rider_id), earnedPaise: Number(row.earned),
          paidPaise: Number(row.paid), reversedPaise: Number(row.reversed),
          outstandingPaise: Math.max(0, Number(row.earned) - Number(row.paid) - Number(row.reversed)),
          recoverablePaise: Math.max(0, Number(row.paid) + Number(row.reversed) - Number(row.earned)),
        })),
      });
    } catch (error) { return respondHybridDeliveryError(res, error); }
  });
  app.post(route, requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    try {
      const reqCommand = commandSchema.safeParse(req.body);
      if (!reqCommand.success) return res.status(400).json({ message: "Enter a supported action and attest to reviewed evidence." });
      if (!await installed(db)) return res.status(503).json({ message: "Subscription reconciliation schema is unavailable." });
      const c = reqCommand.data;
      const id = req.params.subscriptionId;
      const actor = req.admin!.adminId;
      const reference = c.reference.toLowerCase();
      const result = await db.transaction(async tx => {
        const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, id)).for("update");
        if (!sub) throw new HybridDeliveryError(404, "SUBSCRIPTION_NOT_FOUND", "Subscription was not found.");
        const existing = (await tx.execute(sql`SELECT *, effective_date::text AS effective_day FROM subscription_rider_agreements WHERE subscription_id = ${id}`)).rows[0];
        if (c.type === "approve_agreement") {
          if (existing) {
            if (existing.approval_reference === reference && Number(existing.payout_paise) === c.payoutPaise &&
              Number(existing.funded_drops) === c.fundedDrops && Number(existing.funding_paise) === c.fundingPaise &&
              existing.effective_day === c.effectiveDate) return { replayed: true };
            conflict("A different agreement already exists for this subscription.");
          }
          if (process.env.ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED !== "true" ||
              !["development", "test"].includes(process.env.NODE_ENV ?? "")) {
            throw new HybridDeliveryError(403, "SUBSCRIPTION_RIDER_DISABLED", "Subscription rider agreement enrollment is disabled.");
          }
          const paidPaise = sub.finalAmount == null ? 0 : (sub.finalAmount + (sub.walletAmountUsed ?? 0)) * 100;
          const future = await tx.execute(sql`SELECT count(*) AS count FROM subscription_delivery_logs
            WHERE subscription_id = ${id} AND date::date >= ${c.effectiveDate}::date
              AND status IN ('scheduled','preparing','prepared','accepted_by_delivery','out_for_delivery')`);
          const today = (await tx.execute(sql`SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date)::text AS day`)).rows[0]?.day;
          if (!sub.isPaid || sub.status !== "active" || typeof today !== "string" || c.effectiveDate < today ||
              c.fundedDrops > sub.remainingDeliveries || c.fundedDrops > Number(future.rows[0]?.count) ||
              !Number.isSafeInteger(paidPaise) || c.fundingPaise > paidPaise || c.payoutPaise * c.fundedDrops > c.fundingPaise) {
            conflict("Verify the active prepaid plan, upcoming funded drops and saved collection before approval.");
          }
          await tx.execute(sql`INSERT INTO subscription_rider_agreements
            (subscription_id, effective_date, payout_paise, funded_drops, funding_paise, plan_paid_paise, approval_reference, approved_by)
            VALUES (${id}, ${c.effectiveDate}::date, ${c.payoutPaise}, ${c.fundedDrops}, ${c.fundingPaise}, ${paidPaise}, ${reference}, ${actor})`);
          return { replayed: false };
        }
        const events = await tx.execute(sql`SELECT * FROM subscription_rider_events WHERE drop_id = ${c.dropId} AND subscription_id = ${id}`);
        const earned = events.rows.find(row => row.kind === "earned");
        if (!earned) conflict("There is no earned payout for this drop.");
        const kind = c.type === "record_paid" ? "paid" : "reversed";
        const reason = c.type === "record_reversal" ? c.reason : null;
        const replay = events.rows.find(row => row.operation_id === c.operationId);
        if (replay) {
          if (replay.kind !== kind || replay.reference !== reference || Number(replay.amount_paise) !== c.amountPaise ||
              replay.actor_id !== actor || replay.reason !== reason) conflict("This operation ID belongs to another entry.");
          return { replayed: true };
        }
        if (kind === "paid") {
          try {
            await requireApprovedPayoutEvidence(tx, { actorId: actor, scope: "subscription_rider",
              sourceId: c.dropId, amountPaise: c.amountPaise, reference });
          } catch (error) {
            if (error instanceof ReviewError) throw new HybridDeliveryError(error.status, "BANK_RECONCILIATION_REQUIRED", error.message);
            throw new HybridDeliveryError(503, "BANK_RECONCILIATION_UNAVAILABLE", "Payout reconciliation is temporarily unavailable.");
          }
        }
        const sum = (type: string) => events.rows.filter(row => row.kind === type).reduce((total, row) => total + Number(row.amount_paise), 0);
        const effective = Number(earned.amount_paise) - sum("reversed");
        if (c.amountPaise > (kind === "paid" ? effective - sum("paid") : effective)) conflict("This entry exceeds the remaining liability.");
        const key = kind === "paid" ? "record_paid:" + reference : "record_refund:" + reference;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(21707, hashtext(${key}))`);
        const used = await tx.execute(sql`SELECT 1 FROM subscription_rider_events WHERE lower(reference) = ${reference}
          UNION ALL SELECT 1 FROM hybrid_delivery_events WHERE lower(financial_reference) = ${key}`);
        if (used.rows.length) conflict("This financial reference is already recorded.");
        await tx.execute(sql`INSERT INTO subscription_rider_events
          (drop_id, subscription_id, rider_id, operation_id, kind, amount_paise, reference, actor_id, reason)
          VALUES (${c.dropId}, ${id}, ${earned.rider_id}, ${c.operationId}, ${kind}, ${c.amountPaise}, ${reference}, ${actor}, ${reason})`);
        return { replayed: false };
      });
      return res.json(result);
    } catch (error) {
      const cause = (error as { cause?: { code?: string }; code?: string })?.cause ?? error;
      if ((cause as { code?: string })?.code === "23505") return res.status(409).json({ message: "Reference or agreement already exists." });
      return respondHybridDeliveryError(res, error);
    }
  });
}

