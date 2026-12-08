# O1 and O2 application notifications

## Submission and visibility

The applicant sends `POST /api/business-operations/application/submit`. Authorized Admin-assisted submissions use `POST /api/admin/business-operations/onboarding/:id/actions` with the submit action. Both write the case status and an immutable event in the same transaction. The existing onboarding queue includes submitted applications. Its previous default also included unsubmitted drafts and showed only the 50 most recently updated rows. The Admin bell previously linked to payments or subscriptions and did not read the onboarding journal. OTP and draft saves produce neither a submission nor an awaiting-review alert.

The bell reads committed transitions from the two existing onboarding journals at `GET /api/admin/business-operations/notifications`. Per-Admin read acknowledgments use `POST /api/admin/business-operations/notifications/read`. Access requires an active Manager or Super Admin with an explicit Operations review or approve grant. The 10-second refresh requires no new socket. The staged SQL adds delivery and read records. It does not add another case or event table.

- Partner Applications at `/admin/onboarding-drafts?view=partners`. Direct review at `?view=partner-readiness&case=<case-id>`.
- Rider Applications at `/admin/onboarding-drafts?view=riders`. Direct review at `?view=rider-readiness&case=<case-id>`.
- Review queue at `?view=compliance`, corrections at `?view=compliance&show=correction`, and approved cases awaiting activation at `?view=compliance&show=activation`.

The authenticated applicant API returns an application updates timeline without actor identifiers, reviewer references, documents, or bank details. The existing responsive applicant wizard displays it for both web and mobile launch paths.

## SQL and email

Review and manually apply `database/manual-migrations/business-operations/17_ONBOARDING_NOTIFICATIONS.sql` where authorized. Without that SQL, the existing bell destinations and application writes continue to work while persistent bell receipts and email delivery records are unavailable.

The optional email worker is disabled by default and runs only in development or test. Set `ROTIHAI_ONBOARDING_EMAIL_ENABLED=true`, `RESEND_API_KEY`, `ROTIHAI_ONBOARDING_EMAIL_FROM` (verified sender mailbox), `ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS` (explicit authorized Operations mailboxes), `ROTIHAI_ONBOARDING_ADMIN_ORIGIN` (HTTPS Admin origin), and `ROTIHAI_ONBOARDING_EMAIL_START_AT` (ISO timestamp from which to send). It schedules mail from committed submissions and resubmissions, uses one delivery record and stable provider key per revision and recipient, retries failures with backoff, and records provider acceptance only. Provider acceptance does not establish inbox delivery. No live email is required by the isolated provider test.

## Verification

The combined Chrome and disposable PostgreSQL run passed for Home Chef, Hotel, bicycle and motorbike. It verified persistent per-Admin read state, duplicate submission deduplication, both bell links, access denial for an Admin without the notification grant and for a viewer opening a case, applicant correction history, separate activation and Rider suspension. Existing Hotel agreement, pricing and delivery-policy checks passed. The email test intercepted the actual Resend HTTP request, injected a 503, and verified the retry reused the same idempotency key and recorded a synthetic provider receipt. TypeScript, the Vite build, and 14 Business Operations regressions passed.

Screenshots from the same run are in `.local/onboarding-notification-evidence`.
