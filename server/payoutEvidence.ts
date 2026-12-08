import { currentNamedAccess } from "./adminAccessPolicy";
import type { Express, Response } from "express";
import { db, orders, payoutTransactions, sql } from "@shared/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireAdminOrManager, requireSuperAdmin, type AuthenticatedAdminRequest } from "./adminAuth";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class ReviewError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const sourceId = z.string().trim().min(1).max(160);
const reference = z.string().trim().regex(/^bank:[A-Za-z0-9._-]{8,100}$/).transform(value => value.toLowerCase());
const scope = z.enum(["legacy_payout", "hybrid_vendor", "hybrid_rider", "subscription_rider"]);
const proofInput = z.object({
  sourceId, scope, reference,
  amountPaise: z.number().int().positive().safe().max(2147483647),
  settledAt: z.string().datetime({ offset: true }),
  statementDigest: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

export async function requirePayoutPermission(tx: Tx, actorId: string, permission: "maker" | "checker" | "post") {
  const capability = { maker:"finance.prepare", checker:"finance.approve", post:"finance.execute" }[permission];
  const access = await currentNamedAccess(tx, actorId, capability);
  if (access === true) return;
  if (access === false) throw new ReviewError(403, "Your assigned roles do not grant this payout action.");
  const grant = await tx.execute(sql`SELECT 1 FROM public.business_payout_permissions
    WHERE admin_id = ${actorId} AND permission = ${permission} FOR SHARE`);
  if (!grant.rows.length) throw new ReviewError(403, "This action requires a dedicated payout permission.");
}

export async function requireApprovedPayoutEvidence(
  tx: Tx,
  input: { actorId: string; scope: z.infer<typeof scope>; sourceId: string; amountPaise: number; reference?: string },
) {
  await requirePayoutPermission(tx, input.actorId, "post");
  const ref = input.reference?.toLowerCase();
  const result = await tx.execute(sql`SELECT reference, settled_at FROM public.business_payout_evidence
    WHERE scope = ${input.scope} AND source_id = ${input.sourceId} AND amount_paise = ${input.amountPaise}
      AND checker_id IS NOT NULL AND maker_id <> checker_id
      AND (${ref ?? null}::text IS NULL OR reference = ${ref ?? null})
    LIMIT 2 FOR SHARE`);
  if (result.rows.length !== 1) {
    throw new ReviewError(409, "An independently approved bank reconciliation for this payout is required.");
  }
  const proof = result.rows[0];
  const legacyUse = await tx.execute(sql`SELECT 1 FROM public.payout_transactions WHERE status='paid'
    AND lower(transaction_id) IN (${proof.reference}, replace(${proof.reference},'bank:','')) LIMIT 1`);
  if (legacyUse.rows.length) throw new ReviewError(409, "This reference was posted in the legacy payout ledger.");
  return { reference: String(proof.reference), settledAt: new Date(String(proof.settled_at)) };
}

function respond(res: Response, error: unknown) {
  if (error instanceof ReviewError) return res.status(error.status).json({ message: error.message });
  return res.status(503).json({ message: "Payout reconciliation is temporarily unavailable." });
}

async function markLegacyPaid(tx: Tx, actorId: string, payoutId: string, bankReference?: string) {
  const [payout] = await tx.select().from(payoutTransactions).where(eq(payoutTransactions.id, payoutId)).for("update");
  if (!payout) throw new ReviewError(404, "Payout not found.");
  if (payout.status === "paid") {
    if (bankReference && payout.transactionId !== bankReference) {
      throw new ReviewError(409, "This payout already has a different payment reference.");
    }
    return payout;
  }
  if (payout.status !== "pending") throw new ReviewError(409, "Only a pending payout can be reconciled.");
  const [order] = await tx.select().from(orders).where(eq(orders.id, payout.orderId)).for("share");
  const { hybridManaged } = await import("./hybridDeliveryEngine");
  if (!order || hybridManaged(order) || order.chefId !== payout.chefId) {
    throw new ReviewError(409, "This order cannot be settled through the legacy payout path.");
  }
  const proof = await requireApprovedPayoutEvidence(tx, {
    actorId, scope: "legacy_payout", sourceId: payout.id, amountPaise: payout.amount * 100, reference: bankReference,
  });
  const [updated] = await tx.update(payoutTransactions).set({
    status: "paid", paidAt: proof.settledAt, transactionId: proof.reference,
  }).where(eq(payoutTransactions.id, payout.id)).returning();
  return updated;
}

export function registerPayoutEvidenceRoutes(app: Express) {
  const path = "/api/admin/payouts/reconciliation";
  app.post(path, requireAdminOrManager(), async (req: AuthenticatedAdminRequest, res) => {
    const parsed = proofInput.safeParse(req.body);
    if (!parsed.success || Date.parse(parsed.data.settledAt) > Date.now()) {
      return res.status(400).json({ message: "Enter the bank reference, amount, settlement time and statement digest." });
    }
    const proof = parsed.data;
    const maker = req.admin!.adminId;
    try {
      const created = await db.transaction(async tx => {
        await requirePayoutPermission(tx, maker, "maker");
        if (proof.scope === "legacy_payout") {
          const [payout] = await tx.select().from(payoutTransactions)
            .where(eq(payoutTransactions.id, proof.sourceId)).for("share");
          if (!payout || payout.status !== "pending" || payout.amount * 100 !== proof.amountPaise) {
            throw new ReviewError(409, "The pending payout does not match the evidence.");
          }
        }
        const result = await tx.execute(sql`INSERT INTO public.business_payout_evidence
          (reference, scope, source_id, amount_paise, settled_at, statement_digest, maker_id)
          VALUES (${proof.reference}, ${proof.scope}, ${proof.sourceId}, ${proof.amountPaise}, ${proof.settledAt},
            ${proof.statementDigest}, ${maker}) ON CONFLICT DO NOTHING RETURNING reference`);
        if (result.rows.length) return true;
        const prior = await tx.execute(sql`SELECT 1 FROM public.business_payout_evidence
          WHERE reference = ${proof.reference} AND scope = ${proof.scope} AND source_id = ${proof.sourceId}
            AND amount_paise = ${proof.amountPaise} AND settled_at = ${proof.settledAt}::timestamptz
            AND statement_digest = ${proof.statementDigest} AND maker_id = ${maker}`);
        if (!prior.rows.length) throw new ReviewError(409, "This bank reference is already registered.");
        return false;
      });
      return res.status(created ? 201 : 200).json({ reference: proof.reference });
    } catch (error) {
      return respond(res, error);
    }
  });

  app.post(path + "/approve", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const input = z.object({
      reference, statementDigest: z.string().regex(/^[0-9a-f]{64}$/), beneficiaryMatched: z.literal(true),
    }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Confirm the actual bank statement and beneficiary match." });
    const checker = req.admin!.adminId;
    try {
      await db.transaction(async tx => {
        await requirePayoutPermission(tx, checker, "checker");
        const proof = (await tx.execute(sql`SELECT maker_id, checker_id, statement_digest
          FROM public.business_payout_evidence WHERE reference = ${input.data.reference} FOR UPDATE`)).rows[0];
        if (!proof) throw new ReviewError(404, "Payout evidence not found.");
        if (proof.maker_id === checker) throw new ReviewError(403, "The maker cannot approve this payout.");
        if (proof.statement_digest !== input.data.statementDigest ||
            (proof.checker_id && proof.checker_id !== checker)) {
          throw new ReviewError(409, "The evidence or previous decision does not match.");
        }
        if (proof.checker_id === checker) return;
        await tx.execute(sql`UPDATE public.business_payout_evidence SET checker_id = ${checker}, checked_at = CURRENT_TIMESTAMP
          WHERE reference = ${input.data.reference}`);
      });
      return res.json({ reference: input.data.reference, approved: true });
    } catch (error) {
      return respond(res, error);
    }
  });

  app.post("/api/admin/payouts/mark-paid", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const input = z.object({ payoutId: sourceId, transactionId: reference.optional() }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Select a valid payout and approved bank reference." });
    try {
      const actor = req.admin!.adminId;
      const payout = await db.transaction(async tx => {
        await requirePayoutPermission(tx, actor, "post");
        return markLegacyPaid(tx, actor, input.data.payoutId, input.data.transactionId);
      });
      return res.json(payout);
    } catch (error) {
      return respond(res, error);
    }
  });

  app.post("/api/admin/payouts/mark-paid-bulk", requireSuperAdmin(), async (req: AuthenticatedAdminRequest, res) => {
    const input = z.object({ payoutIds: z.array(sourceId).min(1).max(100) }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ message: "Select up to 100 valid payouts." });
    try {
      const actor = req.admin!.adminId;
      const ids = [...new Set(input.data.payoutIds)].sort();
      await db.transaction(async tx => {
        await requirePayoutPermission(tx, actor, "post");
        for (const id of ids) await markLegacyPaid(tx, actor, id);
      });
      return res.json({ success: true, count: ids.length });
    } catch (error) {
      return respond(res, error);
    }
  });
}
