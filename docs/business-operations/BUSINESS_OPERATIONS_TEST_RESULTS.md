# Business operations test results

Checked on 4 December 2026. Database-free tests only. Existing tests are evidence for the named fixture behaviors. They do not certify new onboarding or fiscal functionality.

| Phase | Status | Evidence |
| --- | --- | --- |
| O0 | PASS | Inspected Backend/Admin/Web and three mobile source trees, migration SQL and fixture scope. |
| O1 | BLOCKED | Assisted draft requirements and routes tested with mocked SQL. Actual database case lifecycle, verified private evidence, agreements and production activation remain pending. |
| O2 | BLOCKED | Motor/non-motor requirement and pre-activation draft tests passed. Real clearance and new dispatch gating remain pending. |
| O3 | BLOCKED | Database-free GST math and effective-rule resolution tested using fixture rules. Finance approval and production classifications were unavailable. |
| O4 | NOT TESTED | Reviewed current receipt path and specified fiscal documents/credit notes. No fiscal issuance or PDF was exercised. |
| O5 | BLOCKED | Existing Hybrid and subscription finance fixtures passed. New maker/checker, statements and bank reconciliation require verified sources and authorization. |
| O6 | BLOCKED | Admin draft preview is part of the development paths. A full browser/mobile workflow requires a specifically authorized disposable environment and relevant implementations. |

## Fixture results

| Suite | Result |
| --- | --- |
| Backend Hybrid policy/execution and Phase 6/7 settlement | 34 passed |
| Admin credential/Rider authorization, Wallet and Customer Web billing | 27 passed |
| Partner Mobile default regression | 48 passed |
| Rider Mobile default regression | 28 passed |
| Customer Mobile selected checkout, payments, orders and address regression | 133 passed |
| New onboarding and GST test fixtures | 9 passed |
| Backend/Admin/Customer Web TypeScript | PASS with --noEmit --incremental false |
| Vite production build | PASS to a temporary output directory. Vite reported Browserslist, PostCSS and bundling warnings. |

## Requested acceptance cases

| # | Case | Result and scope |
| --- | --- | --- |
| 1 | Existing Partner onboarding compatibility | NOT TESTED end to end. Old login and operations fixtures pass. |
| 2 | Home Chef onboarding | BLOCKED. Partner checklist is common; Home Chef dispatch policy fixture passes. |
| 3 | Hotel onboarding | BLOCKED. Existing Hotel delivery/settlement policy fixtures pass. |
| 4 | Missing FSSAI evidence | PASS for listing the requirement and rejecting client-supplied verification flags. Activation verification is blocked. |
| 5 | GST-registered/unregistered Partner | BLOCKED on legal profile and tax configuration. |
| 6 | Beneficiary mismatch | BLOCKED on verified banking workflow. |
| 7 | Duplicate applications | PASS mocked route conflict; PostgreSQL concurrency NOT TESTED. |
| 8 | Rider vehicle documents | PASS mode-aware checklist fixtures. |
| 9 | Rider activation authorization | PASS existing Rider-role, current-active and expiry gates. New compliance activation BLOCKED. |
| 10 | Invalid/expired/revoked credentials | PASS existing Admin, Rider and Partner fixture scope. Credential evidence standing BLOCKED. |
| 11 | Customer food GST | PASS calculation fixture, BLOCKED for approved RotiHai food classification. |
| 12 | Delivery tax classification | BLOCKED on Finance/CA supply and section 22(1) decision. |
| 13 | Inclusive/exclusive GST | PASS isolated calculation and jurisdiction split. |
| 14 | Discount allocation | PASS exact allocation, ties, ineligible lines and invalid amount fixtures. |
| 15 | Hotel self-delivery settlement | PASS existing Phase 6/7 fixture scope. |
| 16 | Platform Rider settlement | PASS existing Hybrid and Rider fixture scope. |
| 17 | Subscription Rider settlement | PASS existing Phase 7 fixture scope. |
| 18 | Duplicate Delivered | PASS existing fixture scope; PostgreSQL concurrency NOT TESTED. |
| 19 | Refund and credit note | PASS for existing refund basis/caps fixtures. Fiscal credit note NOT TESTED. |
| 20 | Partner commission invoice | NOT TESTED. |
| 21 | Duplicate invoice prevention | NOT TESTED. |
| 22 | Tax rounding | PASS isolated calculation and odd paise split fixtures. |
| 23 | Payout approval authorization | BLOCKED. Existing Admin auth passed; legacy payout controls have a gap. |
| 24 | Bank reconciliation | BLOCKED on approved banking evidence. |
| 25 | Legacy order compatibility | PASS for saved Web/Mobile bills and legacy payout source isolation. |
| 26 | Customer Web/Mobile regression | PASS selected billing, payment and order fixture suites. |
| 27 | Partner Web/Mobile regression | PASS Partner Mobile tests. Partner Web browser NOT TESTED. |
| 28 | Rider Web/Mobile regression | PASS Rider Mobile and relevant server authorization suites. Rider Web browser NOT TESTED. |
| 29 | Admin regression | PASS auth and selected existing Finance fixtures. Browser NOT TESTED. |
| 30 | Hybrid Delivery regression | PASS selected policy/execution and settlement suites. |

Run the new fixture with **node --test tests/business-operations.test.cjs**. The next database test requires a specifically approved disposable PostgreSQL instance seeded with synthetic inactive vendor, rider and reviewer records. Validate paired concurrent creates and transitions, immutable audit count, retry and rollback on event failure. Use mocked providers for acceptance before enabling genuine evidence submission.
