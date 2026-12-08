# RotiHai Hybrid Delivery Phase 4 backend implementation

**Founder review · 3 December 2026**

Phase 4 adds managed delivery decisions and a single delivery entitlement to eligible new ordinary orders. Rollout remains off. Production enrollment is rejected even if the Phase 4 environment variables are supplied. The changes affect the local backend worktree. Existing services, mobile apps and existing databases were left in their prior state.

## Before-edit reuse inventory

| Existing capability | Implementation use |
| --- | --- |
| Chef business type, pincode coverage and seller radius | `chefs.chefType`, `maxDeliveryDistanceKm` and `servicePincodes` remain the business and coverage inputs. Home Chef and unknown types retain existing platform delivery. |
| Phase 2 policy revisions | The resolver queries immutable approved or disabled timeline entries, validates existing business and vendor policy rules, and pins commercial references. It skips draft/future revisions without promoting an older approval past an effective disable. |
| Phase 3 quote | The existing reviewed quote is rechecked inside the current order insertion transaction. Agreed line costs and markup come from the private quote. The frozen customer slab and exact customer payable remain authoritative. |
| Rider price and workflow | Existing rated distance and pincode rules supply the matched rider rate. Existing rider endpoint paths, statuses, order assignment fields and rider availability carry the managed route. The runtime uses a real configured rate for a managed fallback. |
| Authentication and delivery notifications | Existing Partner, Delivery and Admin middleware apply to the extended routes. Managed broadcasts reuse the committed prepared-offer WebSocket and pending notification paths, and filter the eligible pool. |
| Payment and subscriptions | The existing immutable bill, idempotency, receipt and payment flows remain the buyer's source of truth. Subscription schedules, claims and paid terms stay on their existing paths. |

[Phase 1 design](../HYBRID_DELIVERY_PHASE_1_AUDIT_AND_DESIGN.md) · [Phase 2 handoff](../HYBRID_DELIVERY_PHASE_2_ADMIN_CONFIGURATION.md) · [Phase 3 handoff](./PHASE_3_PRICING_IMPLEMENTATION.md)

## Resolver and order enrollment

A restaurant needs an approved effective business policy and a compatible vendor policy. The resolver checks chef eligibility and coverage, selected variant and quantity, exact pinned policy references, rider rate, payout cap and shortfall funding. It validates payout references and captures a durable copy of the Phase 3 private basis with the selected financial versions. Missing or ambiguous agreed variant value makes the hotel option unavailable. A managed restaurant proceeds through a funded platform option where permitted. An approved managed configuration with no permitted route gives a pricing/availability error before the order can be charged. Existing Platform Only orders and unmarked historical orders continue through the legacy workflow.

The Phase 3 billing transaction inserts the order and execution together. The marker `billingSnapshot.hybridDeliveryVersion=1` identifies that order for the rest of its life. The execution is the private authority for managed terms, with the snapshot, order ID and quote ID linked. The customer bill and legacy item values remain the original snapshots. Managed rider earnings use the private entitlement and frozen contract rate. Legacy chef payouts are guarded for managed orders so the parent-product hotel cost cannot fund managed settlement. [Resolver](../../server/hybridDeliveryPolicyResolver.ts), [billing transaction](../../server/billing.ts), [runtime migration](../../migrations/20261203_hybrid_delivery_runtime.sql).

## Runtime and operational safeguards

- The separate `ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED` and `ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED` values default off. Enrollment also requires pricing V2, an allowed nonproduction environment, and detected billing, approval, coverage and operational database safeguards. The Admin configuration flag is independent.
- Server-side authorization and a row lock on the existing order precede the execution lock. Matching operation ID, actor and command replay safely. Stale revisions and competing actions conflict. A current assignment token and assignee identity are required before pickup or completion.
- Financial authority and delivery state are separate from customer billing. Partner acceptance starts the saved hotel clock. Explicit or timed fallback opens a bounded platform offer only under the saved terms. Route changes, cancellation, assignment and earned entitlement are written before the outbox sends any offer.
- The managed offer publisher checks current state and explicit rider pincode coverage. Browser/WebSocket/pending notifications reuse the current mechanisms. Managed offers do not enter the existing native Expo queue because that job has no managed offer revision. At-least-once delivery may repeat after an external send followed by a process crash. Claim authorization and operation IDs still provide one assignment outcome.
- A legacy unpaid expiry closes the managed execution and appends the corresponding event. Other legacy order updates cannot change managed assignments, kitchen, item costs or financial outcomes. The order's saved payable remains authoritative for all payment retries and refunds.

