# P3 implementation update • 18 December 2026

P3 is uncommitted on codex/rotihai-direct-p3, parent 3c559f7ddee85dda2e8c6b5fb50af29479b2be71. [Runtime evidence](P3_RUNTIME_TEST_EVIDENCE.md) supersedes earlier fixture-only notes. The order channel uses the existing billing transaction, gateway attempts, receipts, refund, Partner projection and notification infrastructure. The local verification profile and simulator have run with owner authorization. No schema change in this closure pass.

* server/direct/localProfile.ts, localVerification.ts, simulator.ts and shared/db.ts validate the test environment, exact OTP customer, connection, sender, partner, merchant reference and run. The launcher requires the approved Windows PostgreSQL cluster. scripts/direct-loopback.cjs limits server transports.
* server/direct/store.ts and checkout.ts scope inbox, outbox and notices before row claims. Connection commands are restricted in the local verification profile. Shared cleanup is skipped there. An existing unrelated active mock connection remains present.
* server/adminRoutes.ts requires a matching signed-payment receipt and rejects held refunds, manual settlement, legacy approval, unreleased status advancement and reassignment across kitchens. No separate financial ledger. Existing Partner queue requires confirmed payment.
* AdminLayout, AdminEnvironment and App route Direct separately. DirectSettings, CustomerSimulator, AdminOrders and AdminPayments separate test controls, paid release and held orders. DirectCheckout uses the existing private customer handoff. PartnerDashboard displays attribution.
* Tests include direct-checkout, direct-local-profile and direct-admin-release. [Regression reconciliation](P3_VERIFICATION_REPORT.md) and [acceptance](P3_ACCEPTANCE_REPORT.md) control promotion.

## Earlier implementation snapshot • historical only

# P3 Orders and Payments

## Gate and scope

P2 accepted by owner. The 36-file checkpoint 3c559f7ddee85dda2e8c6b5fb50af29479b2be71 was pushed to codex/rotihai-direct-p2 and matched GitHub refs/heads/codex/rotihai-direct-p2. Local codex/rotihai-direct-p3 starts from that commit. No P3 commit, merge, migration or deployment. Two local P1 operator screenshots remain excluded.

P3 is incomplete. The online workflow is implemented behind disabled controls and tested with fixtures. A signed-in customer can review a private mock conversation's checkout, confirm address, payable and messaging consent, then use the existing hosted checkout and tracking services when eligible. No order can be submitted with the currently authorized local gateway configuration. See [verification](P3_VERIFICATION_REPORT.md). P4 is blocked.

|Area|Existing authority|Change|
|---|---|---|
|Inbound and handoff|P1 tenant gate, P2 encrypted cart|server/direct/index.ts, session.ts, store.ts, operations.ts. Optional schema detection, private fragment link, expiry cleanup and unreadable session handling|
|Identity and basket|requireUser, storage.getUser, catalog, issueQuote, prepareBilling|New server/direct/checkout.ts and checkoutPolicy.ts. One checkout binding per cart revision, fresh review for account, no address book or history access|
|Creation|insertBilledOrder, shared offer reservation and hybrid enrollment|Use same transaction as correlation and cart consumption. Keep payable, charge, hotel cost and configured delivery payout separate. Instant menu only. Scheduled and Roti-specific fulfillment remain excluded.|
|Gateway|OrderGatewayCheckout, orderGateway, paymentReceipts and existing verified webhook|New client/src/pages/DirectCheckout.tsx and route in client/src/App.tsx. No new gateway or settlement ledger|
|Customer and kitchen|Existing order GET, cancellation, admin confirmation and Partner queue|server/routes.ts, adminRoutes.ts, partnerOrderView.ts, partnerRoutes.ts and client/src/pages/partner/PartnerDashboard.tsx. Owner restrictions, pending order gates, WhatsApp badge on web|
|Notifications|P1 enqueue, dispatch, retry and mock provider|Observe committed order, attempt and refund states. Notifications are separate from order transactions. Existing admin release broadcasts remain authoritative.|
|Persistence and tests|P2 and canonical commerce tables|migrations/rotihai-direct/05_checkout.sql, 06_verify_checkout.sql, tests/direct-checkout.test.cjs and fixture import in tests/order-milestones.test.cjs|

## Remaining gates

* Local QA profile requires development on port 5432. The existing gateway rejects that port and permits mock only in test. Do not change port validation, forge payment evidence or use a hosted DB. A separately approved compatible verification profile is needed for actual payment tests.
* COD lacks an approved collection and release contract. The registered-user option in PaymentQRDialog reaches a status reader. Do not imply collection, bypass the Partner confirmation gate or book a receivable. See D06.
* A private capability plus OTP-authenticated account authorizes one synthetic checkout. Links are transferable before claim. Production requires a reviewed identity binding, consent and retention policy. Account saved addresses and repeat orders remain deferred.
* Partner web projection is implemented. Native Partner badge, push and alarm, Customer App UI, live settlement and real end-to-end checkout have no P3 acceptance evidence. No native repository was modified.

[Order sequence](P3_ORDER_LIFECYCLE.md) · [Payment sequence](P3_PAYMENT_LIFECYCLE.md) · [Recovery](P3_PAYMENT_RECONCILIATION.md) · [Installation](DATABASE_DESIGN.md) · [API](API_CONTRACTS.md)

## Remediation gate

[Root cause and proposed profile](P3_PAYMENT_PROFILE_REVIEW.md) and [identity review](P3_SECURITY_REVIEW.md) are design work only. The existing default-port and mock restrictions are unchanged. Revised SQL is additive and reviewed statically. [Pending acceptance record](P3_ACCEPTANCE_REPORT.md) supersedes any implication of completed P3 runtime acceptance.
