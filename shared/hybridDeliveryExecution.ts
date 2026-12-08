export type HybridFundingSponsor = "platform" | "hotel" | "third_party";

export interface HybridExecutionSnapshot {
  consent?: { agreementId: string; digest: string; acceptanceEventId: string; readinessEventId: string };
  version: 1;
  chefId: string;
  quoteId: string;
  customerFeePaise: number;
  customerPayablePaise: number;
  hotelSubtotalPaise: number | null;
  hotelMinimumPaise: number;
  hotelCompensationPaise: number | null;
  confirmationTimeoutMinutes: number;
  platformOfferTimeoutMinutes?: number;
  mode: "hotel_only" | "hybrid";
  pincode: string;
  platformFallback: {
    riderPayoutPaise: number;
    sponsor: HybridFundingSponsor | null;
    maxShortfallPaise: number;
    payoutCeilingPaise: number;
  } | null;
  agreements: Record<string, unknown>;
  hotelBasis: unknown;
  customerRate: unknown;
  riderRate: unknown;
}

export type HybridDeliveryActor =
  | { role: "partner"; id: string; chefId: string }
  | { role: "admin" | "rider" | "customer" | "system"; id: string };

export type HybridDeliveryCommand =
  | { type: "accept_food"; route?: "hotel" | "platform" | "review" }
  | { type: "ready" }
  | { type: "confirm_hotel"; commitmentReference: string }
  | { type: "request_platform" | "retry_platform"; reason: string }
  | { type: "hotel_pickup"; commitmentReference: string }
  | { type: "complete_hotel"; evidenceReference: string }
  | { type: "dispute_hotel_evidence"; reason: string }
  | { type: "timeout" | "expire_offer" | "claim" }
  | { type: "assign_rider"; riderId: string; reason: string }
  | { type: "accept_rider" | "pickup" | "deliver"; assignmentRevision: number }
  | { type: "release_rider"; assignmentRevision: number; reason: string }
  | { type: "cancel" | "reject"; reason: string }
  | { type: "record_paid"; reference: string }
  | { type: "record_vendor_paid"; reference: string; foodPaise: number; deliveryPaise: number }
  | { type: "review_cancelled_food"; reference: string; earnedPaise: number; reason: string }
  | { type: "record_refund"; reference: string; amountPaise: number; reverseEntitlementPaise: number; foodRefundPaise?: number; reverseFoodPaise?: number; reason: string };

export type HybridDeliveryRoute =
  | "pending"
  | "hotel_pending"
  | "hotel_confirmed"
  | "platform_offer"
  | "platform_assigned"
  | "exception"
  | "completed"
  | "cancelled";

export interface HybridDeliveryEntitlement {
  route: "hotel" | "platform";
  recipientId: string;
  amountPaise: number;
  status: "pending" | "earned" | "paid" | "reversed" | "voided";
  earnedAt: string | null;
  paidReference: string | null;
  paidPaise: number;
  reversedPaise: number;
  shortfallPaise: number;
  sponsor: HybridFundingSponsor | null;
  completionReference: string | null;
}

export interface HybridDeliveryState {
  route: HybridDeliveryRoute;
  foodAcceptedAt: string | null;
  prepared: boolean;
  confirmationDeadline: string | null;
  hotelCommitment: { reference: string; actorId: string; confirmedAt: string } | null;
  offerDeadline: string | null;
  riderId: string | null;
  assignmentRevision: number | null;
  riderAccepted: boolean;
  pickedUpAt: string | null;
  hotelEvidenceDispute?: { reason: string; recordedAt: string } | null;
  entitlement: HybridDeliveryEntitlement | null;
  refundedDeliveryPaise: number;
  refundedFoodPaise?: number;
  foodRefundCapacityPaise?: number;
  hotelFood?: { cancelledEarnedPaise?: number; paidPaise: number; reversedPaise: number };
  exceptionReason: string | null;
  cancellation: { reason: string; afterPickup: boolean } | null;
}

export class HybridDeliveryError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function conflict(code: string, message: string): never {
  throw new HybridDeliveryError(409, code, message);
}

function forbidden(message: string): never {
  throw new HybridDeliveryError(403, "HYBRID_DELIVERY_FORBIDDEN", message);
}