[Transaction and outbox](../../server/hybridDeliveryEngine.ts) · [Assignment state machine](./PHASE_4_ASSIGNMENT_STATE_MACHINE.md) · [Financial reconciliation](./PHASE_4_FINANCIAL_RECONCILIATION.md)

## Changed files

| Area | Files |
| --- | --- |
| Resolution and state | [hybridDeliveryPolicyResolver.ts](../../server/hybridDeliveryPolicyResolver.ts), [hybridDeliveryExecution.ts](../../shared/hybridDeliveryExecution.ts), [hybridDeliveryEngine.ts](../../server/hybridDeliveryEngine.ts) |
| Enrollment and existing order actions | [billing.ts](../../server/billing.ts), [storage.ts](../../server/storage.ts), [routes.ts](../../server/routes.ts), [adminRoutes.ts](../../server/adminRoutes.ts), [partnerRoutes.ts](../../server/partnerRoutes.ts) |
| Managed API and rider transport | [hybridDeliveryRoutes.ts](../../server/hybridDeliveryRoutes.ts), [deliveryRoutes.ts](../../server/deliveryRoutes.ts), [websocket.ts](../../server/websocket.ts), [hybridRiderView.ts](../../server/hybridRiderView.ts) |
| Tests | [Resolver](../../tests/hybrid-delivery-policy-resolver.test.cjs), [state and finance](../../tests/hybrid-delivery-execution.test.cjs), [engine adapter](../../tests/hybrid-delivery-engine.test.cjs), [rider routes and notifications](../../tests/hybrid-delivery-rider.test.cjs), [billing integration](../../tests/billing-sync.test.cjs), [lifecycle fixture dependencies](../../tests/order-milestones.test.cjs) |
| SQL and handoff | [Migration review and SQL links](./PHASE_4_MIGRATION_REVIEW.md), [assignment](./PHASE_4_ASSIGNMENT_STATE_MACHINE.md), [financial](./PHASE_4_FINANCIAL_RECONCILIATION.md), [API](./PHASE_4_API_CONTRACTS.md), this report |

## Verification

| Check | Result |
| --- | --- |
| Targeted database-free suite | **215 passed, 0 failed.** Included managed decision/resolver/engine and rider transport tests plus legacy checkout, kitchen and rider lifecycle, payment, referrals, wallet, Admin authorization, and subscription regressions. |
| Managed financial evidence | Verified hotel completion earns the recorded ₹25 against ₹30 customer delivery. Delivery refund requires a same-order verified gateway record or allowed external attestation, is capped, and leaves stored ₹240 payable intact. Duplicate references and source overlap are rejected. |
| Server bundle | Passed with output in a temporary folder. |
| Full workspace TypeScript | A pre-existing Admin Chef icon diagnostic remains in the user's worktree at `client/src/pages/admin/AdminChefs.tsx:596` (`title` is not part of the Lucide icon props). |
| Phase 4 PostgreSQL | **Not run.** Migration and disposable SQL are prepared for review. The first regression command also included the legacy lifecycle fixture that starts its own disposable PostgreSQL cluster. That fixture failed before validating its lifecycle, and was excluded from the final database-free run. It did not use a configured development or production database or apply Phase 4 SQL. |

The SQL artifacts were prepared for an explicitly approved disposable PostgreSQL environment and were not executed. Real PostgreSQL locking, trigger behavior, concurrent Admin/rider assignment and timeout races remain unverified in PostgreSQL. No payment transfer or real rider broadcast ran in verification. The focused engine and rider tests use mocked transactions/transports, so their passing results verify application behavior without proving PostgreSQL lock behavior.

## Phase 5 dependencies

1. Add the Partner and Rider interface support described in the API handoff. Verify the current released clients remain on the legacy path until then.
2. Reconcile the Phase 2 Admin copy with Phase 4 runtime behavior. Drafts remain inactive and do not suspend a previously effective approval. Approve the merchant proof and verified hotel handoff procedure, rider pincode coverage entry, dispatch timeout policy, shortfall sponsorship, cancellations after pickup and financial corrections. A partner commitment alone never records an earning.
3. Validate database preflight, concurrency, permissions, payout-reference uniqueness and rollback in a disposable environment. Verify approved areas have rider supply and produce no real notifications in test.
4. Review native offer push support with delivery-revision checks, stable notification identity and existing driver retry behavior. Review multi-tender refunds and closed-order reconciliation separately.
5. Preserve the existing bill on rollback. Drain marked records through managed actions and review queues. Approve release and production activation separately.

[API examples and client requirements](./PHASE_4_API_CONTRACTS.md) · [Migration review](./PHASE_4_MIGRATION_REVIEW.md)
