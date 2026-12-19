# Proposed API contracts

Use Express conventions and existing partner/admin middleware. Paths below are proposed except the explicitly existing commerce endpoints. JSON over TLS. Opaque IDs and cursors. Require an Idempotency-Key for staff mutations, compare payload digest on reuse and enforce expectedVersion on mutable resources. Return the original response on identical retry, 409 on key reuse with different content. Derive hotel from verified membership, never a client selector.

|Method and path|Caller and input|Outcome|
|---|---|---|
|GET /api/webhooks/whatsapp|Provider hub.mode, hub.verify_token, hub.challenge. Secret comparison and subscribe mode only. Redact query logs.|200 plain challenge or 403.|
|POST /api/webhooks/whatsapp|Provider X-Hub-Signature-256 over raw bytes, WABA entry.id, metadata.phone_number_id, messages or statuses|200 after durable dedup or audited safe discard of unknown/disabled mapping. 401 invalid signature, 400 malformed, 503 persistence unavailable.|
|POST /api/partner/whatsapp/connect|Owner with onboarding permission, approved account reference and return target from allowlist|201 pending connection and expiring single-use state. Manual test mapping in P1. Automated flow P6.|
|GET /api/partner/whatsapp/callback|Bound owner session, code and state. Validate expiry, replay, granted assets and number ownership.|200 pending review. Exchange only on server. No credentials in response.|
|GET /api/partner/whatsapp/conversations|Inbox read, status, unread, assignee, cursor, bounded limit|200 items with opaque id, masked sender, state, version, last time and nextCursor.|
|GET /api/partner/whatsapp/conversations/:id/messages|Scoped reader and cursor|200 redacted history, delivery state and nextCursor.|
|POST /api/partner/whatsapp/conversations/:id/handoff|Assigned staff or authorized supervisor, action claim/release/resume, expectedVersion, reason|200 new state and version. 409 competing claim. Release alone leaves bot paused.|
|POST /api/partner/whatsapp/conversations/:id/reply|Current claimant, text or approved template ref, expectedVersion|202 intent ID. Enforce limits and policy again at send.|
|PATCH /api/partner/whatsapp/settings|Owner, supported locales, hours, help routing, expectedVersion|200 sanitized settings. Cannot grant approval or environment rights.|
|POST /api/partner/whatsapp/disconnect|Owner, reason and expectedVersion|200 disabled, outstanding count and revocation status. Preserve obligations.|
|GET /api/admin/whatsapp/connections, /api/admin/whatsapp/usage, /api/admin/whatsapp/failures|Separate read capabilities, permitted hotel, period, status and cursor|200 bounded health, aggregate usage or redacted queue entries.|
|POST /api/admin/whatsapp/connections/:id/status|Approver, activate/pause/revoke, evidence, reason, expectedVersion|200 audited decision or 409 failed readiness. Global stop via central controls.|
|POST /api/admin/whatsapp/failures/:id/retry|Incident operator, reason and expectedVersion|202 original intent requeued only if safe. Reject uncertain outcomes pending reconciliation.|

Example command and response for a claim

```json
{"action":"claim","expectedVersion":7,"reason":"Customer requested help"}
```
```json
{"state":"HUMAN_HANDOFF","version":8}
```

Internal commands take trusted connection, subject, event ID, revision and selected canonical IDs. Quote returns quoteId, component amounts, currency, expiry and digest. Confirm takes that ID, digest, payment method and one-use confirmation. Return canonical order ID, independent payment and order states and next action. Scope tracking and cancellation by stored subject and link. No public endpoint accepts an arbitrary sender as authentication.

Reuse existing POST /api/checkout/quote and /api/orders domain logic, /api/payments/gateway/orders/:orderId/session, /reconcile and /refunds under the same order prefix and /api/payments/gateway/webhook. Preserve existing proof and admin gates. Add optional channel to authorized order DTOs only. No provider token in client payloads.

