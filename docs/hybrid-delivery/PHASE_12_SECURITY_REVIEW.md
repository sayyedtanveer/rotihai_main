# Phase 12 operational and security review

| Control | Evidence and status |
| --- | --- |
| Tenant/role authority | Partner and Rider projections enforce owner scope. Managed claim uses active account, current revision, assignment and saved coverage. Super Admin records settlements. PASS in fixtures. Real roles and DB grants BLOCKED. |
| Payment and provider integrity | Existing provider signature, receipt and reference checks pass in mocks. Full sandbox capture/refund and finance evidence BLOCKED. The general Admin payment-status route still allows direct confirmation without merchant-statement evidence and a legacy guest account setup path. Validate and constrain how those actions can affect managed pilot orders before counting them as verified collections. UPI receipt intake remains separate from Vendor/Rider payout accounting. [Admin payment routes](../../server/adminRoutes.ts) |
| Customer, Rider and device privacy | Offer data remains coarse and avoids household contact. Current assigned Rider can see needed address. Android registration uses the linked project, rider profile and per-registration secret. Absolute delayed provider revocation not proven. |
| Financial invariants | Saved paise and linked quote remain immutable. Duplicate operations/references and cross-lane payout checks use database guards and explicit roles. PASS in fixture behavior. Constraint and concurrent PostgreSQL tests BLOCKED. |
| Logs, alerts and secrets | Rider auth and receipt/check tooling exclude raw credentials. Use dedicated provider settings, secret storage, scoped rotation and redacted test evidence. Operational log and alert rehearsal BLOCKED. |
| Rate limiting and abuse controls | Existing auth and revision checks do not prove perimeter throttling. Review deployed rate limits for login, registration, offer claim, manual settlement and webhook routes on the authorized test edge. NOT TESTED. |
| Refund, disputes, recovery and drain | Existing operation records and proof review. Combined refund cap regression PASS. End-to-end ledger recovery/restore and rollback drills BLOCKED. |

Preserve all existing security controls. Do not bypass release or migration safeguards to complete a test. [Proof operations](PHASE_6_HOTEL_PROOF_OPERATIONS_SOP.md) · [Backend role fixtures](../../tests/phase6-rider-authorization.test.cjs)
