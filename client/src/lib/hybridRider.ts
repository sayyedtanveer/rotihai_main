export type RiderAction = "claim" | "accept" | "reject" | "pickup" | "deliver";

export interface HybridRiderOrder {
  id: string;
  assignedTo?: string | null;
  status: string;
  chefName?: string;
  pickupAddress?: string | null;
  addressPincode?: string;
  distance?: number | string | null;
  customerName?: string;
  address?: string;
  phone?: string;
  deliveryInstructions?: string;
  preparedAt?: string | null;
  deliveryAcceptedAt?: string | null;
  pickedUpAt?: string | null;
  deliveredAt?: string | null;
  hybridDelivery: {
    expectedRevision: number;
    assignmentRevision: number | null;
    offerDeadline: string | null;
    serverNow?: string;
    route?: string;
    riderPayoutPaise: number | null;
    riderEarnedPaise?: number | null;
  };
}

export function riderOfferSeconds(order: HybridRiderOrder, receivedAt: number, now: number): number {
  const { offerDeadline, serverNow } = order.hybridDelivery;
  if (!offerDeadline) return 0;
  const elapsed = now - receivedAt;
  const remaining = Date.parse(offerDeadline) - (serverNow ? Date.parse(serverNow) + Math.max(0, elapsed) : now);
  return Number.isFinite(remaining) ? Math.max(0, Math.floor(remaining / 1000)) : 0;
}

export function riderActions(order: HybridRiderOrder, riderId: string | null, offerActive: boolean): RiderAction[] {
  const { expectedRevision, assignmentRevision, route } = order.hybridDelivery;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      ["cancelled", "rejected", "expired", "delivered", "completed"].includes(order.status)) return [];
  if (!order.assignedTo && assignmentRevision == null && offerActive && (!route || route === "platform_offer")) return ["claim"];
  if ((route && route !== "platform_assigned") || !riderId || order.assignedTo !== riderId ||
      !assignmentRevision || !Number.isSafeInteger(assignmentRevision) || assignmentRevision < 1) return [];
  if (order.pickedUpAt) return ["deliver"];
  if (!order.deliveryAcceptedAt) return ["accept", "reject"];
  return order.preparedAt ? ["pickup", "reject"] : ["reject"];
}

export function riderActionRevision(order: HybridRiderOrder, action: RiderAction) {
  const { expectedRevision, assignmentRevision } = order.hybridDelivery;
  return action === "claim" ? { expectedRevision } : { expectedRevision, assignmentRevision };
}

export function riderOfferEvent(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const event = value as {
    orderId?: string;
    order?: { id?: string };
    hybridOffer?: { id?: string; deadline?: string; revision?: number };
  };
  const orderId = event.orderId ?? event.order?.id;
  const { id, deadline, revision } = event.hybridOffer ?? {};
  if (typeof orderId !== "string" || typeof deadline !== "string" || !Number.isFinite(Date.parse(deadline)) ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return null;
  return { id: typeof id === "string" && id ? id : orderId + ":" + deadline, orderId, deadline, revision };
}