Use a safe message, stable code and opaque request ID. 400 invalid input, 401 missing authentication, 403 denied capability, 404 invisible resource, 409 stale quote/version, 429 throttled with retry guidance, 503 unavailable. Never echo request data or downstream error bodies.

## P1 implemented surface

The proposal above covers multiple phases. Only these five routes are wired under approved synthetic profiles. See P1_IMPLEMENTATION_REPORT for eligibility. No onboarding callback, checkout, staff inbox or outbound customer command is exposed.

|Route|Current contract|
|---|---|
|GET /api/webhooks/whatsapp|hub.mode=subscribe, hub.verify_token and numeric hub.challenge. 200 text, 403 invalid, 503 gated.|
|POST /api/webhooks/whatsapp|application/json, no compression, 128 KiB maximum. X-Hub-Signature-256 equals sha256= followed by HMAC SHA-256 hex of exact bytes. Entry ID and metadata phone ID match the synthetic connection. messages use test- sender IDs, statuses use test- recipient IDs. Unix seconds as strings. Maximum 100 accepted items. 200 durable or ignored, 400 invalid, 401 bad signature, 413 too large, 503 unavailable.|
|GET /api/admin/whatsapp/connections|Super Admin combined dashboard with settings, readiness, heartbeat, queues, accounts, last 100 failures and last 50 admin actions.|
|PATCH /api/admin/whatsapp/settings|Super Admin only. UUID Idempotency-Key. Strict JSON commands below. 200 success or same actor and payload replay, 400 validation, 409 conflict, 503 unavailable.|
|GET /api/partner/whatsapp/status|Current partner and chef membership from trusted session and user row. No query selectors. 200 status only, 403 selector rejected, 404 no visible mapping.|

Webhook routes share a per-process limit of 300 requests per IP per minute. Controls share 120. Review proxy settings and upstream distributed throttling before external exposure. Sensitive routes require existing Bearer authorization and use no-store responses. Production and profiles missing required secrets have no mounted Direct endpoints.

Example PATCH bodies, one command per request

```json
{"action":"settings","enabled":true,"revision":0,"welcome":"Welcome to the mock hotel"}
{"action":"register","chefId":"synthetic-chef","account":"test-business","phone":"test-number"}
{"action":"status","id":"<connection UUID>","revision":0,"status":"active"}
{"action":"retry","id":"<outbox UUID>","connectionId":"<connection UUID>"}
```

Use current server revisions. Status accepts active, paused or revoked. Revocation is terminal. Retry only covers definitely transient exhausted outbound attempts. No replay of uncertain sends.

## P2 mock contracts

P1 signed webhook and tenant resolution remain authoritative. Accept test senders only. Input supports text.body, interactive.button_reply.id or list_reply.id, location latitude and longitude, and image.id as a reference. Non-text input retains the P1 unsupported envelope kind with typed encrypted content. Outbound text or interactive responses use opaque HMAC identifiers, up to three buttons or ten rows. No media download.

* GET /api/admin/whatsapp/journeys returns {sessions,links} for Super Admin. GET /api/partner/whatsapp/journeys returns sessions for the authenticated hotel and empty links. No partner query parameters. Latest 100 by inbound time, no-store. Units, product and variant identifiers, quantities, state, deadlines, last problem and claim status are projections. Only the assigned partner can see the latest support text during the window.
* PATCH /api/admin/whatsapp/journeys takes {id,version,config}. Use link id and journey_revision. Config requires name (1–60), welcome (up to 200), languages (distinct en, hi, hinglish), ordering and support booleans and integer minutes (5–1440).
* POST /api/partner/whatsapp/journeys/:id/handoff takes {version,action,text?}. Use the session version. Actions are claim, reply (requires 1–900 characters), release and resume.
* Mutations use a fresh UUID Idempotency-Key for audit uniqueness. Success 200. Invalid input 400, scope denial 403 or missing row 404, stale or blocked transition 409, unavailable storage 503. Refresh before retry. P2 routes require the installed schema at startup.
* Checkout uses issueQuote internally. No new public quote, address, customer or order endpoint.

