# RotiHai Cashfree integration

## RH-189 local candidate

Coupon orders retain their saved amount. Failed and abandoned attempts release the reservation. A late capture after release must enter payment review. Do not start another payment against that order. The existing receipt transaction rolls back changes on a reservation conflict. A full successful gateway refund on a cancelled or rejected external-only order restores capacity once. Partial refunds, mixed tender and delivered orders do not automatically restore capacity. See [accounting and rollout notes](../business/REWARDS_REMEDIATION.md).

Initial read-only audit and follow-up sandbox/readiness work, 2026-12-07 IST. Existing [sandbox runbook](../CASHFREE_SANDBOX.md) and [pricing architecture](../business/ROTIHAI_PRICING_MODEL.md).

| Surface | Status | Evidence |
| --- | --- | --- |
| Backend | **PARTIAL** | Sandbox and mock payment sessions, verified receipts and refunds exist. Production configuration preflight exists. Live runtime remains locked. |
| Customer Web | **PARTIAL** | Sandbox hosted modal and server reconciliation are implemented. Real provider checkout and return were not exercised. |
| Customer Android | **PARTIAL** | An arm64 debug APK contains the Cashfree native bridge. Provider payment and native callbacks on a physical device remain **BLOCKED** pending sandbox setup and a connected device. |
| Kiro Admin | **PARTIAL** | Order-based payments, a sandbox refund API and read-only transaction/refund evidence exist. Dedicated merchant settlement reconciliation remains outside the gateway integration. |

## Configuration and exact API contract

With ROTIHAI_QA_FEATURES_ENABLED=true, the verified Render QA profile can use Cashfree sandbox against the approved QA database without a loopback override. The return origin must be an allowed QA frontend. The optional webhook URL must match the Render external URL and sandbox webhook path. The provider, saved bill, receipt and refund validations are unchanged. Guest payment proofs and owner-authorized test documents are supported. Alternatively, the manual profile can use an admin or manager initiated GPay simulator on pending google-pay QA orders. This is a simulated receipt, never bank verification. See [QA setup](../deployment/qa-features.md). Offline policy, mocked HTTP startup, signature, provider and payment tests passed. No external checkout, webhook delivery, refund or database fixture was executed.

By default, hosted QA request boundaries reject external Cashfree execution and Google
Pay verification or simulation. Saved payment status remains a DB read.
The normal Express API can start in hosted QA without loading a live payment
provider. The offline startup test verifies that Google Pay verification returns
`503` and public payment settings expose no live merchant UPI details. Hosted
QA does not seed merchant settings on startup. No hosted provider calls were
made and no payment simulator is enabled.

Audit source is the local development working tree at HEAD `8a9cdc5e156d45e2cf038a3b5bbfefe0b745846a`; the hash does not include working-tree changes. The native source reviewed was the Customer `.local/gst-mobile` development worktree.

