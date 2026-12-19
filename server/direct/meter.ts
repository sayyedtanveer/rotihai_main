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
    metaCost: z.literal("actual").optional(),
    overage: z.enum(["charge", "waive"]),
    features: z.array(z.enum(["ordering", "support", "analytics", "qr"])).max(4)
      .refine(values => new Set(values).size === values.length),
  })
  .strict().refine(t=>!t.metaCost || (t.perMessage===0 && t.trialDays===0 && t.base===0 &&
    t.allowance===0 && t.perOrder===500 && t.overage==="charge" && t.frequency==="monthly"));
export const month = (d = new Date()) => d.toISOString().slice(0, 7);
const start = (p: string) => p + "-01T00:00:00Z";
export function estimate(
  t: z.infer<typeof plan> | undefined,
  period: string,
  counts: Record<string, number>,
  adjust: Record<string, number>,
  actualPaise = 0,
) {
  const free = t?.allowance ?? 0;
  const over = Math.max(0, (counts.completed || 0) - free);
  const months = t
    ? (+period.slice(0, 4) - +t.effective.slice(0, 4)) * 12 + +period.slice(-2) - +t.effective.slice(-2)
    : 0;
  const base = t?.status === "simulation" && (t.frequency === "monthly" || months % 12 === 0) ? t.base : 0;
  const orders = t?.status === "simulation" && t.overage === "charge" ? over * t.perOrder : 0;
  const messages = t?.status === "simulation" ? (t.metaCost==="actual" ? actualPaise : (counts.out || 0) * t.perMessage) : 0;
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
  // Do not allow a long series of drafts to hide the last effective plan.
  const current = versions.find(v=>v.terms.status!=="draft") ?? (versions.length===25 ?
    (await db.query(`SELECT terms FROM wa_plan_versions WHERE connection_id=$1 AND effective_at<=$2
       AND terms->>'status'<>'draft' ORDER BY effective_at DESC LIMIT 1`, [id,since])).rows[0] : undefined);
  const t = current ? plan.parse(current.terms) : undefined;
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
   count(distinct conversation_id) FILTER (WHERE kind='HUMAN_HANDOVER')::int handovers,
   count(distinct conversation_id) FILTER (WHERE kind='CART_REVIEW' AND EXISTS
    (SELECT 1 FROM wa_usage o WHERE o.connection_id=u.connection_id AND o.conversation_id=u.conversation_id
      AND o.kind='order' AND o.occurred_at>=u.occurred_at
      AND o.occurred_at<(($2::timestamptz AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC'))::int converted,
   count(*) FILTER (WHERE kind='out' AND cost_paise IS NULL)::int AS "unknownCosts",
   sum(cost_paise) FILTER (WHERE kind='out')::text AS "recordedCost"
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
  const {unknownCosts,recordedCost,...funnel}=traffic;
  const actual = count.meta_actual===1 ? amount.meta_actual :
    !unknownCosts && recordedCost!=null ? Number(recordedCost) : null;
  const applies=t?.metaCost==="actual" && t.status==="simulation";
  const messaging = { missing:unknownCosts, recordedPaise:actual, pending:applies && actual===null && !!count.out };
  const fees = estimate(t && trial > new Date(since) ? { ...t, base: 0 } : t, period, usage, adjust,actual ?? 0);
  // A chat with several cart reviews still counts once.
  funnel.abandoned=funnel.carts-funnel.converted;
  const preview = {
    enabled: t?.status==="simulation" ? t.features : [],
    trialUntil: t?.trialDays ? trial.toISOString() : null,
    includedUsed: Math.min(usage.completed??0,t?.allowance??0),
    remaining: Math.max(0,(t?.allowance??0)-(usage.completed??0)),
  };
  return { count, amount, traffic:funnel, adjust, usage, versions, terms: t, fees, categories, messaging, preview };
}

// Reconcile only existing usage sources. A missing receipt is never inferred from a message.
export async function statementReview(db:PoolClient, id:string, period:string) {
  const {rows:[totals]}=await db.query(
    `SELECT count(*)::int checked,
       count(*) FILTER(WHERE w.order_id IS NULL OR o.id IS NULL
         OR o.billing_snapshot->>'orderSource' IS DISTINCT FROM 'WHATSAPP'
         OR round(o.total*100) IS DISTINCT FROM u.amount_paise
         OR (u.kind='completed' AND (o.delivered_at IS NULL OR o.status::text IS DISTINCT FROM 'delivered'))
       )::int exceptions
     FROM wa_usage u JOIN wa_connections c ON c.id=u.connection_id
       LEFT JOIN wa_checkouts w ON w.connection_id=u.connection_id AND w.order_id=u.source AND w.conversation_id=u.conversation_id
       LEFT JOIN orders o ON o.id=w.order_id AND o.chef_id=c.chef_id AND o.user_id=w.customer_id
     WHERE u.connection_id=$1 AND u.kind IN ('order','paid','completed','cancelled')
       AND u.occurred_at>=$2::timestamptz
       AND u.occurred_at<(($2::timestamptz AT TIME ZONE 'UTC')+interval '1 month') AT TIME ZONE 'UTC'`,
    [id,start(period)]);
  const {rows}=await db.query(
    `SELECT kind,paise::int paise,created_at FROM wa_preview_entries
     WHERE connection_id=$1 AND period=$2 ORDER BY created_at DESC,id DESC LIMIT 21`,[id,period+"-01"]);
  return {...totals, entries:rows.slice(0,20), more:rows.length>20};
}
