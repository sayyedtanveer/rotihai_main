# Real local RotiHai acceptance report

6 December 2026 IST · `QA_USB_E2E_20261206` · Backend worktree `dev`

The operator manually applied migrations 16 and 17. Read-only verification found all expected objects. The normal API and Kiro frontend now use their canonical loopback ports with the existing `rotihai.public` database. The connected Android handset reached this same backend over USB. Full acceptance is **BLOCKED** by onboarding agreements, grants, and authorized device workflows.

| Workflow | Result | Evidence |
| --- | --- | --- |
| Migration 16 postflight | PASS | Four Partner catalog columns, expected checks, valid partial index, and enabled pickup and order guards with the expected functions. All 79 existing products remained published. |
| Migration 17 postflight | PASS | Both notification tables, their valid primary-key indexes and the validated composite foreign key to onboarding events. |
| Core O1/O2 schema and Rider controls | PASS | Cases, events, submissions, evidence, reviews, invitations, agreements, grants, acceptances, and Rider activation and dispatch triggers are present. |
| Full backup | PASS | Owner-only custom archive with 795 entries. SHA-256 verified and archive decoded without restoring it. |
| Normal Admin, API and local database | PASS | Chrome reached the real protected route. The API and Vite bind IPv4 loopback on 5002 and 5174. Normal API and proxied health check returned `local-qa-acceptance` and connected to `rotihai.public`. No fixture listener occupied either port. |
| Partner and Rider start endpoints | PASS | Both changed from HTTP 404 to HTTP 200 using the normal local route and valid schema. |
| USB device, installed builds, reverse and transport | PASS | Three debug APKs identified on the physical Samsung phone. The handset returned HTTP 200 and connected DB health through both reverses. |
| Native application login, readiness and session persistence | BLOCKED | Tester sign-ins were requested. Device transport and installed packages were verified independently. |
| Publish Partner and Rider agreements | BLOCKED | No rows for either kind, including future versions. No named onboarding grants. An authorized Admin must publish approved terms using the existing workflow. |
| Partner/Home Chef/Hotel and Rider application, approvals and notifications | BLOCKED | Effective approved terms, independent reviewer grants, and authorized test identities, evidence and OTP are prerequisites. |
| Global-priced Customer order, payment, claim and settlement | BLOCKED | Approved applicant workflows and genuine test tender are required. Local V2 remains off and the existing sandbox gateway excludes port 5432. |
| Real push and test email | BLOCKED | External services are disabled under the QA profile. Verified test-only delivery is required. |
| QA row persistence after normal backend restart | NOT TESTED | The backend restarted on the same database during setup. No QA case or order was created for a persistence replay. |

The operator enters credentials, OTP and evidence through the apps. No QA cases, accounts, products, orders or payouts were written by this run. No migration was executed by the agent.

[Backend and database](LOCAL_BACKEND_DATABASE_MAPPING.md) · [QA records](LOCAL_QA_TEST_RECORDS.md) · [Native results](USB_DEVICE_TEST_RESULTS.md) · [Agreements and approvals](ADMIN_PARTNER_RIDER_APPROVAL_RESULTS.md) · [Backup and recovery](LOCAL_QA_DATA_RECOVERY_GUIDE.md)
