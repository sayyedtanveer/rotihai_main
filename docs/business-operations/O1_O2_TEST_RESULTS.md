# O0.5/O1/O2 test results

**Status: PASS for the isolated suites and scratch PostgreSQL scenarios. Production acceptance remains BLOCKED.** Database concurrency is reported separately from in-memory or HTTP fixtures.

| Requested case | Evidence boundary |
| --- | --- |
| Public chef privacy | Public projection, every observed REST chef serializer, pincode cache and assigned/foreign compatibility fixtures. |
| Checkout and deliveries | Backend authoritative coverage, saved quote, Customer Web and selected Customer Mobile regression suites. |
| Authorized pickup and login | Assignment-scoped service tests, legacy route compatibility, Rider authorization tests and Mobile sessions. |
| Unapproved/Suspended subjects and concurrent actions | Real scratch PostgreSQL constraints/locking when listed below. No mocks count as PostgreSQL evidence. |
| Home Chef/Hotel and existing subscriptions | Existing Hybrid policy, settlement, order lifecycle and subscription Rider regression suites. |
| Invalid documents and missing approval | File signature/size and encryption isolation fixtures. Real scan provider and official verification remain BLOCKED. |
| Bank mismatch, agreement corrections | PASS for mismatched bank details, correct match, independent approval and superseding agreement in real PostgreSQL with synthetic evidence. Genuine bank/KYC and signed terms remain BLOCKED. |
| RBAC and unauthorized payout | Existing authentication regression, explicit route checks and independent checker SQL constraint. Real bank reconciliation remains BLOCKED. |
| Push notifications | PASS for the existing Rider push registration, targeting and receipt suite with an isolated cluster and test transport. Live push re-verification is NOT TESTED. |
| Browser and mobile UX | PASS for TypeScript, backend/web builds, and Chrome checkout at 375 px and 390 px plus the local mobile picker bridge. Physical-device and production approval UX is NOT TESTED. |

## Final run

| Scope | Result |
| --- | --- |
| Backend/Customer Web selected suites | PASS, 115 tests. Includes existing persisted order lifecycle and Rider push fixtures in isolated PostgreSQL. |
| Customer Mobile | PASS, typecheck and 99 selected checkout, orders and address tests. |
| Rider Mobile | PASS, typecheck and 28 tests with a local HTTP fixture. |
| Partner Mobile | PASS, typecheck and 48 tests. |
| Static/build | PASS, backend and web typecheck/build, including the development-only UI bundle. Vite emitted Browserslist, PostCSS and chunking warnings. |
| Browser | PASS, checkout without chef address/coordinates at 375 and 390 px, plus the static mobile picker bridge. Browser requests used fixture APIs. |
| New manual SQL | PASS, ordered DDL and diagnostics on a fresh loopback-only PostgreSQL 17 cluster with a synthetic schema. |
| Real PostgreSQL concurrency | PASS, concurrent duplicate cases, competing activation/suspension, dispatch versus revocation and suspended subscription assignment. The runner observed the waiting sessions via pg_blocking_pids. |
| Real onboarding/evidence transactions | PASS, invitation, quarantine, rejected bank mismatch, verified match, independent approval, activation and superseding agreement. |
| Live production rollout and provider verification | BLOCKED. No live customer, Partner, Rider, bank or production database evidence was used. |

The PostgreSQL runner is tests/business-operations-postgres.mjs. It creates its own password-protected cluster and uses a synthetic schema. The manual scripts were never applied to existing databases.
