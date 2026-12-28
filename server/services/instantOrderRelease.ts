// An availability decision is not a fulfilment status.
export type ReleaseDecision = {
  payment: "pending" | "verified" | "rejected";
  partner: "waiting" | "accepted" | "rejected" | "expired";
  adminRequired: boolean;
  adminApproved: boolean;
  released: boolean;
};

// Call with fresh persisted state while holding the canonical order row lock.
export function canReleaseInstantOrder(orderStatus: string, decision: ReleaseDecision): boolean {
  // An allowlist is intentional: unknown statuses must never become releasable.
  return orderStatus === "pending" && !decision.released &&
    decision.payment === "verified" && decision.partner === "accepted" &&
    (!decision.adminRequired || decision.adminApproved);
}
