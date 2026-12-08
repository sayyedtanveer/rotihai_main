# RotiHai Phase 7 financial closure

**Decision: hold the pilot.** Managed hotel food and approved prepaid rider liabilities now have accounting paths. Real PostgreSQL concurrency, evidence reconciliation and end-to-end Android provider push still require approved test targets. Production enrollment remains off.

## Before and after inventory

| Existing architecture | Phase 7 change |
| --- | --- |
| Immutable customer bill and paid-order verification | Same bill, customer fees, wallet tender, coupons and receipt paths. Admin shows the saved selling food, fee, wallet and external payable alongside the recorded status. |
| Phase 4 execution, revision, entitlement and append-only events | Adds food liability to the existing managed order reconciliation. Completion earns saved hotel food across either route. Vendor payment, adjustments and cancellation review use the existing Super Admin endpoint. No legacy payout row is created. [Engine](../../server/hybridDeliveryEngine.ts) · [Reducer](../../shared/hybridDeliveryExecution.ts) |
| Legacy Chef payout and ordinary rider earnings | Legacy contracts use existing code. Managed food, hotel delivery and rider outcomes use their dedicated saved components. |
| Subscription agreement, scheduled delivery and included charge | An explicitly approved agreement references the existing subscription and freezes eligible future payout/funding. Its delivery log, delivery count and earned event advance atomically. [Subscription settlement](../../server/subscriptionRiderSettlement.ts) |
| Admin order details and subscription adjustment dialog | Existing [managed order panel](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) and [subscription dialog](../../client/src/pages/admin/AdminSubscriptions.tsx) now provide ledger review and evidence-backed actions. |
| Existing notification enrollment, transport and app | The Rider EAS project remains separate. Native permission and lifecycle are evaluated independently from financial correctness. [Notification report](PHASE_7_RIDER_NOTIFICATION_VERIFICATION.md) |

## Reconciliation dimensions

The customer paid state, billed food, discounts, fees, wallet and external payable are independent of the vendor and rider liabilities. A gateway refund must be successful, belong to its order and cover the amount attributed to the recorded components. Allocation records store verified external references and do not send money. Tax and gateway expense remain separate source records where available. Gross contribution excludes those expenses, and wallet tender and internal subsidy do not create additional revenue.

For the ₹200 food sale plus ₹30 delivery example, ₹180 food and ₹25 hotel delivery yield ₹205 total hotel payable and ₹25 gross contribution before costs and taxes. A ₹22 prepaid rider drop creates an earned rider obligation with ₹0 incremental customer charge. These examples pass in fixtures.

[Hotel food settlement](PHASE_7_HOTEL_FOOD_SETTLEMENT.md) · [Subscription rider settlement](PHASE_7_SUBSCRIPTION_RIDER_PAYOUT.md) · [Runtime drain](PHASE_7_RUNTIME_DRAIN_AND_ROLLBACK.md) · [Tests](PHASE_7_FINANCIAL_TEST_RESULTS.md) · [Migration review](PHASE_7_DATABASE_MIGRATION_REVIEW.md) · [Notifications and device](PHASE_7_RIDER_NOTIFICATION_VERIFICATION.md)

## Changed files

- Primary backend and shared logic. `shared/hybridDeliveryExecution.ts`, `server/hybridDeliveryEngine.ts`, `server/hybridDeliveryRoutes.ts`, `server/subscriptionRiderSettlement.ts`, `server/deliveryRoutes.ts`, `server/deliveryClaimPush.ts`, `server/websocket.ts`, `.env.example`.
- Admin interfaces. `client/src/components/admin/AdminHybridDeliveryPanel.tsx`, `client/src/components/admin/AdminSubscriptionRiderSettlement.tsx`, `client/src/pages/admin/AdminSubscriptions.tsx`.
- Reviewed SQL and fixtures. `migrations/20261203_phase7_subscription_rider_settlement.sql`, `tests/phase7-disposable-subscription.mjs`, `tests/phase7-settlement.test.cjs`, `tests/hybrid-delivery-engine.test.cjs`, `tests/hybrid-delivery-rider.test.cjs`, `tests/phase3-pricing-compatibility.test.cjs`, `tests/phase6-hotel-evidence.test.cjs`, `tests/phase5-partner-web-browser.cjs`, `tests/mobile/delivery-claim-push.test.cjs`.
- Rider app. `app.json`, `app.config.js`, `.env.example`, `src/claimPush.ts`, `src/Rider.tsx`, `tests/push-permission.test.cjs`, `docs/DELIVERY_PUSH.md` under the existing Rider directory.
- Reports. The seven Phase 7 Markdown deliverables linked above.
