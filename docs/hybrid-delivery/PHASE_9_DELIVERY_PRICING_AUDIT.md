# Phase 9 Customer Delivery Fee V2

The [existing flag](../../shared/deliveryUtils.ts) uses exact opt-in. Quote and order creation keep the reviewed customer charge independent of hotel threshold and fulfillment payout. Slab precedence, positive amount checks and changed quote recovery stay in the existing V2 calculator and persisted quote path. [Checkout contract](../../server/billing.ts) · [Pricing implementation](PHASE_3_PRICING_IMPLEMENTATION.md)

| Case | Safe verification and boundary |
| --- | --- |
| Food subtotal ₹50, ₹100, ₹180, ₹200, ₹220, ₹300 and ₹500 | Existing selected-slab regression checks all seven values with unchanged positive V2 delivery fee and unchanged V1 waivers. |
| Slabs, supported vendor scope, severe misconfiguration | Pincode-specific precedes global, touching boundaries resolve consistently, ambiguous/malformed/missing/zero amounts fail closed in fixtures. Billing binds the selected vendor. |
| Coupons, wallet and payment retry | Discounts and wallet tender do not turn the recorded delivery charge into zero. Full wallet payable can be zero. Same approved quote and idempotency key preserve created bill and payment reference. |
| Price changes, old quotes and clients | Changed calculation or pricing version forces customer review for an unused quote. Existing order retries preserve the saved bill. |
| Admin and legacy | Existing Admin confirms, manages and refunds reviewed orders. No independent ordinary Admin order-create route was found in the inspected Admin Orders routes. Preserve any separately authorized operational ingestion path and verify it before rollout. |
| Prepaid subscriptions | Existing covered drops retain zero incremental collection and stay outside ordinary V2 checkout. |

All pricing evidence is local unit, handler or fixture level. Customer-facing activation remains OFF. [Billing suite](../../tests/billing-sync.test.cjs) · [Checkout and gateway compatibility](../../tests/phase3-pricing-compatibility.test.cjs)
