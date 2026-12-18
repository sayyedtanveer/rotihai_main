# P1 acceptance • local runtime checkpoint

**Core mock workflow passed. Owner approved P1 with the recorded limitations.** Branch codex/rotihai-direct-p1 uses QA base 346d828. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md).

|Area|Observed result|
|---|---|
|Database|Owner installed foundation. Local read-only verification passed. No automatic migration.|
|Actual application|Express, web build, existing Super Admin and two synthetic partner logins worked. Local health DB probe connected. Hosted-only /api/ready returned 404 locally.|
|Admin browser|Registration, activation, global toggle, welcome, pause/resume, failed intent, retry, audit and revocation exercised through Edge.|
|Isolation|Same synthetic sender, two independent conversations, two separate welcome deliveries. Foreign partner selector and partner access to admin denied. No partner chat/history API in P1.|
|Reliability|Duplicate webhook, two concurrent workers, receipt correlation, controlled failure, uncertain retry rejection, rollback and restart checks passed.|
|Regression|36 existing and 21 Direct offline tests plus one real local PostgreSQL test passed.|

Remaining limits

- No separate screenshot/assertion of the transient loading spinner, forced dashboard fetch error or nonzero pending count in the browser. Empty, healthy, failed-send and retry states were observed. The admin UI provides queue counts and failures, not individual delivered-message history. Delivery was verified in PostgreSQL.
- Welcome text is global. Separate sends were verified, per-hotel copy belongs to P2. Failure and lost-lease rows were injected into the local test dataset, not produced by a real network outage. Session identity keys were temporary per test process. Real repeat deployments need stable managed keys.
- Hosted QA previously had an older migration. Compare its catalog separately before a QA release. No hosted testing, production access, live Meta, marketing or payment activity. Live Meta is not a mock P2 prerequisite.
- P1 checkpoint commit and push authorized. P2 starts separately after remote verification. QA merge remains on hold.
