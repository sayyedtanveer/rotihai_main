import { and, eq, sql } from 'drizzle-orm';
import { db, subscriptions, subscriptionDeliveryLogs as logs } from '@shared/db';

export class PreparationConflict extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export const serviceDay = (value: Date) => value.toISOString().slice(0, 10);
export const assignmentRevision = (subscription: {chefId: string | null; chefAssignedAt: Date | null}, log?: {chefOverrideId: string | null}) =>
  JSON.stringify([subscription.chefId, subscription.chefAssignedAt?.toISOString(), log?.chefOverrideId ?? null]);

export async function prepareOccurrence(key: string, chefId: string, input: {
  status: 'preparing' | 'prepared'; serviceDate?: string; occurrenceId?: string;
  subscriptionId?: string; deliverySlotId?: string; assignmentRevision?: string;
}) {
  const today = serviceDay(new Date());
  if (input.serviceDate && input.serviceDate !== today) throw new PreparationConflict(409, 'Delivery is outside the current service day.');
  return db.transaction(async tx => {
    // Resolve legacy GET id (log or subscription), then lock parent before occurrence.
    const [identified] = await tx.select().from(logs).where(eq(logs.id, key));
    const [parentByPath] = await tx.select({id: subscriptions.id}).from(subscriptions).where(eq(subscriptions.id, key));
    if (identified && parentByPath) throw new PreparationConflict(409, 'Ambiguous delivery identifier.');
    const parentId = identified?.subscriptionId ?? key;
    if (input.subscriptionId && input.subscriptionId !== parentId) throw new PreparationConflict(409, 'Subscription mismatch.');
    const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, parentId)).for('update');
    if (!sub) throw new PreparationConflict(404, 'Delivery not found.');
    const rows = await tx.select().from(logs).where(and(eq(logs.subscriptionId, sub.id), sql` ${logs.date}::date = ${today}::date `)).for('update');
    if (rows.length > 1) throw new PreparationConflict(409, 'Ambiguous delivery occurrence.');
    const log = rows[0];
    const exactId = input.occurrenceId ?? identified?.id;
    if ((input.occurrenceId && identified && input.occurrenceId !== identified.id) || (exactId && log?.id !== exactId)) {
      throw new PreparationConflict(404, 'Delivery not found.');
    }
    if ((log?.chefOverrideId ?? sub.chefId) !== chefId) throw new PreparationConflict(404, 'Delivery not found.');
    if (input.deliverySlotId && input.deliverySlotId !== sub.deliverySlotId) throw new PreparationConflict(409, 'Delivery slot changed.');
    if (input.assignmentRevision && input.assignmentRevision !== assignmentRevision(sub, log)) {
      throw new PreparationConflict(409, 'Delivery changed. Refresh and try again.');
    }
    if (sub.status !== 'active' || !sub.isPaid || sub.remainingDeliveries <= 0 || serviceDay(sub.nextDeliveryDate) !== today ||
      (sub.startDate && serviceDay(sub.startDate) > today) || (sub.endDate && serviceDay(sub.endDate) < today) || log?.skipReason) {
      throw new PreparationConflict(409, 'Delivery is not eligible for preparation.');
    }
    const current = log?.status ?? 'scheduled';
    if (log && current === input.status) return log;
    if ((current === 'scheduled' ? 'preparing' : current === 'preparing' ? 'prepared' : null) !== input.status) {
      throw new PreparationConflict(409, 'Invalid preparation transition.');
    }
    const [updated] = log
      ? await tx.update(logs).set({status:input.status, updatedAt:new Date()}).where(and(eq(logs.id, log.id), eq(logs.status, log.status))).returning()
      : await tx.insert(logs).values({subscriptionId:sub.id, date:new Date(today + 'T00:00:00Z'), time:sub.nextDeliveryTime ?? '09:00', status:input.status}).onConflictDoNothing().returning();
    if (!updated) throw new PreparationConflict(409, 'Delivery changed. Refresh and try again.');
    await tx.execute(sql`INSERT INTO chef_preparation_outbox (occurrence_id, status, chef_id) VALUES (${updated.id}, ${input.status}, ${chefId}) ON CONFLICT DO NOTHING`);
    return updated;
  });
}
