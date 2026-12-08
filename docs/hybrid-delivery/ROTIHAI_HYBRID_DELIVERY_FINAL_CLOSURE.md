# RotiHai Hybrid Delivery final closure for Phases 8–12

**NO-GO for pilot or production.** Safe implementation, review and local verification are complete for this handoff. The real provider push and PostgreSQL gates remain blocked. Ordinary Delivery Fee V2 and production managed enrollment remain off.

| Phase | Completed evidence | Gate |
| --- | --- | --- |
| 8 · Push and concurrency | Fresh local Rider EAS/Firebase config and USB permission check, foreground present/dedup, prepared deterministic independent-connection PostgreSQL runner | BLOCKED for real Expo/FCM and database transactions |
| 9 · Finance and pricing | Seven requested V2 subtotal boundaries, immutable bill reconciliation, hotel and subscription liability examples, cumulative refund correction | BLOCKED for real provider and database evidence |
| 10 · E2E and Admin | Current client/browser and backend fixture coverage. Existing Admin operations reused | BLOCKED for shared persisted end-to-end |
| 11 · Pilot | Plan, scenario expectations, stop criteria, monitoring and rollback prepared | BLOCKED. Pilot not authorized or run |
| 12 · Hardening | Ordered migrations, read-only inspection, flags, mobile, security and operator procedure | NO-GO |

## Current changes and checks

- Rider `src/claimPush.ts` now shows a foreground claim notification through the existing Expo path and suppresses duplicate or expired display. The existing Rider push test covers presentation, registration, rotation, tap and logout. Background, locked, canceled and terminated provider behavior still needs true delivery evidence.
- The backend `server/hybridDeliveryEngine.ts` applies the cumulative recorded tender cap to food and delivery refund allocations on orders with readable saved billing evidence. The new adapter fixture verifies the second refund cannot exceed remaining externally paid gateway tender.
- `tests/phase8-postgres-concurrency.mjs` is opt-in and checks independent connection contention using actual engine paths. The reviewed existing migrations are unchanged. A new read-only SQL file supports preflight and postflight review.
- [Current regressions](PHASE_10_REGRESSION_RESULTS.md) record 368 backend, 4 mocked Cashfree, 2,053 Customer Mobile, 66 Partner Mobile and 27 Rider tests. TypeScript and temporary builds passed. Customer, Partner, Admin and Rider Chromium fixtures passed. The Customer fixture initially timed out on inline guest OTP and passed after the fixture was aligned to the existing UI.

## Release approval inputs

Provide an explicitly authorized disposable PostgreSQL target and synthetic data, an approved push-enabled test backend and registered synthetic Rider target, and an isolated payment sandbox. Obtain signed Finance/Operations review, verify receipt-backed managed order collection, prove backup and drain behavior, then seek separate pilot approval. The future release runbook lists gated actions. Current work did not invoke production endpoints or apply migrations.

- **Phase 8** [Push E2E](PHASE_8_PUSH_E2E_REPORT.md) · [PostgreSQL](PHASE_8_POSTGRES_CONCURRENCY_REPORT.md) · [Migrations](PHASE_8_MIGRATION_REVIEW.md) · [Summary](PHASE_8_SUMMARY.md)
- **Phase 9** [Pricing](PHASE_9_DELIVERY_PRICING_AUDIT.md) · [Finance](PHASE_9_FINANCIAL_RECONCILIATION.md) · [Legacy](PHASE_9_LEGACY_COMPATIBILITY.md) · [Summary](PHASE_9_SUMMARY.md)
- **Phase 10** [Customer](PHASE_10_CUSTOMER_E2E.md) · [Vendor](PHASE_10_VENDOR_E2E.md) · [Rider](PHASE_10_RIDER_E2E.md) · [Admin](PHASE_10_ADMIN_OPERATIONS.md) · [Tests](PHASE_10_REGRESSION_RESULTS.md) · [Summary](PHASE_10_SUMMARY.md)
- **Phase 11** [Plan](PHASE_11_PILOT_PLAN.md) · [Scenarios](PHASE_11_SCENARIO_RESULTS.md) · [Monitoring](PHASE_11_MONITORING_AND_ALERTS.md) · [Rollback](PHASE_11_ROLLBACK_RUNBOOK.md) · [Decision](PHASE_11_PILOT_GO_NO_GO.md)
- **Phase 12** [Database](PHASE_12_DATABASE_RELEASE.md) · [Flags](PHASE_12_FEATURE_FLAG_RELEASE.md) · [Mobile](PHASE_12_MOBILE_RELEASE.md) · [Security](PHASE_12_SECURITY_REVIEW.md) · [Runbook](PHASE_12_PRODUCTION_RUNBOOK.md) · [Decision](PHASE_12_FINAL_READINESS.md)
