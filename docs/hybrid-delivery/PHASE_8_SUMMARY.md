# Phase 8 gate

**BLOCKED.** Local notification and finance contract checks can continue. Live provider push and real database races require approved test systems before a pilot.

This phase reviewed the earlier Rider debug APK and code, verified local EAS/Firebase identity, added foreground banner and expiry/dedup handling to the existing Rider hook, and prepared a guarded PostgreSQL concurrency runner. The existing push registration, queue, Expo sender and role middleware were reused. Changed files for this phase are `rotihai-delivery/src/claimPush.ts`, `rotihai-delivery/tests/push-permission.test.cjs`, the guarded `tests/phase8-postgres-concurrency.mjs` and these reports. [Push](PHASE_8_PUSH_E2E_REPORT.md) · [Concurrency](PHASE_8_POSTGRES_CONCURRENCY_REPORT.md) · [Migrations](PHASE_8_MIGRATION_REVIEW.md) · [Executed regression results](PHASE_10_REGRESSION_RESULTS.md)
