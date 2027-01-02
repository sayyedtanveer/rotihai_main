# Smart order approval: local foundation, not deployable yet

## Native and disposable checks

- Partner native Orders now handles early availability through the existing accept/reject endpoints; an accepted but unreleased order stays visible without enabling Mark ready. TypeScript checked locally. Device E2E remains open.
- Customer Web ordinary checkout opens payment with an already-created order; the report uses that ID. The legacy pending-checkout path reports using the pending ID before conversion, so it is not a valid enrolment path.
- Customer QA source d3c826b reports ordinary manual payments on I Paid using the refreshed canonical order ID. Signed APK device verification remains pending.
- Nine offline regressions cover Home Chef and Restaurant report intake, repeated reports, assigned-chef alert targeting, gateway exclusion, flag-off behavior, and release decision ordering. Alert delivery is mocked; no real provider or hosted DB was contacted.
- Disposable PostgreSQL 17 regression applies the draft to a minimal fixture and checks trigger enforcement, conflicting row lock, unique release event, competing claims and retry after rollback. This is not a hosted migration, app transaction E2E or notification-delivery test.

Local follow-up: signed-in billed instant checkout can persist an opt-in
business policy in the canonical insert transaction. The owned payment-report
endpoint and release transaction enqueue unique events. The worker retries
exceptions but delivery is at-least-once, not device-confirmed. Existing
socket/push helpers can handle some errors internally. Do not enable the flag
until each client is proven to report against the canonical order ID, the
runtime role and trigger have been verified, and the outbox is tested on
PostgreSQL. Admin Payments has policy controls; Partner Web has early
availability controls. Native Partner and old-client parity remain unverified.

The routes are wired behind the default-off release flag. No hosted schema changes or orders were enrolled. The manual UPI checkout marker is google-pay; configured or unavailable gateways, Direct, preorders, subscriptions and hybrid orders are excluded. The report event sends only the assigned-chef pre-alert, not a release or dispatch update.

## Next local implementation gates

1. Use existing Super Admin settings for opt-in by chef type, default off. Snapshot the requirement in the canonical order creation transaction, for ordinary instant orders only. A missing decision row is the legacy path.
2. Under the order row lock, persist reported payment and Partner availability separately. Actual verification must reuse the existing wallet/financial write path, not a client event. Integrate distinct explicit Admin approval. Use the predicate only with persisted data. Reject unsafe direct Admin status overrides, and block cancellation/rejection/expiry races with the same order lock.
3. In the release transaction, update canonical order status once and record a durable delivery event. Make event consumers retryable and deduplicated. Preserve existing settlement and invoice triggers. If money may have been received and release becomes impossible, retain manual reconciliation; do not mark refunded.
4. Add Partner and Admin UI after older clients have a safe compatibility path. Then implement durable two-/five-minute reminder and expiry defaults. Do not turn on enrolment with only the predicate or migration in place.

## Hosted approval checklist (not run)

- Compare GitHub QA source, Render deployed SHA and service mode. Verify the intended Supabase project, runtime role, constraints, existing order ID type and privileges, pending-checkout state and all applied Direct migrations read-only.
- Review the SQL and rollback on a disposable copy using the runtime role; grant only the access required by the reviewed integration. Enable only after approved migration and independent review. If populated, turn enrolment off and preserve durable decisions rather than dropping the table.
- Test synthetic manual-payment instant orders: both decision orders, simultaneous approvals, approval on/off, cancellation/rejection/expiry and repeated submissions. Verify no prep, assignment or new financial postings before release; exactly one release and recoverable alerts after commit.
- Verify Web, Customer App, Admin, Partner and Rider on supported clients, including old versions, offline/reopen, missed push, and policy changes after enrolment. Confirm Direct, subscriptions, preorders, invoice and settlements remain unchanged. Capture actual UI and runtime evidence before approval.
