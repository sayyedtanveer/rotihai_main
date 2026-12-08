import type { Order } from "@shared/schema";
import type { getHybridDelivery } from "./hybridDeliveryEngine";

type Execution = NonNullable<Awaited<ReturnType<typeof getHybridDelivery>>>;
type RouteState = Pick<Execution, "state" | "revision"> & Partial<Pick<Execution, "snapshot">>;

export function hybridOfferOpen(execution: Execution | undefined, now = Date.now()): execution is Execution {
  return !!execution && execution.state.route === "platform_offer" && !execution.state.riderId
    && typeof execution.state.offerDeadline === "string" && Date.parse(execution.state.offerDeadline) > now;
}

export function legacyRiderOfferView(order: Order) {
  const {
    id, status, assignedTo, chefId, chefName, addressPincode, distance, deliveryDate, deliveryTime,
    deliverySlotId, createdAt, preparedAt, deliveryFee, deliveryPartnerPayout,
  } = order;
  return {
    id, status, assignedTo, chefId, chefName, addressPincode, distance, deliveryDate, deliveryTime,
    deliverySlotId, createdAt, preparedAt, deliveryFee, deliveryPartnerPayout,
  };
}

export function hybridRiderView(order: Order, execution: RouteState, riderId: string, pickupAddress?: string | null) {
  const { state, revision } = execution;
  const assigned = state.riderId === riderId && order.assignedTo === riderId;
  const allocation = assigned && state.entitlement?.route === "platform" && state.entitlement.recipientId === riderId
    ? state.entitlement : null;
  const items = assigned && Array.isArray(order.items) ? order.items.map(({ id, name, quantity, variantName }) => ({
    id, name, quantity, variantName,
  })) : [];
  return {
    id: order.id,
    status: order.status,
    chefId: order.chefId,
    chefName: order.chefName,
    pickupAddress: assigned ? pickupAddress ?? null : null,
    addressPincode: order.addressPincode,
    distance: order.distance,
    deliveryDate: order.deliveryDate,
    deliveryTime: order.deliveryTime,
    preparedAt: order.preparedAt,
    createdAt: order.createdAt,
    items,
    assignedTo: assigned ? riderId : null,
    ...(assigned ? {
      customerName: order.customerName,
      phone: order.phone,
      address: order.address,
      addressBuilding: order.addressBuilding,
      addressStreet: order.addressStreet,
      addressArea: order.addressArea,
      addressCity: order.addressCity,
      deliveryInstructions: order.deliveryInstructions,
      deliveryAcceptedAt: order.deliveryAcceptedAt,
      pickedUpAt: order.pickedUpAt,
      deliveredAt: order.deliveredAt,
    } : {}),
    hybridDelivery: {
      expectedRevision: revision,
      serverNow: new Date().toISOString(),
      route: state.route,
      assignmentRevision: assigned ? state.assignmentRevision : null,
      offerDeadline: state.offerDeadline,
      entitlementStatus: allocation?.status ?? null,
      riderEarnedPaise: allocation?.earnedAt ? allocation.amountPaise - allocation.reversedPaise : null,
      riderPayoutPaise: allocation ? allocation.amountPaise - allocation.reversedPaise :
        state.route === "platform_offer" ? execution.snapshot?.platformFallback?.riderPayoutPaise ?? null : null,
    },
  };
}
