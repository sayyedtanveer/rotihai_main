# Business Operations visible Admin UI

Build the existing Admin web app with its configured API origin. Sign in to the existing Admin Portal with a verified Super Admin or Manager account. The sidebar reads the current account from GET /api/admin/auth/session. Viewers receive an access message on direct links and a 403 from protected APIs.

| Section | Existing route and views |
| --- | --- |
| Business Operations | /admin/onboarding-drafts with views partners, riders, compliance, agreements, partner-readiness and rider-readiness. |
| Finance | /admin/business-finance with views tax, customer, commission, notes, invoice-errors, gst-errors, partner, rider, runs, reconciliation and history. |
| Applicant | /business-application with its invitation in the URL fragment, available in a build with VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true. The backend independently restricts pilot writes. |

Open the Business group in the Admin sidebar, then choose Business Operations or Finance. The Admin can filter real cases, open a passport, review protected steps, see agreement acceptance, and record scoped decisions in the pilot. Finance actions cover tax approval, issuing authorized PDFs, linked refunds, statement decisions and payout-run approval. Rich Finance preparation still uses reviewed structured payloads.

The actual browser runner builds against a relative API origin and launches the normal Express route registration on loopback with newly created PostgreSQL databases. No application API responses are fabricated by the live test. The harness omits startup jobs and external notifications, and it uses synthetic identity, provider and settlement records. See [E2E results](BUSINESS_OPERATIONS_E2E_RESULTS.md).