function invalid(message: string): never {
  throw new HybridDeliveryError(400, "INVALID_HYBRID_DELIVERY_COMMAND", message);
}

function money(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function requireText(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 500) {
    invalid(`${label} must contain between 1 and 500 characters.`);
  }
}

function requireRole(actor: HybridDeliveryActor, ...roles: HybridDeliveryActor["role"][]) {
  if (!roles.includes(actor.role)) forbidden("This actor cannot perform the requested delivery operation.");
}

function positiveDuration(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= 1440;
}

function deadline(now: Date, minutes: number): string {
  if (!positiveDuration(minutes)) conflict("HYBRID_DELIVERY_INVALID_POLICY", "The saved policy has an invalid deadline.");
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

function hasPassed(now: Date, value: string | null): boolean {
  if (value === null) return false;
  const expires = Date.parse(value);
  return !Number.isFinite(expires) || now.getTime() >= expires;
}

export function initialHybridDeliveryState(): HybridDeliveryState {
  return {
    route: "pending",
    foodAcceptedAt: null,
    prepared: false,
    confirmationDeadline: null,
    hotelCommitment: null,
    offerDeadline: null,
    riderId: null,
    assignmentRevision: null,
    riderAccepted: false,
    pickedUpAt: null,
    entitlement: null,
    refundedDeliveryPaise: 0,
    exceptionReason: null,
    cancellation: null,
  };
}

export function canUseHotelDelivery(snapshot: HybridExecutionSnapshot): boolean {
  return (snapshot.mode === "hotel_only" || snapshot.mode === "hybrid") &&
    money(snapshot.customerFeePaise) && snapshot.customerFeePaise > 0
    && money(snapshot.hotelSubtotalPaise) && snapshot.hotelSubtotalPaise > 0 && money(snapshot.hotelMinimumPaise) && snapshot.hotelMinimumPaise > 0
    && money(snapshot.hotelCompensationPaise) && snapshot.hotelCompensationPaise <= snapshot.customerFeePaise && positiveDuration(snapshot.confirmationTimeoutMinutes)
    && (snapshot.hotelSubtotalPaise < snapshot.hotelMinimumPaise || snapshot.hotelCompensationPaise === 0);
}

export function authorizedPlatformFallback(snapshot: HybridExecutionSnapshot) {
  const fallback = snapshot.platformFallback;
  if (snapshot.mode !== "hybrid" || !fallback || !money(snapshot.customerFeePaise) || snapshot.customerFeePaise <= 0
    || !money(fallback.riderPayoutPaise) || !money(fallback.maxShortfallPaise) || !money(fallback.payoutCeilingPaise)
    || fallback.riderPayoutPaise > fallback.payoutCeilingPaise) return null;

  const shortfallPaise = Math.max(0, fallback.riderPayoutPaise - snapshot.customerFeePaise);
  if (shortfallPaise > 0 && (
    (fallback.sponsor !== "platform" && fallback.sponsor !== "hotel" && fallback.sponsor !== "third_party") ||
    shortfallPaise > fallback.maxShortfallPaise
  )) return null;
  return { amountPaise: fallback.riderPayoutPaise, shortfallPaise, sponsor: shortfallPaise === 0 ? null : fallback.sponsor };
}

function entitlement(
  route: HybridDeliveryEntitlement["route"],
  recipientId: string,
  amountPaise: number,
  shortfallPaise = 0,
  sponsor: HybridFundingSponsor | null = null,
): HybridDeliveryEntitlement {
  return {
    route, recipientId, amountPaise, shortfallPaise, sponsor,
    status: "pending", earnedAt: null, paidReference: null, paidPaise: 0, reversedPaise: 0, completionReference: null,
  };
}

function assertCurrentAssignment(state: HybridDeliveryState, actor: HybridDeliveryActor, revision: number) {
  if (state.route !== "platform_assigned" || state.assignmentRevision !== revision) {
    conflict("HYBRID_STALE_ASSIGNMENT", "This platform assignment is no longer current.");
  }
  if (actor.role === "rider" && actor.id !== state.riderId) {
    forbidden("This rider is not the current authorized assignee.");
  }
}

function openPool(
  snapshot: HybridExecutionSnapshot,
  state: HybridDeliveryState,
  now: Date,
  failureReason: string,
): HybridDeliveryState {
  const authorized = Boolean(authorizedPlatformFallback(snapshot));
  return {
    ...state,
    route: authorized ? "platform_offer" : "exception",
    exceptionReason: authorized ? null : failureReason,
    confirmationDeadline: null,
    hotelCommitment: null,
    riderId: null,
    assignmentRevision: null,
    riderAccepted: false,
    pickedUpAt: null,
    entitlement: null,
    offerDeadline: authorized ? deadline(now, snapshot.platformOfferTimeoutMinutes ?? 10) : null,
  };
}

function earn(state: HybridDeliveryState, now: string, reference: string): HybridDeliveryState {
  if (state.entitlement?.status !== "pending") conflict("HYBRID_NO_PENDING_ENTITLEMENT", "No pending delivery entitlement can be earned.");
  return {
    ...state,
    route: "completed",
    entitlement: { ...state.entitlement, status: "earned", earnedAt: now, completionReference: reference },
  };
}

export function transitionHybridDelivery(
  snapshot: HybridExecutionSnapshot,
  current: HybridDeliveryState,
  input: { actor: HybridDeliveryActor; command: HybridDeliveryCommand; now: Date; revision: number },
): { state: HybridDeliveryState; offerOpened: boolean } {
  const { actor, command, now, revision } = input;
  if (actor.role === "partner" && actor.chefId !== snapshot.chefId) forbidden("This partner does not own the order.");
  const timestamp = now.toISOString();
  let state = current;

  switch (command.type) {
    case "accept_food": {
      requireRole(actor, "partner");
      if (current.route !== "pending") conflict("HYBRID_FOOD_ALREADY_DECIDED", "Food preparation has already been decided.");
      if (command.route !== undefined && command.route !== "hotel" && command.route !== "platform" && command.route !== "review") invalid("Select a valid delivery route.");
      const accepted = { ...current, foodAcceptedAt: timestamp };
      const hotel = canUseHotelDelivery(snapshot);
      if (command.route === "hotel" && !hotel) conflict("HYBRID_HOTEL_UNAVAILABLE", "Hotel self-delivery is unavailable for this order.");
      if (command.route !== "platform" && hotel) {
        state = { ...accepted, route: "hotel_pending", confirmationDeadline: deadline(now, snapshot.confirmationTimeoutMinutes) };
      } else {
        state = openPool(snapshot, accepted, now, "approved_delivery_unavailable");
      }
      break;
    }
    case "ready": {
      requireRole(actor, "partner", "admin");
      if (!current.foodAcceptedAt || current.prepared || current.pickedUpAt || current.route === "cancelled" || current.route === "completed") {
        conflict("HYBRID_PREPARATION_CONFLICT", "This order cannot be marked ready.");
      }
      state = { ...current, prepared: true };
      break;
    }
    case "confirm_hotel": {
      requireRole(actor, "partner");
      requireText(command.commitmentReference, "Hotel rider commitment");
      if (current.route !== "hotel_pending" || current.confirmationDeadline === null || hasPassed(now, current.confirmationDeadline)) {
        conflict("HYBRID_HOTEL_CONFIRMATION_CLOSED", "The hotel confirmation window is closed.");
      }
      if (!canUseHotelDelivery(snapshot)) conflict("HYBRID_HOTEL_UNAVAILABLE", "Hotel self-delivery is unavailable for this order.");
      state = {
        ...current,
        route: "hotel_confirmed",
        confirmationDeadline: null,
        hotelCommitment: { reference: command.commitmentReference, actorId: actor.id, confirmedAt: timestamp },
        entitlement: entitlement("hotel", snapshot.chefId, snapshot.hotelCompensationPaise!),
      };
      break;
    }
    case "request_platform": {
      requireRole(actor, "partner", "admin");
      requireText(command.reason, "Fallback reason");
      if ((current.route !== "hotel_pending" && current.route !== "hotel_confirmed") || current.pickedUpAt) {
        conflict("HYBRID_FALLBACK_CLOSED", "This order can no longer switch delivery responsibilities.");
      }
      state = openPool(snapshot, current, now, "approved_platform_fallback_unavailable");
      break;
    }
    case "retry_platform": {
      requireRole(actor, "admin");
      requireText(command.reason, "Retry reason");
      if (current.route !== "exception" || !current.foodAcceptedAt || current.pickedUpAt || !authorizedPlatformFallback(snapshot)) {
        conflict("HYBRID_PLATFORM_RETRY_UNAVAILABLE", "The saved agreement does not authorize another platform offer.");
      }
      state = openPool(snapshot, current, now, "approved_platform_fallback_unavailable");
      break;
    }
    case "timeout": {
      requireRole(actor, "system", "admin");
      if (current.route !== "hotel_pending" || !hasPassed(now, current.confirmationDeadline)) {
        conflict("HYBRID_TIMEOUT_NOT_DUE", "The hotel confirmation timeout is no longer due.");
      }
      state = openPool(snapshot, current, now, "hotel_confirmation_expired");
      break;
    }
    case "expire_offer": {
      requireRole(actor, "system", "admin");
      if (current.route !== "platform_offer" || !hasPassed(now, current.offerDeadline)) {
        conflict("HYBRID_OFFER_NOT_DUE", "The platform offer is no longer due to expire.");
      }
      state = { ...current, route: "exception", offerDeadline: null, exceptionReason: "no_platform_rider_claimed" };
      break;
    }
    case "claim":
    case "assign_rider": {
      requireRole(actor, command.type === "claim" ? "rider" : "admin");
      if (command.type === "assign_rider") {
        requireText(command.riderId, "Rider ID");
        requireText(command.reason, "Assignment reason");
      }
      const open = current.route === "platform_offer" && current.offerDeadline !== null && !hasPassed(now, current.offerDeadline);
      const replace = command.type === "assign_rider" && current.route === "platform_assigned" && !current.pickedUpAt;
      if (!open && !replace) conflict("HYBRID_PLATFORM_OFFER_CLOSED", "This order is no longer open for rider assignment.");
      const fallback = authorizedPlatformFallback(snapshot);
      if (!fallback) conflict("HYBRID_FUNDING_UNAVAILABLE", "The saved agreement does not authorize this rider payout.");
      const riderId = command.type === "assign_rider" ? command.riderId : actor.id;
      if (riderId === current.riderId) conflict("HYBRID_RIDER_ALREADY_ASSIGNED", "This rider is already assigned.");
      state = {
        ...current,
        route: "platform_assigned",
        offerDeadline: null,
        riderId,
        assignmentRevision: revision,
        riderAccepted: false,
        entitlement: entitlement("platform", riderId, fallback.amountPaise, fallback.shortfallPaise, fallback.sponsor),
      };
      break;
    }
    case "accept_rider": {
      requireRole(actor, "rider");
      assertCurrentAssignment(current, actor, command.assignmentRevision);
      if (current.riderAccepted) conflict("HYBRID_RIDER_ALREADY_ACCEPTED", "This rider already accepted the assignment.");
      state = { ...current, riderAccepted: true };
      break;
    }
    case "release_rider": {
      requireRole(actor, "rider", "admin");
      requireText(command.reason, "Release reason");
      assertCurrentAssignment(current, actor, command.assignmentRevision);
      if (current.pickedUpAt) conflict("HYBRID_PICKUP_RECORDED", "An assignment cannot be released after pickup.");
      state = openPool(snapshot, current, now, "approved_platform_fallback_unavailable");
      break;
    }
    case "pickup": {
      requireRole(actor, "rider");
      assertCurrentAssignment(current, actor, command.assignmentRevision);
      if (!current.prepared || !current.riderAccepted || current.pickedUpAt) {
        conflict("HYBRID_PICKUP_CONFLICT", "Pickup requires a ready order and a current accepted assignment.");
      }
      state = { ...current, pickedUpAt: timestamp };
      break;
    }
    case "deliver": {
      requireRole(actor, "rider");
      assertCurrentAssignment(current, actor, command.assignmentRevision);
      if (!current.pickedUpAt) conflict("HYBRID_COMPLETION_CONFLICT", "Pickup must be recorded before delivery.");
      state = earn(current, timestamp, `assignment:${command.assignmentRevision}`);
      break;
    }
    case "hotel_pickup": {
      requireRole(actor, "partner");
      requireText(command.commitmentReference, "Hotel rider commitment");
      if (current.route !== "hotel_confirmed" || current.hotelCommitment?.reference !== command.commitmentReference ||
        !current.prepared || current.pickedUpAt) {
        conflict("HYBRID_PICKUP_CONFLICT", "Hotel pickup requires a ready order and the current commitment.");
      }
      state = { ...current, pickedUpAt: timestamp };
      break;
    }
    case "dispute_hotel_evidence": {
      requireRole(actor, "admin");
      requireText(command.reason, "Evidence dispute reason");
      if (current.route !== "hotel_confirmed" || !current.hotelCommitment || !current.pickedUpAt) {
        conflict("HYBRID_EVIDENCE_REVIEW_UNAVAILABLE", "Hotel evidence can be disputed after a confirmed pickup and before completion.");
      }
      state = { ...current, hotelEvidenceDispute: { reason: command.reason, recordedAt: timestamp } };
      break;
    }
    case "complete_hotel": {
      requireRole(actor, "admin");
      requireText(command.evidenceReference, "Verified delivery evidence");
      if (current.route !== "hotel_confirmed" || !current.hotelCommitment || !current.pickedUpAt) {
        conflict("HYBRID_COMPLETION_CONFLICT", "A confirmed hotel commitment and pickup are required.");
      }
      state = { ...earn(current, timestamp, command.evidenceReference), hotelEvidenceDispute: null };
      break;
    }
    case "cancel":
    case "reject": {
      requireRole(actor, ...(command.type === "reject" ? ["partner", "admin"] as const : ["admin", "customer"] as const));
      requireText(command.reason, command.type === "reject" ? "Rejection reason" : "Cancellation reason");
      if (current.route === "completed" || current.route === "cancelled" ||
        (command.type === "reject" && current.route !== "pending") ||
        (actor.role === "customer" && current.pickedUpAt)) {
        conflict("HYBRID_CANCELLATION_CONFLICT", "This order can no longer be cancelled through this operation.");
      }
      state = {
        ...current,
        route: "cancelled",
        confirmationDeadline: null,
        offerDeadline: null,
        riderId: null,
        assignmentRevision: null,
        riderAccepted: false,
        entitlement: current.entitlement ? { ...current.entitlement, status: "voided" } : null,
        cancellation: { reason: command.reason, afterPickup: current.pickedUpAt !== null },
      };
      break;
    }
    case "record_paid": {
      requireRole(actor, "admin");
      requireText(command.reference, "Verified settlement reference");
      const currentEntitlement = current.entitlement;
      if (current.route !== "completed" || currentEntitlement?.status !== "earned" ||
        currentEntitlement.amountPaise <= currentEntitlement.reversedPaise) {
        conflict("HYBRID_SETTLEMENT_CONFLICT", "No earned unpaid amount can be recorded.");
      }
      state = { ...current, entitlement: {
        ...currentEntitlement, status: "paid", paidReference: command.reference,
        paidPaise: currentEntitlement.amountPaise - currentEntitlement.reversedPaise,
      } };
      break;
    }
    case "record_vendor_paid": {
      requireRole(actor, "admin");
      requireText(command.reference, "Verified vendor payment reference");
      const food = hotelFoodBalance(snapshot, current);
      const delivery = current.entitlement?.route === "hotel" ? current.entitlement : null;
      const deliveryOutstanding = delivery?.status === "earned" ? delivery.amountPaise - delivery.reversedPaise : 0;
      if (!money(command.foodPaise) || !money(command.deliveryPaise) ||
          command.foodPaise + command.deliveryPaise <= 0 ||
          command.foodPaise > (food.outstandingPaise ?? 0) ||
          (command.deliveryPaise > 0 && command.deliveryPaise !== deliveryOutstanding)) {
        conflict("HYBRID_VENDOR_SETTLEMENT_CONFLICT", "Use current outstanding food and, if paid, the complete outstanding hotel delivery amount.");
      }
      state = { ...current,
        hotelFood: { ...foodLedger(current), paidPaise: food.paidPaise + command.foodPaise },
        entitlement: delivery && command.deliveryPaise > 0
          ? { ...delivery, paidPaise: command.deliveryPaise, paidReference: command.reference, status: "paid" }
          : current.entitlement,
      };
      break;
    }
    case "review_cancelled_food": {
      requireRole(actor, "admin");
      requireText(command.reference, "Contract review reference");
      requireText(command.reason, "Contract review reason");
      if (current.route !== "cancelled" || !current.foodAcceptedAt || !money(snapshot.hotelSubtotalPaise) ||
          !money(command.earnedPaise) || command.earnedPaise > snapshot.hotelSubtotalPaise ||
          current.hotelFood?.cancelledEarnedPaise !== undefined) {
        conflict("HYBRID_FOOD_REVIEW_CONFLICT", "Review a cancelled, accepted order once using its verified saved food agreement.");
      }
      state = { ...current, hotelFood: { ...foodLedger(current), cancelledEarnedPaise: command.earnedPaise } };
      break;
    }
    case "record_refund": {
      requireRole(actor, "admin");
      requireText(command.reference, "Verified refund reference");
      requireText(command.reason, "Refund reason");
      const amount = command.amountPaise;
      const reversed = command.reverseEntitlementPaise;
      const foodRefund = command.foodRefundPaise ?? 0;
      const foodReversal = command.reverseFoodPaise ?? 0;
      const food = hotelFoodBalance(snapshot, current);
      if (!money(foodRefund) || !money(foodReversal) ||
          foodRefund > (current.foodRefundCapacityPaise ?? 0) - (current.refundedFoodPaise ?? 0) ||
          foodReversal > (food.effectivePaise ?? 0)) {
        conflict("HYBRID_FOOD_ADJUSTMENT_CONFLICT", "The adjustment exceeds the saved refundable food charge or remaining earned food amount.");
      }
      if (!money(amount) || !money(reversed) || (amount === 0 && reversed === 0 && foodRefund === 0 && foodReversal === 0)) invalid("Enter a positive refund or entitlement reversal in whole paise.");
      if ((current.route !== "completed" && current.route !== "cancelled") ||
        amount > snapshot.customerFeePaise - current.refundedDeliveryPaise) {
        conflict("HYBRID_REFUND_CONFLICT", "The recorded refund exceeds the unrefunded delivery charge or the order is not closed.");
      }
      const existing = current.entitlement;
      if (reversed > 0 && (!existing || (existing.status !== "earned" && existing.status !== "paid") ||
        reversed > existing.amountPaise - existing.reversedPaise)) {
        conflict("HYBRID_REVERSAL_CONFLICT", "The reversal exceeds the remaining earned entitlement.");
      }
      const reversedPaise = (existing?.reversedPaise ?? 0) + reversed;
      const adjusted = existing && reversed > 0
        ? { ...existing, reversedPaise, status: reversedPaise === existing.amountPaise ? "reversed" as const : existing.status }
        : existing;
      state = { ...current, refundedDeliveryPaise: current.refundedDeliveryPaise + amount, entitlement: adjusted,
        ...(foodRefund > 0 ? { refundedFoodPaise: (current.refundedFoodPaise ?? 0) + foodRefund } : {}),
        ...(foodReversal > 0 ? { hotelFood: { ...foodLedger(current), reversedPaise: food.reversedPaise + foodReversal } } : {}),
      };
      break;
    }
    default: {
      const unknownCommand: never = command;
      invalid(`Unknown delivery operation: ${String(unknownCommand)}.`);
    }
  }

  return { state, offerOpened: state.route === "platform_offer" && current.route !== "platform_offer" };
}

function foodLedger(state: HybridDeliveryState) {
  return state.hotelFood ?? { paidPaise: 0, reversedPaise: 0 };
}

export function hotelFoodBalance(snapshot: HybridExecutionSnapshot, state: HybridDeliveryState) {
  const ledger = foodLedger(state);
  const earnedPaise = state.route === "completed" ? snapshot.hotelSubtotalPaise
    : state.route === "cancelled" && state.foodAcceptedAt ? ledger.cancelledEarnedPaise ?? null : 0;
  const effectivePaise = earnedPaise == null ? null : earnedPaise - ledger.reversedPaise;
  return {
    earnedPaise, effectivePaise, paidPaise: ledger.paidPaise, reversedPaise: ledger.reversedPaise,
    outstandingPaise: effectivePaise == null ? null : Math.max(0, effectivePaise - ledger.paidPaise),
    recoverablePaise: effectivePaise == null ? 0 : Math.max(0, ledger.paidPaise - effectivePaise),
  };
}

export function hybridDeliveryReconciliation(snapshot: HybridExecutionSnapshot, state: HybridDeliveryState) {
  const allocation = state.entitlement;
  const effective = allocation?.earnedAt ? allocation.amountPaise - allocation.reversedPaise : 0;
  const hotelDeliveryPaise = allocation?.route === "hotel" ? effective : 0;
  const riderDeliveryPaise = allocation?.route === "platform" ? effective : 0;
  const netDeliveryFeePaise = snapshot.customerFeePaise - state.refundedDeliveryPaise;
  const hotelFood = hotelFoodBalance(snapshot, state);
  const vendorDeliveryPaidPaise = allocation?.route === "hotel" ? allocation.paidPaise : 0;
  const riderPaidPaise = allocation?.route === "platform" ? allocation.paidPaise : 0;
  const vendorOutstandingPaise = hotelFood.outstandingPaise == null ? null
    : hotelFood.outstandingPaise + Math.max(0, hotelDeliveryPaise - vendorDeliveryPaidPaise);
  const riderOutstandingPaise = Math.max(0, riderDeliveryPaise - riderPaidPaise);
  const paidRecoveryPaise = hotelFood.recoverablePaise + Math.max(0, vendorDeliveryPaidPaise - hotelDeliveryPaise)
    + Math.max(0, riderPaidPaise - riderDeliveryPaise);
  const authorizedRiderShortfallPaise = allocation?.sponsor && allocation.earnedAt
    ? Math.min(allocation.shortfallPaise, Math.max(0, riderDeliveryPaise - snapshot.customerFeePaise)) : 0;
  return {
    customerFeePaise: snapshot.customerFeePaise,
    customerPayablePaise: snapshot.customerPayablePaise,
    refundedDeliveryPaise: state.refundedDeliveryPaise,
    agreedHotelFoodPaise: snapshot.hotelSubtotalPaise,
    hotelFood, refundedFoodPaise: state.refundedFoodPaise ?? 0,
    vendorPayablePaise: hotelFood.effectivePaise == null ? null : hotelFood.effectivePaise + hotelDeliveryPaise,
    vendorPaidPaise: hotelFood.paidPaise + vendorDeliveryPaidPaise,
    vendorOutstandingPaise, riderPaidPaise, riderOutstandingPaise, paidRecoveryPaise,
    settlementStatus: state.route !== "completed" && state.route !== "cancelled" ? "open"
      : vendorOutstandingPaise == null ? "review_required"
      : paidRecoveryPaise > 0 ? "recovery_required"
      : vendorOutstandingPaise + riderOutstandingPaise > 0 ? "outstanding" : "settled",
    hotelDeliveryPaise,
    riderDeliveryPaise,
    grossDeliveryBalancePaise: netDeliveryFeePaise - hotelDeliveryPaise - riderDeliveryPaise,
    authorizedRiderShortfallPaise,
    fundingSponsor: authorizedRiderShortfallPaise > 0 ? allocation?.sponsor ?? null : null,
    balanceIfAuthorizedExternalFundingCollectedPaise: netDeliveryFeePaise - hotelDeliveryPaise - riderDeliveryPaise +
      (allocation?.sponsor === "hotel" || allocation?.sponsor === "third_party" ? authorizedRiderShortfallPaise : 0),
    pendingEntitlementPaise: allocation?.status === "pending" ? allocation.amountPaise : 0,
    payableEntitlementPaise: allocation?.status === "earned" ? effective : 0,
    recordedPaidPaise: allocation?.paidPaise ?? 0,
    reversedEntitlementPaise: allocation?.reversedPaise ?? 0,
  };
}
