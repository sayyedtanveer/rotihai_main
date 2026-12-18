# P2 implementation checkpoint

Owner approved [P1 acceptance](P1_ACCEPTANCE_REPORT.md). Published codex/rotihai-direct-p1 at 3d6c71b39b21a19755d62be32fe10b17204d790b and branched codex/rotihai-direct-p2 there. QA stayed at 346d828. P2 changes remain local. No mobile repository changes.

|Area|Existing authority|P2 changes|
|---|---|---|
|Entry and transport|P1 mock signature, connection gate, durable inbox and outbox|server/index.ts and server/direct/{index,protocol,provider,routes,store}.ts detect installation, decode interactions, check revisions and dispatch|
|Session and cart|P1 live sender uniqueness and worker|New server/direct/{journey,session,seal,words}.ts implement [transitions](P2_CONVERSATION_STATE_MACHINE.md), encrypted snapshots and translations|
|Menu|Chef status, public catalog, variants and offer service|New server/direct/catalog.ts reads hotel inventory on each turn|
|Address and checkout|shared/addressLocation, server/billing.ts and configured hybrid resolver|Confirmed pin, guest issueQuote, scoped reference and repeat review|
|Support|Existing admin and partner authentication|New server/direct/operations.ts and client/src/components/DirectJourneys.tsx in AdminEnvironment and PartnerDashboard|
|Evidence|P1 baseline and billing fixtures|New tests/direct-journey.test.ts and extended tests/billing-sync.test.cjs. See [results](P2_VERIFICATION_REPORT.md)|

## Manual migration gate

1. Keep Direct disabled. In pgAdmin choose the existing local rotihai database at 127.0.0.1 port 5432 with P1 installed. Keep a recoverable local backup. Do not use Supabase, QA or production.
2. Review [03_journey.sql](../../migrations/rotihai-direct/03_journey.sql) against [database design](DATABASE_DESIGN.md). Run the whole file once manually. It commits four table alterations and four indexes. If it fails roll back and report the first error. Do not repeat P1.
3. Run [04_verify_journey.sql](../../migrations/rotihai-direct/04_verify_journey.sql) in the same database. Expect local environment, disabled setting, 16 column rows, validated constraints including wa_support_owner and both references, four listed indexes and initially zero configured connections. The read-only verification ends with ROLLBACK.
4. Confirm these results explicitly before backend restart and [runtime testing](TEST_STRATEGY.md). No acceptance report until testing completes.

See [API contracts](API_CONTRACTS.md), [business rules](BUSINESS_RULES.md), [decisions](DECISION_REGISTER.md), [traceability](REQUIREMENT_TRACEABILITY_MATRIX.md) and [customer walkthrough](P2_CUSTOMER_JOURNEY.md). P3 remains blocked.