## P3 authenticated Direct checkout

POST /api/direct/checkout uses existing verified customer bearer auth, a matching current account phone, strict JSON, no-store and rate limiting. Off by default. Mock-only Direct test hotel IDs must begin RH-DIRECT-TEST-. The route requires the P3 schema and payment tables. DIRECT_LOCAL_CHECKOUT opts in to local review. DIRECT_QA_SANDBOX_CHECKOUT is a separate, unactivated future flag requiring verified hosted scope and the approved sandbox. No deployment or hosted testing authorized.

|Action|Input besides action|Response|
|---|---|---|
|review|token from /direct/checkout URL fragment|hotel, address, quote lines, savings, bill in paise, changed, expiry, eligible methods, opaque review proof|
|confirm|token, review, integer amount in paise, method online, addressConfirmed and updates both true|UUID reference. Repeat by the same owner returns the original reference.|
|track|reference|Owner-only order ID, status, payment, amount, mode and expiry. No address or rider contact.|
|pay|reference|Reconcile first, then open or reuse an eligible test session. The web component uses existing authenticated gateway endpoints.|

400 invalid body, 401 login required, 404 unavailable or foreign reference, 409 re-review or method disabled, 503 uncertain result. Check the existing reference before retry. Never send a customer-selected order ID as identity proof. Webhook remains POST /api/payments/gateway/webhook with the existing signature and receipt checks. No public Direct refund endpoint.

## P3 local-only verification

POST /api/admin/whatsapp/simulator requires Super Admin, loopback origin, JSON, active attested profile and an A/B selection. Start verifies synthetic OTP. Subsequent actions require the returned session identifier. Supported operations include text, choice, pin, review, consent-bound confirm, pay, failed, success and track. The server retains OTP credentials, checkout capabilities and provider secrets. One active test session per hotel.

POST /api/direct/local-payments/refund uses Super Admin, order ID, stable UUID refund ID and positive amountPaise. Only a run-bound paid order can reserve funds. POST /api/direct/local-payments/webhook verifies the raw signature and timestamp before processing mock payment or refund status. PATCH /api/admin/orders/:orderId/payment confirms a paid, pending, receipt-matched order with no held refund. Mismatched evidence returns a conflict. Production never enables this mock profile.

## P4 Partner journey extension

GET /api/partner/whatsapp/journeys may return released_order_id per session when checkout schema is installed. Nullable latest confirmed WhatsApp order ID for this conversation and hotel, ordered by cart revision. No additional query parameters. Search is local to the latest 100 sessions.

## P4 support status

Partner journey rows expose support_available and unread for the latest support text. POST /api/partner/whatsapp/journeys/:id/handoff accepts action "read" with current version and a UUID Idempotency-Key. Omit text. Success returns 200 and advances version without sending. Stale, unavailable or already-read requests conflict with 409. No WhatsApp read receipt is sent.

## P4 operations

* GET /api/admin/whatsapp/orders uses the existing Super Admin middleware. Returns at most 500 newest environment-scoped WhatsApp orders with id, chefId, chefName, total, createdAt, paymentStatus, status, method, route and refund. A local verification run restricts the result to its connections and run identifier. The date filter uses India time.
* GET /api/partner/whatsapp/journeys adds history and support_events metadata for up to 12 recent entries in each collection. Only eligible handovers can be actioned. POST /api/partner/whatsapp/journeys/:id/handoff accepts close with version and a fresh UUID Idempotency-Key. Closing expires the session and clears the cart without changing a placed order.
* POST /api/direct/checkout track adds progress in the selected locale. Owner and 24-hour consent limits apply to tracking and payment reference requests. STOP and START are scoped by sender and connection.

## Partner push device preference

POST /api/partner/mobile/push/devices accepts optional numeric alarmChannelVersion (1 or 2). Android only, version 2 requires explicit user selection. Response adds effective alarmChannelVersion. Other platforms, missing values and older schemas use version 1. Existing authenticated device ownership and revocation rules apply. No token appears in the response.

