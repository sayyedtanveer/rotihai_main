# P1 implementation • 17 December 2026

## Local runtime result • supersedes earlier preflight status

The owner confirmed local installation. Existing portal and mock workers were exercised in local acceptance. The PostgreSQL test now accepts DIRECT_TEST_PHONE for tagged synthetic hotel A, keeping the original dedicated fixture default. No runtime application changes during this check. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

Branch codex/rotihai-direct-p1 from verified QA 346d8288b05ccadcd0e39e05acbb31a09db9c8fc. Owner approved P1 implementation only. P0's original phase split is amended for foundation welcome, receipts and Super Admin controls. Commercial decisions, actual hotel activation and all ordering features remain outside this approval.

## Runtime

- server/index.ts mounts the path-specific raw parser before global JSON and installs controls and polling after hosted readiness. server/direct/index.ts composes existing pg pool, requireSuperAdmin, requirePartner, hostedFeatures and businessOn with the Direct database setting. No alternate order or payment path.
- server/direct/protocol.ts validates synthetic envelopes, HMAC, status ordering, timing and scope. server/direct/routes.ts limits requests, verifies before parsing, writes each accepted batch transactionally and records redacted counts. Unsupported change fields are counted. Unsupported message kinds leave metadata only. Unknown, disabled and duplicate events produce no customer effect. No raw text, address, destination or access token is copied into Direct tables or logs.
- server/direct/store.ts claims inbox rows in short transactions with SKIP LOCKED, pending sequence checks and a unique active session per connection and sender. First eligible text queues one welcome in the same transaction. Approved mapping and settings, account status, membership, session, revision and 24-hour service window are checked again before mock sending. Late receipts cannot downgrade delivered or read messages. No templates or marketing.
- server/direct/provider.ts uses a deterministic mock ID derived from the welcome intent. MetaCloud accepts an explicit API version, scoped token resolver and HTTP transport. It posts text to the fixed Graph host following [Meta’s send example](https://www.postman.com/meta/whatsapp-business-platform/request/8gvd47s/send-text-message). No live transport or credential binding exists in the composition root. P1 only accepts synthetic IDs. Future Meta activation needs reviewed real identity, routing, template and secret handling changes.
- client/src/pages/admin/AdminEnvironment.tsx embeds client/src/components/admin/DirectSettings.tsx under Features and settings. Expand RotiHai Direct for infrastructure status, heartbeat, queue totals, global mock toggle, welcome text, registration, verify/activate, pause, irreversible revoke, failure list, eligible retry and audit. Existing normal Super Admin guard is used. Managed roles are denied. Partner status exposes no messages or other hotel selector.

## Environment and safety

No new boolean flags. Three distinct server-only random secrets are required for synthetic runs, DIRECT_MOCK_SIGNING_SECRET, DIRECT_MOCK_VERIFY_TOKEN and DIRECT_SUBJECT_KEY. Each and the existing JWT_SECRET must be at least 32 characters, mutually distinct. Do not reuse real Meta values. Keep the subject key stable across workers, since changes break deduplication and receipt correlation. Coordinate rotation with a pause and drain, then retire the synthetic dataset under approval. Never record verification query strings at a proxy.

Local requires the existing development local-QA acceptance profile validated by server/env.ts against the approved loopback target. Preflight stays read-only. Hosted QA requires validated project identity and qa branch. Processing additionally requires hosted pilot features and fresh central WhatsApp switch approval. That legacy switch may affect other providers. Do not enable it or supply unrelated real credentials to run Direct. Production is excluded. Without the required profile and secrets no Direct routes or worker start. Install schema before supplying secrets. Enabling the database switch cannot open live transport.

Synthetic business and phone identifiers must begin with test- followed by 1–48 lowercase letters, digits or hyphens. Use existing verified, active synthetic chefs with a partner user. A manual Super Admin status decision verifies a synthetic mapping only. Keep one nonrevoked connection per hotel and one account per number and environment for P1. Revocation retains history. Real ownership and agreements remain unverified.

## Operating procedure

Worker polls every 1.5 seconds, up to 20 pairs per tick. Heartbeat and housekeeping run roughly every 30 seconds. Error evidence uses opaque correlation IDs. Transient failures retry with exponential delay plus jitter, capped at five automatic attempts. Only exhausted, definitely transient outbound failures without a provider ID can be requeued by Super Admin. Network ambiguity, malformed success, 5xx or a lost 60-second lease enter uncertain state. Never blindly resend. Investigate against the provider or mock record, preserve the correlation and require a separate reconciliation decision. Permanent and delivery failures remain visible. Inbound errors exhaust into the failure view. There is no automatic human replay of a dead inbound event. Pause a hotel or global setting to stop new commitments. A send already admitted may finish. Settings revision changes suppress queued stale welcomes.

## Files and remaining scope

Database scripts and approval procedure are in DATABASE_DESIGN. HTTP detail is in API_CONTRACTS. Tests and verification are in P1_VERIFICATION_REPORT. Other updated records are PHASE_STATUS, REQUIREMENT_TRACEABILITY_MATRIX, TEST_STRATEGY and DECISION_REGISTER. No native repository, customer checkout, payment, delivery, production or DDD worktree edits. No P2, Embedded Signup, partner inbox, AI, billing or order actions.

## Acceptance preparation • migration review

Migration scripts revised locally for schema qualification, queue and retention indexes, integrity checks and sequence permissions. Earlier QA installation remains unchanged. See P1_ACCEPTANCE_REPORT.
