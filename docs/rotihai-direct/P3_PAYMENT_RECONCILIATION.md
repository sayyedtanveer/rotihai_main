# Reconciliation and recovery

|Observation|Authoritative check|Action|
|---|---|---|
|Confirmation response lost|wa_checkouts.order_id and orders.billing_idempotency_key|Retry same authenticated checkout. Return the existing UUID reference.|
|Pending or abandoned|order_gateway_attempts, provider state, orderPaymentReply|Use reconcileGatewayOrder. Reuse the existing session where allowed. Never create another order to retry.|
|Webhook signature invalid|Raw body and configured provider timestamp signature|Reject before processing. Do not log the body or credentials.|
|Mismatched merchant, transaction, currency or amount|Merchant attempt, saved total and snapshot payable in paise|Hold for review or reject. No kitchen release.|
|Recorded receipt without outcome|payment_receipts outcome received|Use existing resumeRecordedPayments under the approved recovery procedure. Inspect receipt outcome before releasing.|
|Paid after expiry or cancellation, second payment|Receipt reason and order deadline|Keep review_required. Reconcile provider funds with the accountable operator. No automatic reactivation.|
|Rejected or cancelled after payment|Canonical order, confirmed receipt, refund obligations|Require existing policy and authorized refund approval. No new fee, liability or automatic refund.|
|Refund retry|Stable refund UUID, order, currency, amount and cumulative nonfailed reservations|Reuse the same refund ID. Check provider and order_gateway_refunds before retry.|
|Chat delivery fails|wa_messages and wa_outbox status, correlation and service window|Existing P1 recovery only. Never repeat order, charge or refund to deliver an update.|

Track by opaque reference with a verified account. Use restricted internal joins for reconciliation. Do not export addresses, phone numbers, payer data or provider session secrets. Customer notifications are a projection of current state and can coalesce short-lived intermediate events. Tracking and the canonical ledger are authoritative.

## Proposed profile boundary

Do not use global payment recovery on the shared development database. The proposed profile requires a verified run-scoped allowlist for event receipt, retry, refund and recovery. Existing server/index.ts restricts normal workers in local acceptance. Include scoped recovery for an interrupted receipt and prove unrelated receipts remain unchanged. See [profile review](P3_PAYMENT_PROFILE_REVIEW.md). No new recovery action performed.

## Local closure

The authorized run exercised receipt replay, server restart, failed attempt then retry, cancellation, signed late success after cancellation, and an idempotent signed refund callback including stale and duplicate events. Review [runtime evidence](P3_RUNTIME_TEST_EVIDENCE.md). No global receipt sweep. A mid-write crash with a persisted received-only record was not injected.
