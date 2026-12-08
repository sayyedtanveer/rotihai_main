# RotiHai Phase 6 readiness report

**Decision: HOLD.** The current evidence supports mock and local-device verification. It does not authorize the proposed hotel pilot or production activation. Ten real PostgreSQL checks, an authorized payment sandbox, Android/iOS provider push, and a complete food and subscription-rider settlement path remain open.

## Phase 1–5 evidence matrix

| Capability | Evidence class | Phase 6 finding |
| --- | --- | --- |
| Admin business classification, vendor-specific minimum and independent hotel compensation | Implemented, mock-tested | Existing Admin settings and policy revisions distinguish Home Chef and restaurant policy. No approved policy keeps the existing route. Database role/grant validation remains blocked. [Admin policy](../../server/adminHybridDelivery.ts) · [Policy resolver](../../server/hybridDeliveryPolicyResolver.ts) |
| Customer V2 fee, wallet, quote and agreed variant value | Implemented, independently verified in isolated test execution | Real loopback quote HTTP uses mock storage; pricing and fallback use the reviewed paise basis. No stored order was repriced. [Billing](../../server/billing.ts) · [Pricing regression](../../tests/phase3-pricing-compatibility.test.cjs) |
| Hotel self-delivery, confirmation timeout and platform dispatch | Implemented, mock-tested | Command transitions check role, timing, pickup and saved route capability. Competing actor transactions need real database verification. [Transition engine](../../shared/hybridDeliveryExecution.ts) |
| Partner Web and Mobile | Implemented, independently verified in fixtures | Existing cards/screens worked under fixture revisions, timeout and conflict recovery. Phase 6 corrected managed income reads that had used legacy retail fallback. [Partner routes](../../server/partnerRoutes.ts) · [E2E results](PHASE_6_PARTNER_RIDER_E2E_RESULTS.md) |
| Rider Web | Implemented, independently verified in Chromium fixture | Two sessions covered authorization, competing claim, expiry, transient retry and delivery. PostgreSQL locking remains unverified. [Browser fixture](../../tests/hybrid-rider-browser.cjs) |
| Rider Expo | Implemented, partly independently verified on a physical Android device | Existing dev client reached a synthetic loopback API for legacy sign-in, claim and delivery. Managed operations and payloads have fixture coverage. Release sign-in and handset push remain blocked. [Native results](PHASE_6_NATIVE_DEVICE_PUSH_RESULTS.md) |
| Admin Orders and hotel proof | Implemented, mock-tested | The existing sheet displays saved evidence references, dispute and reconciliation. Explicit evidence review is now checked at the HTTP boundary. The SOP requires operational approval. [Evidence route test](../../tests/phase6-hotel-evidence.test.cjs) · [Proof SOP](PHASE_6_HOTEL_PROOF_OPERATIONS_SOP.md) |
| Delivery entitlement and adjustments | Implemented, mock-tested | One authorized route earns the delivery entitlement. Integer-paise results and immutable bill assertions pass in fixtures. Provider references, DB constraints and actual reversal remain blocked. [Financial results](PHASE_6_FINANCIAL_RECONCILIATION_RESULTS.md) |
| Managed hotel food settlement | Missing | The agreed food balance is saved/readable. The managed delivery settlement endpoint settles delivery entitlement and Phase 4 guards block legacy payout posting for managed orders. No verified managed food settlement path was found. |
| Delivery-inclusive subscriptions | Mixed | No incremental delivery collection and delivery-log progression passed in fixtures. No verified contractual per-drop rider payout posting path was found. Existing subscription contracts were preserved. [Subscription and financial coverage](PHASE_6_FINANCIAL_RECONCILIATION_RESULTS.md) |
| Source control, release and live infrastructure | Blocked | Rider source exists in its current directory without Git metadata. Approved provenance, Rider production API origin, native signing/notification identity and rollback rehearsal remain pending. |

## Readiness checklist

**PASS** applies only to the evidence in the third column. A mock pass does not clear a critical real-environment gate.

| Item | Result | Evidence or next verification |
| --- | --- | --- |
| Database migrations and role grants | BLOCKED | Source review complete. Run against a separately approved disposable database. [Migration and concurrency report](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) |
| API compatibility | PASS | Node backend suite, audited gateway-provider mocks and client fixture contracts. [API and E2E](PHASE_6_PARTNER_RIDER_E2E_RESULTS.md) |
| Admin configuration | PASS | Policy validators, revision and authorization mocks. The separate database role/grant gate is blocked. |
| Web UI | PASS | Partner and Admin Chromium tests and Rider two-session fixture. Temporary Web client and server bundles built. |
| Customer Mobile | PASS | 2,053 tests, TypeScript and temporary Android/iOS Expo exports. Provider and persisted checkout are separate blocked gates. |
| Partner Mobile | PASS | 66 targeted app cases, TypeScript and temporary Android/iOS Expo exports. No device claim is made for Partner Mobile. |
| Rider Mobile release sign-in and signing | BLOCKED | Existing fixture-only login guard is intact. Current JS completed the Android legacy device smoke. An approved release origin and packaging identity are still required. |
| Android notification behavior | BLOCKED | Device foreground WebSocket verified. Installed debug client lacks Android notification permission and no approved Expo/FCM test identity was supplied. |
| iOS notification behavior | BLOCKED | iOS Expo bundle exported. No iOS simulator or handset and approved Expo/APNs provider were available. |
| Payment gateway sandbox capture/refund | BLOCKED | Four database-free provider and cryptographic-signature fixtures passed. Approved isolated gateway and persisted refund fixture unavailable. |
| Hotel delivery proof in operation | BLOCKED | App flow and attestation passed in fixtures. Founder must approve external evidence source, reviewers and retention. |
| Rider assignment concurrency | BLOCKED | Browser and transition fixtures indicate one winner. All ten real PostgreSQL scenarios await an authorized environment. |
| Full financial reconciliation | FAIL | Delivery cases reconcile in paise. Managed food settlement and subscription per-drop rider payable are missing from the verified path. Refund/provider and database verification are also blocked. |
| Logs, alerts and audit history | BLOCKED | Sensitive rider-auth logging removed. Worker, provider retry, course correction and audit monitoring require a rehearsal with persisted fixtures. |
| Backup and rollback | BLOCKED | Written plan includes draining existing managed orders. No approved archive/restore or rollback drill ran. |
| Existing subscriptions and existing ordinary orders | PASS | Existing renewal, legacy coverage, billing, wallet, referrals, milestone and order-history fixture regressions passed. Subscription rider payout remains a separate failing gate. |
| Security and role permissions | PASS | Targeted fixture tests cover inactive and expired sessions, correct rider role, owned orders and explicit Admin attestation. Live database roles and multi-process revocation remain separate verification work. |

