export type InstantOrderApproval = {
  partner: "waiting" | "accepted" | "rejected" | "expired";
  paymentVerified: boolean;
  adminRequired: boolean;
  adminApproved: boolean;
  released: boolean;
  reconciliationRequired: boolean;
};
