# P1 verification • 17 December 2026

## Local runtime result • supersedes earlier preflight status

This supersedes the earlier pending local checks below. Existing and Direct offline suites passed 57/57. Separately the opt-in local PostgreSQL test passed 1/1. TypeScript, esbuild and Vite builds passed with the existing client chunk warning. Browser and DB observations and UI coverage limits are recorded in the runtime evidence. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

## Offline baseline and comparison

Clean QA base 346d828. Dependency installation used npm ci --offline --ignore-scripts --no-audit --no-fund. npm reported lockfile and deprecation warnings. Manifests were left unchanged. Builds were redirected to ignored cache directories. No server startup against configured databases.

|Check|Before|P1|
|---|---|---|
|Hosted QA policy and hybrid delivery fixtures|36 passed|36 passed|
|TypeScript noEmit|Passed|Passed|
|Server esbuild|Passed|Passed|
|Vite client|Passed with chunk-size warning|Passed with chunk-size warning|
|Direct tests|Absent|21 passed, 1 database case deliberately skipped|

Commands from the P1 worktree

```powershell
node --import tsx --test tests/hosted-qa-policy.test.ts tests/hybrid-delivery-engine.test.cjs
node --import tsx --test tests/direct-foundation.test.ts tests/direct-postgres.test.ts
node_modules/.bin/tsc.cmd --noEmit --incremental false
npm.cmd run build:server -- --outdir=node_modules/.cache/p1server
npm.cmd run build:client -- --outDir node_modules/.cache/p1web
```

tests/direct-foundation.test.ts uses loopback HTTP, injected HTTP responses and narrow query doubles. It tests challenge acceptance and rejection, raw tamper rejection, malformed body, size, rate, 503 on failed persistence, environment denial, both switches, unknown number and mismatched account, duplicate HTTP requests, separate tenant keys, unauthorized manager and partner selector rejection, conversation reuse, unsupported messages, receipt monotonicity, window boundary, transient/permanent/uncertain outcomes, audit replay and adapter timeout. These tests do not prove PostgreSQL locking, real auth sessions, browser rendering or live provider behavior.

Observed synthetic demonstration

```text
2 incoming → 1 session → Welcome to the mock hotel → delivered
```

The test checked one outgoing intent, no second dispatch and a correlated mock receipt. No actual WhatsApp delivery.

## Pending acceptance

1. Owner DBA reviews and executes the additive scripts only after separate approval. Verify types, RLS grants and target identity. No migration, database query or data mutation was executed here.
2. With separate local writes approval, stop competing workers, use the authorized local acceptance profile and dedicated active mock mapping test-p1-db / test-p1-number, enable mock, verify queues empty and use the same subject key. Only then opt into tests/direct-postgres.test.ts using DIRECT_APPROVED_LOCAL_TEST=P1_LOCAL_WRITES for that process. Remove opt-in afterward. Inspect the preserved synthetic tag. Test uses loopback PostgreSQL only and never installs tables.
3. Exercise real app sessions, two hotels, inactive membership, revocation, lost leases, interrupted transactions, retry exhaustion, retention, browser controls and existing feature regressions. Record DB evidence before marking T01–03, T12 and T15 accepted. Hosted QA requires separate authorization.
4. Meta app and business verification, permissions, test recipients, number ownership, service rules, template approval, token rotation and webhook subscription remain pending. No assumption of real readiness.

**Gate held.** No commit, QA merge, push, deployment or P2 work authorized by this implementation.

## Acceptance preparation • migration review

SQL and PL/pgSQL syntax parsed offline. No actual database or browser verification performed in this checkpoint. See P1_RUNTIME_TEST_EVIDENCE.
