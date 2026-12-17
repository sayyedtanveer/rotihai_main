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