## P5 · Meta QA adapter

Existing GET and POST /api/webhooks/whatsapp switch exclusively to Meta in approved QA. Signed raw body required. Unknown routes reject the batch. POST /api/admin/whatsapp/provider-health accepts connection UUID in the connection field and returns state disabled, reachable or unavailable for Super Admin only. Existing settings command accepts action pilot plus an approved id UUID and idempotency key for pending registration. No browser credentials.

[Verification and open gates](P5_VERIFICATION.md)

## P6 local integration

GET /api/{partner|admin}/whatsapp/commerce?period=YYYY-MM&after=<uuid> returns at most 20 scoped hotels and a next cursor. POST to the same resource followed by /:id requires Idempotency-Key UUID. Begin and finish are Partner actions. Profile changes require journey version. Lifecycle permits pause and revoke, admin controls activation. Only Super Admin can simulate plans and adjustments. POST /api/partner/whatsapp/commerce/enroll accepts authorized=true and binds the authenticated chef. No operator token entry. Requests use existing guards. No commercial funds move.

[Evidence and remaining gates](P6_READINESS.md)

POST /api/admin/business-finance/direct-preview requires an authorized invoice_prepare operator, enabled commerce, UUID Idempotency-Key and JSON connection UUID, period YYYY-MM, supplyDay YYYY-MM-DD within period, place (two digits), jurisdiction (cgst_sgst, cgst_utgst or igst) and rule (approved inclusive platform_service). Returns a frozen calculation. Conflicting replay returns 409. No invoice number or charge.

## P6 Customer App and commerce follow-up

POST /api/user/otp/options accepts an empty JSON object. It returns preferred (whatsapp, default or paused) and smsFallback. Do not send a phone or cache this response. Only an older server's 404 permits compatibility fallback on an options error. A changed method requires a fresh customer action.

POST /api/user/otp/send supports the existing phone-only request for older clients. The new client specifies channel. An explicit default is rejected with 409 during the WhatsApp rollout. A WhatsApp request may set offerSms. With an enabled fallback and unconfirmed provider delivery the server returns 502, WHATSAPP_UNCONFIRMED, fallbackId and retryAfterSeconds. This ticket cannot be used to authenticate. An explicit SMS request supplies the same phone and challengeId from the WhatsApp step or the fallbackId as challengeId. The API enforces the enabled option, TTL, replacement rules and 60-second cooldown. A successful send returns the unchanged challengeId, codeLength and retryAfterSeconds. Verify sends the new challenge ID, phone, code and optional name. Never automatically send both.

GET /api/{admin|partner}/whatsapp/commerce uses period and an optional UUID after cursor. Each scoped hotel includes queue totals, preview allowance and entitlements, missing messaging costs, a check of recorded order events and up to 20 recent simulation adjustments. Invalid non-empty cursors return 400. The profile command accepts printColor green, indigo or maroon. Only the existing Admin endpoint can set plan terms or adjustments.

## Direct India QA billing

Super Admin POST /api/admin/whatsapp/commerce/default accepts enabled and current revision under existing replay controls. POST /api/admin/whatsapp/commerce/:id with action meta accepts closed period YYYY-MM, integer paise and unique statement reference for unresolved cost. Partner GET /api/partner/whatsapp/commerce?period=YYYY-MM returns scoped statements and up to ten preview summaries per connection.

## Guided hotel setup in QA

Admin opens RotiHai Direct → Onboard hotel. Choose a verified hotel or start an application. Confirm eligibility, enable a mock connection and save menu settings. Review delivery and billing manually, run the Hotel A practice order and review readiness. Draft position is tab-local. The sample never certifies another hotel. Partner opens More → WhatsApp Business. POST /api/partner/whatsapp/commerce/enroll creates a pending mock connection only for an authenticated eligible hotel in QA mock mode. Admin approval is still required. Pilot verification and QR download use the Partner web dashboard. Only Admin can resume orders. No migration or production release.
