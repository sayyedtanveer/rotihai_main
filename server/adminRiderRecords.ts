import { eq, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import { db, deliveryPersonnel, orders, subscriptionDeliveryLogs } from "@shared/db";
import { normalizeCustomerPhone } from "./services/customerOtp";

const { passwordHash: _passwordHash, ...publicColumns } = getTableColumns(deliveryPersonnel);
// Read through JSON to support installations that predate the onboarding column.
const onboardingRequired = sql<boolean>`coalesce((to_jsonb(delivery_personnel)->>'onboarding_required')::boolean, false)`;

export class RiderRecordError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function riderPhoneMatch(phone: string) {
  return sql`regexp_replace(${deliveryPersonnel.phone}, '[^0-9]', '', 'g') IN (${phone}, ${"91" + phone})`;
}

export const editRiderRecord = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(1).max(32).optional(),
  email: z.union([z.string().trim().email().max(254), z.literal(""), z.null()]).optional(),
  isActive: z.boolean().optional(),
}).strict().refine(data => Object.keys(data).length > 0, "Choose a rider detail to update.");

type RiderReader = Pick<typeof db, "execute">;

async function applicationId(reader: RiderReader) {
  const installed = await reader.execute(sql`SELECT to_regclass('public.business_onboarding_cases') IS NOT NULL AS ready`);
  return installed.rows[0]?.ready ? sql<string | null>`(
    SELECT id::text FROM public.business_onboarding_cases AS application WHERE rider_id = delivery_personnel.id
    ORDER BY (to_jsonb(application)->>'approval_state' = 'active') DESC NULLS LAST, created_at DESC LIMIT 1
  )` : sql<string | null>`null`;
}

export async function listRiderRecords() {
  const caseId = await applicationId(db);
  return db.select({ ...publicColumns, onboardingRequired, caseId }).from(deliveryPersonnel).orderBy(deliveryPersonnel.name);
}

export async function updateRiderRecord(id: string, input: z.infer<typeof editRiderRecord>) {
  const phone = input.phone === undefined ? undefined : normalizeCustomerPhone(input.phone);
  return db.transaction(async tx => {
    if (phone !== undefined) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:rider:" + phone}, 0))`);
    }
    const caseId = await applicationId(tx);
    const [current] = await tx.select({ ...publicColumns, onboardingRequired, caseId }).from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.id, id)).for("update");
    if (!current) throw new RiderRecordError(404, "Rider not found. Refresh the list.");
    if ((current.onboardingRequired || current.caseId) && (input.name !== undefined || phone !== undefined || input.isActive !== undefined)) {
      throw new RiderRecordError(409, "Manage verified identity and activation from the Rider application.");
    }
    if (phone !== undefined) {
      const duplicate = await tx.select({ id: deliveryPersonnel.id }).from(deliveryPersonnel)
        .where(sql`${deliveryPersonnel.id} <> ${id} AND ${riderPhoneMatch(phone)}`).limit(1);
      if (duplicate.length) throw new RiderRecordError(409, "A rider already uses this mobile number.");
    }
    const [updated] = await tx.update(deliveryPersonnel).set({
      ...input, phone, email: input.email === undefined ? undefined : input.email || null,
    }).where(eq(deliveryPersonnel.id, id)).returning(publicColumns);
    return { ...updated, onboardingRequired: current.onboardingRequired, caseId: current.caseId };
  });
}

export async function removeUnusedRider(id: string) {
  return db.transaction(async tx => {
    const caseId = await applicationId(tx);
    const [rider] = await tx.select({ ...publicColumns, onboardingRequired, caseId }).from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.id, id)).for("update");
    if (!rider) throw new RiderRecordError(404, "Rider not found. Refresh the list.");
    if (rider.onboardingRequired || rider.caseId) {
      throw new RiderRecordError(409, "This rider has an onboarding record. Manage the account from Rider Applications.");
    }
    if (rider.isActive) throw new RiderRecordError(409, "Deactivate the rider before deleting an unused record.");
    const history = await tx.execute(sql`SELECT EXISTS (SELECT 1 FROM ${orders} WHERE ${orders.assignedTo} = ${id})
      OR EXISTS (SELECT 1 FROM ${subscriptionDeliveryLogs} WHERE ${subscriptionDeliveryLogs.deliveryPersonId} = ${id}) AS used`);
    if (rider.lastLoginAt || rider.totalDeliveries > 0 || history.rows[0]?.used) {
      throw new RiderRecordError(409, "This rider has account or delivery history. Keep the account inactive to preserve that history.");
    }
    await tx.delete(deliveryPersonnel).where(eq(deliveryPersonnel.id, id));
  });
}
