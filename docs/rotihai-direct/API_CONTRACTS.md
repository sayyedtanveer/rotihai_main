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
