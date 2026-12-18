# P4 opening increment

Base codex/rotihai-direct-p4 at verified GitHub P3 f68a91b4a5470d468f9c202b9f7f79b2a4952ebb. No P4 publication.

## Cross-repository implementation matrix

Web root C:/Users/sayye/.codex/worktrees/rotihai-direct-p1/Replitrotihai on codex/rotihai-direct-p4. Native roots relative to C:/Users/sayye/source/repos. Source inventory only.

|Surface|Existing integration|Remaining work|
|---|---|---|
|Backend|server/direct/operations.ts, partnerRoutes.ts and partnerOrderView.ts scope support and kitchen data|Prove receipt, transition and cancellation isolation across A/B|
|Partner Web|PartnerDashboard WhatsApp badge and DirectJourneys handoff|Search and assignment filters added. Verify release reference and handover races|
|Admin Web|DirectSettings, AdminPayments and AdminOrders|Check operational reporting and refunds against settlement|
|Customer Web|DirectCheckout, MyOrders and OrderTracking|Verify authorized tracking, cancellation and receipts|
|rotihai-user main|orderPresentation.ts, refreshCustomerOrder.ts and orderNotificationTap.ts|Verify native history, identity and navigation|
|RotiHaiMobileApp main|OrdersScreen.tsx shows quantities. ConfirmedOrderAlert.tsx uses orderAlarm|P3 WAV only published bd43b87dabb66bbedd389562de02aca8806167c4. Verify bundled audio, source badge, variants and lifecycle on device|
|rotihai-delivery dev|src/OrderCard.tsx exposes claim and pickup actions|Validate assigned-only address, competing claims, recovery and payout|
|Notifications|server/websocket.ts uses partnerOrderView for new and updated orders|Test delivery, deduplication, app states and dismissal on devices|

## P4.3 first increment

DirectJourneys searches the latest 100 scoped conversations by hotel, conversation or released order ID. Filters use existing state, claim and ownership flags. Existing versioned actions remain authoritative. No schema change. Unread tracking, full history, closure and audit design remain open. Resolve retention and access before storing any additional content.

## Partner checkpoint and unread support

Partner main 92fff5d90b10d519fb8f6cbdf30b391d50720490 now includes the previously local notification wiring, foreground tone, operations UI and tests. Remote SHA verified. No private Firebase file, staging directory or execution logs published.

The web inbox now tracks the latest support text using an optional flag inside the existing encrypted session. Each new support text resets the flag. Only the assigned Partner may mark it read. Reply marks it read and release makes the question visible as unread for reassignment. No new table or transcript. The opening unread backlog item above is superseded for latest-message status only.

## Current implementation and files

This section supersedes the opening inventory and earlier pending items. Refer to the [A–L matrix](P4_ACCEPTANCE_REPORT.md) for the exact evidence boundary.

|Area|Paths and outcome|
|---|---|
|4.1–2 Partner|Existing shared Partner queue and projection retain source, quantity, variant and cooking instructions. RotiHaiMobileApp src/core/api/partner.types.ts and src/presentation/partner/screens/OrdersScreen.tsx add a WhatsApp label. Local working files on main only.|
|4.3 Inbox|client/src/components/DirectJourneys.tsx, directInbox.ts and server/direct/{journey,operations,session}.ts add search, owner filters, last question read state, claim controls, release, close, resume and message and support activity. Closing expires the session and clears the cart. No transcript archive.|
|4.4 Alerts|Reused Partner foreground and push notification code. Current P4 device test used a synthetic bundle. Background, terminated and multi-device behavior still require hardware evidence.|
|4.5–6 Delivery|Existing server/hybridDeliveryEngine.ts, hybridRiderView.ts and shared/hybridDeliveryExecution.ts handle both routes. The Rider app on dev uses existing assignment and payment contracts. No Rider code edits or second job queue. Hotel readiness uses the existing 09 SQL.|
|4.7–8 Tracking|server/direct/{index,checkout,checkoutPolicy,store}.ts and client/src/pages/DirectCheckout.tsx project committed status and locale into the existing outbox. Tracking requires ownership and expires after 24 hours from consent. STOP and START are scoped to the connection and sender.|
|4.9 Admin|server/direct/routes.ts and client/src/components/admin/DirectSettings.tsx restrict order fields, scope by environment and run, and show method, route, refund state and filters. Source is fixed to WhatsApp. Only latest 500 rows are shown. Existing global Orders serves other channels.|
|4.10 Financial|Shared receipt, refund, tax, invoice, wallet and entitlement logic retained. No new ledger or payout automation.|
|4.11 Tests|tests/direct-{inbox,progress,foundation}.test.ts, tests/direct-p4-postgres.cjs, tests/direct-p4-race.test.cjs, tests/customer-bill-card.test.cjs and evidence in this directory. Customer tests/fulfillment-matrix.test.cjs and tests/push-registration.test.cjs adapt the existing test doubles and select the P4 backend. Customer app runtime unchanged. Existing unrelated staged changes remain outside this work.|

The only authorized local migration was database/manual-migrations/hybrid-delivery/09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql. Verified the table and guard trigger on 127.0.0.1:5432/rotihai. No migration in hosted environments.

## P4 follow-up · WA-09, WA-11, WA-12, WA-13 and WA-15

[Payment regression](P4_PAYMENT_VERIFICATION.md) supersedes the earlier skipped gateway case. The shared gateway concurrency fix and expanded persistence checks passed 6/6 including Chrome and Mobile API, zero skips. Earlier suite counts overlap. Three USB test APKs matched their installed SHA-256 hashes and cold-launched with embedded JavaScript. Customer reached the pincode screen, Partner reached the dashboard and Rider reached sign-in. The phone received HTTP 200 from the local backend through USB. These are startup checks. The separate Rider fixture completed delivery. Full native checkout, cross-device notification lifecycle and one linked Direct order through financial reporting remain open. P4 acceptance pending. P5 and P6 have not started.
## 18 December · WA-12, WA-13, WA-15 and WA-16

[Android and settlement evidence](P4_ANDROID_FOLLOWUP.md) supersedes the earlier device and migration status. Customer reached native ₹91 review and removed the test item. Owner confirmed the custom Partner alarm on a synthetic v2 background push. The isolated device and server tests remain separate. Partner npm test passed 49/49, chef push messages 6/6 and cross-app alarm checks 6/6. Both typechecks passed. Hybrid reconciliation and rollback passed. Approved SQL 07 and 08 completed locally only, after disposable validation. The owner selected latest support question and event metadata only. No full transcript. Outstanding checks include one linked Direct journey through settlement, integrated native registration and paid-order foreground handling, cross-device resolution and customer cancellation. P4 is open and remains uncommitted. P5 NO-GO.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.