- Backend uses server-side REST fetch against `https://sandbox.cashfree.com/pg`, API version `2026-01-01`. It calls Create Order, Get Order, Get Payments for an Order, Create Refund and Get Refund. The create request carries a stable idempotency key and resolves a 409 via Get Order.
- `ROTIHAI_ORDER_PAYMENT_PROVIDER` defaults to manual. `mock` requires test mode and a configured `ROTIHAI_MOCK_WEBHOOK_SECRET`. `cashfree_sandbox` requires development/test, `CASHFREE_ENV=sandbox`, `CASHFREE_SANDBOX_CLIENT_ID`, `CASHFREE_SANDBOX_CLIENT_SECRET`, HTTPS `CASHFREE_SANDBOX_RETURN_ORIGIN`, and optionally an HTTPS `CASHFREE_SANDBOX_NOTIFY_URL` on the webhook path. Outside the verified hosted QA sandbox, both modes require matching `DATABASE_URL` and `ROTIHAI_PAYMENT_TEST_DATABASE_URL` on explicit non-default loopback PostgreSQL ports. Port 5432 is rejected. Production Cashfree execution is explicitly locked. [Provider configuration](../../server/services/gatewayProvider.ts#L28)
- The Express router mounts at `/api/payments/gateway`. POST `/orders/:orderId/session` and `/orders/:orderId/reconcile` require the verified order owner or a saved order-bound guest `X-RotiHai-Payment-Proof`. POST `/orders/:orderId/refunds` requires Admin/Manager authentication and accepts a refund UUID and paise amount. POST `/webhook` verifies the signature; responses use `Cache-Control: no-store`. [Mount](../../server/routes.ts#L435) · [Routes](../../server/routes/orderGatewayRoutes.ts#L15)
- Express stores received raw bytes. The signature verifier checks the Base64 HMAC-SHA256 of timestamp plus raw body with timing-safe comparison. It rejects malformed and excessively future timestamps. It does not reject all older signed events, so receipt/refund idempotency remains material. [Raw body and log exclusion](../../server/index.ts#L74) · [Signature implementation](../../server/services/gatewayProvider.ts#L59)
- Customer Web uses JS v3 from `sdk.cashfree.com` in sandbox modal mode. Provider return opens `/track/:orderId?cashfree=1`; this triggers reconciliation, not payment confirmation. Customer Android uses `react-native-cashfree-pg-sdk` 2.5.1 and `cashfree-pg-api-contract` 2.2.0 in the inspected worktree. The native adapter opens sandbox checkout; callbacks and foreground resume recheck the saved order. It displays pending authorization, failure and abandoned states separately. [Web gateway](../../client/src/components/OrderGatewayCheckout.tsx#L26)
- Kiro Admin Payments reads `GET /api/admin/orders` and uses legacy `PATCH /api/admin/orders/:orderId/payment`. The screen now exposes saved attempt, receipt and refund evidence by order ID. The evidence route is read-only and requires an Admin/Manager session. The sandbox refund route remains distinct. Automated Cashfree fees or merchant settlement import and bank matching were not found in this gateway. [Admin screen](../../client/src/pages/admin/AdminPayments.tsx#L83)
- `order_gateway_attempts` has one row per local order, unique merchant ID and request key, an INR payable recorded in paise, optional provider order/session IDs and latest event state/time. `order_gateway_refunds` has a UUID primary key, attempt foreign key, amount, state and unique provider refund ID. The separate [payment receipts migration](../../migrations/20261124_payment_receipts.sql) and [gateway migration](../../migrations/20261201_sandbox_gateway.sql) define the constraints.

Historical evidence in the sandbox runbook includes a mock backend/HTTP test, concurrent confirmation and partial/over-limit refunds. It also reports a partial Chrome mock run, absent sandbox credentials at that time, and a Gradle Maven TLS blocker before a verified SDK-capable Android payment build. Those results are historical. Credential presence, bank evidence, provider-origin webhook delivery and installed payment SDK linking were not verified in this audit.


## Bill, verification and settlement

The separate payment receipts migration creates `payment_receipts` and a partial unique index allowing only one confirmed receipt per order. Admin also has an exception query for non-confirmed receipt outcomes. That query is evidence of application-level receipt review and does not establish provider settlement reconciliation. [Receipt schema](../../migrations/20261124_payment_receipts.sql#L2) · [Admin exception query](../../server/adminRoutes.ts#L132)

The [quote and order flow](../../server/billing.ts) saves the payable after delivery, platform charges, discounts, approved additional GST and wallet tender. Included GST remains inside its line price. The gateway uses the exact saved payable in paise, confirms it against the stored total and sends INR. Zero external tender uses the receipt path without a provider charge. A verified provider success must match order, transaction, currency and amount. Browser return, native callback, pending, failure or abandonment do not confirm payment. Retry reuses the order/session and reconciles first. Late success and expiry require reconciliation. [Gateway service](../../server/services/orderGateway.ts) · [Verified receipts](../../server/services/paymentReceipts.ts)

The Web and Android Bill Cards now show included GST on the applicable supply line within the expanded breakdown. The focused mixed-tax regression checks ₹2.38 included and ₹6.00 added with the server's ₹176.00 payable. The display change leaves the quote, saved order, gateway amount and document data intact. [Bill Card tests](../../tests/customer-bill-card.test.cjs)

Refunds require a verified sandbox receipt, positive paise amount and stable UUID. The service reserves pending amounts, prevents refunding more than remaining tender, and matches provider refund status to the saved order, INR and amount. Status updates preserve the original bill. Eligible refund evidence can support a credit note. Hotel and Rider payouts remain separate liabilities tracked by the Finance workflows. A customer receipt or an approved statement does not establish a bank transfer. [Refund service](../../server/services/orderGateway.ts#L237) · [Invoice and refund workflow](../business-operations/GST_INVOICE_AND_REFUND_WORKFLOW.md) · [Settlement implementation](../business-operations/O5_SETTLEMENT_IMPLEMENTATION.md)

## Testing and merchant requirements

The default-off instant-order pilot accepts the canonical checkout's manual UPI
marker only. Configured (including unavailable) gateways retain their existing
payment path. The report queues an assigned-chef pre-alert without verifying
payment or releasing the order. Offline report and release regressions passed;
no hosted payment, alert delivery, or schema change was performed.

Customer Android manual orders: opening UPI is not a payment report. After explicit
confirmation, refresh ownership, amount and status, then POST an empty object to
`/api/orders/:id/payment-initiated` using the matching canonical order ID.
Only success acknowledges submission; it never proves settlement. Local synthetic
coverage lives in Customer tests/journey-payment.test.cjs. Signed QA device verification pending.

Four non-database tests from `tests/order-gateway.test.ts` passed: environment gating, REST amount/idempotency, raw webhook authentication, and provider failure handling. The opt-in database HTTP fixture was skipped. No provider requests, payments, refunds, migrations or database writes were performed. Runbook mock and browser evidence remains historical.

Cashfree supports sandbox tests before production activation using authorized test credentials. Use an isolated fixture target to test success, failure, abandonment, retry, webhook delivery and refund sync. Current sandbox credential availability was not established; prior runbook records them absent. For production, complete merchant KYC, business/bank verification, site/app review and domain allowlisting, then arrange production credentials and HTTPS return and webhook configuration. Merchant approval alone cannot enable the runtime. No credential values are included. [Cashfree hosted checkout](https://www.cashfree.com/docs/payments/online/web/redirect) · [Signature verification](https://www.cashfree.com/docs/payments/online/webhooks/signature-verification) · [Merchant activation](https://www.cashfree.com/contact-us/)

## Production preflight and release gate

The existing provider module validates a production-only deployment profile independently of runtime gateway selection. It requires `NODE_ENV=production`, `CASHFREE_ENV=production`, the production provider name, separate `CASHFREE_PRODUCTION_CLIENT_ID` and `CASHFREE_PRODUCTION_CLIENT_SECRET` variables, HTTPS return origin and a distinct proposed HTTPS webhook at `/api/payments/gateway/production/webhook`. It rejects sandbox/mock credentials or fixture settings, loopback/local endpoints, and an active database URL that does not match `ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL` with TLS hostname verification. The production transport origin is fixed to `https://api.cashfree.com/pg` in the profile. Production runtime mode still fails closed regardless of environment variables. No live webhook route is registered. No production session, refund or order flow can be enabled in this release.

Before explicit go-live approval, complete the Cashfree merchant and bank verification and domain review, provision separate production secrets and DB access, verify the database's TLS configuration operationally, review provider-schema support and durable production order tagging, and wire and verify the production webhook and Web/Android launch modes. Existing SQL permits only mock and sandbox attempts. Do not apply a schema change or remove the release lock during sandbox testing. The merchant owner must separately authorize any real transaction. Monitor receipt exception queues and reconcile merchant settlement independently of Hotel/Rider payouts.

Release sequence

1. Complete merchant registration and KYC, verify the settlement bank account, and obtain Cashfree approval for the checkout domain and return URL.
2. Provision a production-only database and secrets. Verify TLS against the deployed database and check that production and sandbox have distinct order namespaces, webhook routes and credentials.
3. Review the provider storage changes and complete Web and Android production session-mode support. Bind provider mode to the saved order and receipt. Reject callbacks that target an order from another environment.
4. Complete sandbox browser and SDK-linked device exercises, including retry after timeout, late payment review, and partial refund synchronization. Confirm the Admin evidence screen distinguishes attempts, verified receipts and refunds.
5. Obtain explicit launch authorization before enabling production, then monitor payment and refund exceptions separately from Hotel and Rider settlements.

Cashfree's latest Create Order reference documents API version 2026-01-01 and UUID idempotency. Web uses the documented JS v3 session workflow. Cashfree lists React Native SDK 2.5.1, matching the pinned package. The inspected Android implementation follows the documented CFSession, doWebPayment and callback lifecycle. These are contract checks. The pinned Android package compatibility with the installed APK and actual provider requires the native build and device test. [Create Order](https://www.cashfree.com/docs/api-reference/payments/latest/orders/create-order) · [Hosted Web](https://www.cashfree.com/docs/payments/online/web/redirect) · [React Native](https://www.cashfree.com/docs/payments/online/mobile/react-native)

## Admin evidence

`GET /api/admin/payment-evidence/:orderId` uses only existing database reads. It returns up to 50 saved receipts and up to 50 refunds, and the saved gateway attempt when installed. The Payments page distinguishes missing gateway tables, no saved records and an unavailable query. It does not return payment session tokens, credentials or raw provider payloads, perform provider lookups or change payment/refund state. Use the receipt outcome to distinguish actual confirmation from a recorded attempt or pending refund.

## Sandbox completion evidence

The sandbox client ID, secret, return origin and approved disposable DB URL were absent in the inspected repository .env and current process/user configuration. No ordinary PostgreSQL connection was opened by the gateway, and no test schema was applied. The provider exercise still requires an authorized Cashfree Test profile, its HTTPS return origin, approved webhook receiver and a pre-provisioned disposable database on a non-default loopback port. Run Web and native Android success, failure, user drop/cancel, timeout and recovery using the same saved bill. Then replay a signed sandbox notification, verify one receipt, send a late authorization to the review queue and reconcile a partial refund and duplicate refund request. No real tender or refund is required.

### Follow-up verification results — 2026-12-08 IST

- **Backend, Web and Admin fixtures — PASS.** The final non-database regression run had 32 passes, zero failures and one skipped opt-in database HTTP fixture. The combined bill used ₹220 food, ₹25 delivery, ₹4 platform fee, ₹11 added GST, ₹10 coupon and ₹20 wallet, with exactly ₹230 forwarded from the saved payable. A late verified receipt remained under review on duplicate delivery, with no order, wallet or referral confirmation. Mock and sandbox configuration reject production settings. Web/API TypeScript and the Vite build passed.
- **Isolated database connectivity — PASS.** A fresh SCRAM-protected PostgreSQL 17 instance was started on 127.0.0.1:55497. An authenticated query returned that port and the disposable postgres database. The instance was stopped. No business schema or migrations were applied.
- **Admin evidence — PASS in fixtures.** Six Admin RBAC/handler tests passed. Coverage includes the payments.view capability, read-only queries, recorded outcomes and withholding payment session tokens. An authenticated Kiro browser against a seeded receipt/refund ledger remains unverified.
- **Android payment source — PASS.** Customer TypeScript, twenty focused journey/checkout tests and one native SDK callback mock passed. The mock exercises verification, cancellation/error callback, cleanup and foreign/stale order rejection. The broader pair of Android suites had three unrelated customer session failures because the fixtures expect the missing recognizeCustomer and databaseCustomerSession exports.
- **Android native package — PASS for arm64 debug.** Offline Gradle succeeded with a shorter CMake staging directory and an object path limit of 240. The temporary build settings were restored. APK inspection identified package `com.rotihai`, ABI `arm64-v8a`, and the Cashfree bridge class in DEX. SHA-256 `3c5c0eef44950b0c95d234a9985ebaec50b4e6d286c3faf6a4a5e8814faaf8c7`. ADB reported no connected device. The APK was neither installed nor used to invoke Cashfree. [APK](../../.local/gst-mobile/android/app/build/outputs/apk/debug/app-debug.apk)

### QA business controls

The optional QA switch installation affects eligibility for new hybrid deliveries during quote and order preparation. Prior approval and readiness checks still apply. Payment provider selection, signature verification, saved amounts, GST calculation, receipts and refunds do not read a new payment switch. The original checkout finance flag continues to govern GST independently of Super Admin finance edits. The 268-test offline run covered billing, payment verification, hybrid policy, finance and test-site startup. No live charge, settlement, refund or webhook was attempted.

## Direct P2 boundary

Direct uses a server-only preview scope and omits the guest payment token and hash. It stops after review without creating an order, Cashfree session, payment link or reconciliation entry. Existing checkout callers omit the optional scope. A later payment phase requires separate approval.

## Direct P3 non-live integration

The authenticated checkout binds a UUID reference to one existing order. Reuse OrderGatewayCheckout, startGatewaySession, reconcileGatewayOrder, signed webhooks, payment_receipts and refund reservations. Only a server-verified receipt can settle payment. A Direct pending order cannot be manually promoted via the normal admin payment control. See [reconciliation](../rotihai-direct/P3_PAYMENT_RECONCILIATION.md). COD blocked by owner. The port 5432 restriction remains in effect and no sandbox or production request was sent. Direct-specific tests used controlled dependencies. End-to-end verification is outstanding.

### RH-152 · Incomplete fee tax coverage

A checkout quote conflict (HTTP 409, GST_CONFIGURATION_REQUIRED) may include an estimate. It cannot initiate a Cashfree order. Retry the quote after Finance corrects coverage.

### Pending GST and payment authorization

A 409 GST_CONFIGURATION_REQUIRED estimate can contain pendingCharges for display. It has no payable amount, quote ID or payment authority. Refresh through /api/checkout/quote. The order path must still revalidate the complete quote and the gateway must compare the saved amount. A fully wallet-funded order without confirmed evidence stays in Finance review. Checkout and delivery on different India dates also require review. Local regression covered billing and payment mocks. No gateway was called in this change.


### RH-159 · Finance defaults

Finance proposals cannot authorize payment. Unsupported checkout treatments fail before payment. A separate commission invoice still requires delivered order evidence, a confirmed INR receipt and the commercial source. Automatic lookup additionally checks one independently approved company classification and the registered Partner. This does not change gateway settings or the customer payable.
