# Phase 10 Admin operations

Use the existing Chefs, Delivery Settings, Orders and Subscriptions pages. No duplicate Admin page or routes were added by this phase.

| Need | Existing surface and authority | Verification |
| --- | --- | --- |
| Applicable business type, restaurant eligibility and per-vendor minimum | Existing approved policy revisions attached to the Chef/Admin settings. Locked policy pins are resolved server-side. | Role/validation fixtures PASS. Real grants BLOCKED. |
| Customer delivery charge, hotel compensation and rider rate/funding | Existing delivery slabs, payout rates and independent approved policy fields. | Local positive-rate and Paise fixtures PASS. |
| Unclaimed order, deadlines, fallback, rider and assignment revision | Existing managed delivery section in Admin Orders. Manager/Admin can inspect and record supported revision-aware actions. | Local fixture and UI PASS. Timer worker on shared database BLOCKED. |
| Proof, dispute and manual completion | Existing commitment, pickup and proof reference. Explicit Admin review attestation is validated server-side. | Chromium and HTTP route test PASS. Operations rehearsal BLOCKED. |
| Payment, refund, food, delivery and rider settlement evidence | Existing managed sheet and Super Admin reconciliation endpoint. No payout transfer occurs from the review controls. | Combined Vendor payment form/contract PASS. Real provider records BLOCKED. |
| Subscription rider agreement and adjustments | Existing Subscription adjustment dialog with payout review and Super Admin mutation. | Payout core fixtures PASS. Persisted Admin-to-rider flow BLOCKED. |

Never authorize based solely on client display. Existing [Admin role middleware](../../server/adminAuth.ts), [managed routes](../../server/hybridDeliveryRoutes.ts) and [subscription settlement](../../server/subscriptionRiderSettlement.ts) enforce roles and ledger invariants. [Admin panel](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) · [Policy fixtures](../../tests/hybrid-delivery-admin.test.cjs)
