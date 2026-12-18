import { z } from "zod";
import type { PoolClient } from "pg";
const money = z.number().int().min(0).max(100000000);
export const plan = z
  .object({
    name: z.string().trim().min(1).max(70),
    effective: z.string().regex(/^20\d\d-(0[1-9]|1[012])$/),
    frequency: z.enum(["monthly", "annual"]),
    status: z.enum(["draft", "simulation", "ended"]),
    allowance: z.number().int().min(0).max(1000000),
    trialDays: z.number().int().min(0).max(365),
    base: money,
    perOrder: money,
    perMessage: money,
    overage: z.enum(["charge", "waive"]),
    features: z.array(z.enum(["ordering", "support", "analytics", "qr"])).max(4),
  })
  .strict();
export const month = (d = new Date()) => d.toISOString().slice(0, 7);
const start = (p: string) => p + "-01T00:00:00Z";
export function estimate(
  t: z.infer<typeof plan> | undefined,
  period: string,
  counts: Record<string, number>,
  adjust: Record<string, number>,
) {
  const free = t?.allowance ?? 0;
  const over = Math.max(0, (counts.completed || 0) - free);
  const months = t
    ? (+period.slice(0, 4) - +t.effective.slice(0, 4)) * 12 + +period.slice(-2) - +t.effective.slice(-2)
    : 0;
  const base = t?.status === "simulation" && (t.frequency === "monthly" || months % 12 === 0) ? t.base : 0;
  const orders = t?.status === "simulation" && t.overage === "charge" ? over * t.perOrder : 0;
  const messages = t?.status === "simulation" ? (counts.out || 0) * t.perMessage : 0;
  const total = base + orders + messages;
  const outstanding = total - (adjust.credit || 0) - (adjust.payment || 0) + (adjust.refund || 0);
  if (![total, outstanding].every(Number.isSafeInteger)) throw Error("amount");
  return {
    base,
    orders,
    messages,
    over,
    total,
    outstanding,
    contribution: adjust.cost == null ? null : total - (adjust.credit || 0) - adjust.cost,
    state: outstanding > 0 ? "outstanding" : outstanding < 0 ? "credit" : "balanced",
  };
}
export async function statement(db: PoolClient, id: string, period: string) {
  const since = start(period);
  const { rows: versions } = await db.query(
    "SELECT terms FROM wa_plan_versions WHERE connection_id=$1 AND effective_at<=$2 ORDER BY effective_at DESC LIMIT 25",
    [id, since],
  );
  const t = versions.map((v) => plan.parse(v.terms)).find((p) => p.status !== "draft");
  const trial = t ? new Date(Date.parse(start(t.effective)) + t.trialDays * 86400000) : new Date(since);
  const { rows } = await db.query(
    `SELECT kind,count(*)::int n, count(*) FILTER(WHERE occurred_at>=$3)::int billable,
   sum(amount_paise)::text amount FROM wa_usage WHERE connection_id=$1 AND occurred_at>=$2::timestamptz
   AND occurred_at<(($2::timestamptz AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC' GROUP BY kind`,
    [id, since, trial],
  );
  const {
    rows: [traffic],
  } = await db.query(
    `SELECT count(distinct conversation_id) FILTER (WHERE kind='in')::int conversations,
   count(distinct conversation_id) FILTER (WHERE kind='CART_REVIEW')::int carts,
   count(distinct conversation_id) FILTER (WHERE kind='CART_REVIEW' AND NOT EXISTS
    (SELECT 1 FROM wa_usage o WHERE o.connection_id=u.connection_id AND o.conversation_id=u.conversation_id AND o.kind='order'))::int abandoned
   FROM wa_usage u WHERE connection_id=$1 AND occurred_at>=$2::timestamptz
   AND occurred_at<(($2::timestamptz AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC'`,
    [id, since],
  );
  const { rows: entries } = await db.query(
    "SELECT kind,sum(paise) amount FROM wa_preview_entries WHERE connection_id=$1 AND period=$2 GROUP BY kind",
    [id, period + "-01"],
  );
  const adjust = Object.fromEntries(entries.map((a) => [a.kind, Number(a.amount)]));
  const categories = (
    await db.query(
      `SELECT kind,category,count(*)::int n FROM wa_usage
 WHERE connection_id=$1 AND occurred_at>=$2::timestamptz AND occurred_at<(($2::timestamptz AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC'
 AND kind IN ('in','out') GROUP BY kind,category ORDER BY kind,category`,
      [id, since],
    )
  ).rows;
  const count = Object.fromEntries(rows.map((a) => [a.kind, a.n]));
  const amount = Object.fromEntries(rows.map((a) => [a.kind, Number(a.amount)]));
  const usage = Object.fromEntries(rows.map((a) => [a.kind, a.billable]));
  const fees = estimate(t && trial > new Date(since) ? { ...t, base: 0 } : t, period, usage, adjust);
  return { count, amount, traffic, adjust, usage, versions, terms: t, fees, categories };
}
