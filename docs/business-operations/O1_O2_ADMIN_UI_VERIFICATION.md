# O1/O2 Admin UI verification

**Status: implemented.** The production build now exposes the Admin navigation and section shell. Write operations remain development/test-only and use server permission checks.

Business Operations reuses the onboarding console at /admin/onboarding-drafts. Partner Applications and Rider Applications scope the existing queue queries. Compliance Review finds submitted, under-review and correction cases. Agreements & Approvals reads actual versions and acceptance totals. Partner and Rider Readiness use the same stored case and passport.

Queue search checks master name, mobile, application UUID and record ID. It supports status tabs, sorting and a bounded latest-50 result. The selected case displays readiness, agreement acceptance, correction actions, independently permissioned evidence access, and approval timeline. Cleared images can be previewed. PDF evidence downloads through the existing protected API. Missing schema and disabled actions are visible.

Create an application against an inactive record from existing Chefs or Delivery management. The same case can issue an invitation link in an approved pilot, review steps, request correction, record approved verification and separately approve/activate or suspend. The application opens on the existing invitation page. Existing supplier and Rider masters are reused. Authorized send-out of a copied invitation remains an operational step.

The browser fixture exercises the built responsive UI and real route contracts with intercepted API responses. The scratch PostgreSQL runner separately exercises persisted invitation, quarantine, bank mismatch, review, approval and activation. See [test results](BUSINESS_OPERATIONS_FINAL_TEST_RESULTS.md).