## Corrections and regression evidence

| Demonstrated issue | Minimal correction | Verification and regression risk |
| --- | --- | --- |
| Evidence checkbox applied only in Admin Web | [Admin HTTP command](../../server/hybridDeliveryRoutes.ts) requires literal `evidenceReviewed: true`; [Admin sheet](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) sends it. The canonical command and operation fingerprint are preserved. | [Route test](../../tests/phase6-hotel-evidence.test.cjs) first reproduced a bare reference returning 200, then passed with invalid attestations rejected. Update Web and backend together so an old sheet cannot send an obsolete command shape. |
| Rider credentials were partially logged and token checks accepted identities without a current active rider | [Rider auth](../../server/deliveryAuth.ts) verifies a signed expiring rider identity and the active account; production rejects the development signing key. [Socket authorization](../../server/websocket.ts), [refresh](../../server/deliveryRoutes.ts) and [Admin deactivation](../../server/adminRoutes.ts) use current account status. [HTTP summaries](../../server/index.ts) omit Rider API payloads. | [Authorization tests](../../tests/phase6-rider-authorization.test.cjs) cover valid, expired, wrong-role, suspended and failed lookup cases and verify no credential logging. Expired or inactive sessions require reauthentication. Verify revocation across multiple processes before rollout. |
| A legacy assigned-order query could return unassigned out-for-delivery orders with private data | [Storage](../../server/storage.ts) and [Rider HTTP](../../server/deliveryRoutes.ts) both require current order ownership. | [Rider API fixture](../../tests/hybrid-delivery-rider.test.cjs) checks ownership while maintaining the intended assigned-order view. |
| Partner managed reports repriced private hotel food through legacy item fields; legacy Admin payout reads could create rows for managed orders | Existing reports read the persisted hotel food basis, omit retail values for managed rows and leave managed posting to the existing reconciliation path. [Partner controller](../../server/partnerRoutes.ts) · [Payout storage](../../server/storage.ts) | [Financial fixture suite](../../tests/phase6-financial.test.cjs) compares full bills and independent entitlements. Unsupported or missing managed amounts are marked unavailable. A future approved food settlement path still needs separate design or proof. |
| Exact concurrent checkout retry could fail when the first request took the last scheduled slot | [Order admission](../../server/routes.ts) keeps the existing slot lock. [Billing](../../server/billing.ts) resolves an exact locked replay before applying the capacity check for a new order. | The [billing regression](../../tests/billing-sync.test.cjs) covers two concurrent fixture attempts, exact replay, conflicting payload and denial for a new full-slot order. PostgreSQL transaction verification stays blocked. |

## Executed checks

- The primary repository passed TypeScript, temporary Web client and server builds, 358 database-free Node regressions, six audited Jest suites with 96 passing cases, and four standalone Cashfree provider mocks.
- The Partner and Admin Chromium fixture passed two cases. The two-rider Chromium fixture passed at 1024- and 390-pixel widths.
- Customer Mobile passed 2,053 cases. Partner Mobile passed 66 cases. Rider Expo passed 25 cases. All three passed TypeScript and temporary Android/iOS platform bundle exports.
- The Rider Expo real Android smoke verified synthetic sign-in, foreground WebSocket, legacy claim, acceptance, kitchen readiness, pickup, Delivered, displayed earnings, online/offline switching, logout and reauthentication. [Device detail and limitations](PHASE_6_NATIVE_DEVICE_PUSH_RESULTS.md)

## Verification environment and limitations

Checks used the current Windows workspace, local synthetic accounts, intercepted Chromium requests, test-only HTTP/WebSocket APIs, and offline temporary builds. The generic top-level Node suite excludes the named legacy PostgreSQL-starting case. Database-bound Jest and payment integration suites were excluded. One earlier Rider regression command placed the test skip flag after file paths. It was interrupted and excluded because that ordering could select an existing legacy self-contained PostgreSQL harness. No PostgreSQL test result was recorded and no existing database was contacted. See the native report for exact evidence and the corrected rerun. No actual money movement, production notifications, historical balance change, deployment, commit, push or Rider Git initialization was performed. Production Hybrid Delivery activation remains off.

The scoped real-device and fixture results, exact remaining steps, and pilot rollback gates are recorded in the companion reports. [Database](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md) · [Financial](PHASE_6_FINANCIAL_RECONCILIATION_RESULTS.md) · [E2E](PHASE_6_PARTNER_RIDER_E2E_RESULTS.md) · [Native push](PHASE_6_NATIVE_DEVICE_PUSH_RESULTS.md) · [Proof SOP](PHASE_6_HOTEL_PROOF_OPERATIONS_SOP.md) · [Pilot and rollback](PHASE_6_PILOT_AND_ROLLBACK_PLAN.md)
