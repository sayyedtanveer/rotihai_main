# P1 local runtime evidence

## Environment

Loopback only, 127.0.0.1:5432/rotihai. Inspected the existing root local profile without printing credentials. Ignored the unrelated server environment. Read-only 02 returned environment local, revision 0, disabled, seven tables, seven RLS-enabled, seven PK, seven FK, twelve named indexes, zero invalid indexes or constraints, zero public/client grants, zero policies, active duplicates or queued rows. No migrations executed by agent. The previous QA installation was not used.

Actual Express server started with tsx on loopback port 5002, development local QA acceptance mode, session-specific mock secrets and Vite-built client. Health reported connected on /api/health?db_check=true. /api/ready returned 404 as that route is hosted-only. Worker heartbeat online. External browser traffic blocked. Test server stopped at end.

## Browser and authentication

An attempted new Super Admin fixture was rejected by the database protection trigger (23514). No account created. Owner authenticated in the isolated Edge window using existing Super Admin credentials. An initial failed login was followed by successful login. The first hotel creation attempt hit the onboarding guard. Two new tagged local fixtures followed the repo's legacy synthetic test pattern with onboarding_required=false, active and verified. No real hotel changed. These records do not demonstrate onboarding approval. Tagged category RH-DIRECT-TEST-CATEGORY and synthetic partner users p1synthetica and p1syntheticb were retained. No credentials saved in evidence.

[Initially disabled](evidence/initial.png) · [Both active](evidence/active.png) · [Retry](evidence/retry.png) · Audit and final screenshots retained locally to keep operator identifiers private.

Portal used the real settings page and actual HTTP PATCH commands. Registration, activation, configuration, global enable, pause B, verify A still active, reactivate B, trigger retry, inspect audit, revoke B and pause globally. Both partner sessions saw only their own status. Foreign selector returned 403, admin endpoint returned 401 for partner tokens. Missing mapping returned 404. Controlled exhausted transient and stale sending rows were created only for hotel A. The retry button requeued the transient and the worker sent it. No retry control for uncertain sends.

## Signed HTTP and PostgreSQL evidence

|Hotel|Number ID|Welcome outbox ID|Final mapping|
|---|---|---|---|
|RH-DIRECT-TEST-HOTEL-A|test-p1-0d8b8b02-a|e3576227-0672-4ee8-be75-191bce3d35d7|active, global off|
|RH-DIRECT-TEST-HOTEL-B|test-p1-0d8b8b02-b|f1ddc1b6-ad61-40f9-99b6-c0f641363cd2|revoked|

Signed webhook while globally disabled, paused hotel and unknown number produced no inbox entries. Six concurrent copies of A's greeting, one additional A message and the same greeting for B produced three persisted incoming events, two separate sender keys, conversation versions 2 and 1, and two sent welcomes. Two signed synthetic receipts advanced both to delivered. Replay left five events including receipts. No WhatsApp traffic.

- Duplicate active conversation returned SQLSTATE 23505. Cross-connection message reference returned 23503. Transaction rollback confirmed no rollback fixture survived.
- With application workers stopped, tests/direct-postgres.test.ts ran using the active A mapping, concurrent accept, consume and dispatch calls. One provider invocation, two inbound messages in one conversation and one delivered reply. Preserved tag e371129c-220c-44db-bf4a-95949fb2503a.
- Restart simulation staged pending inbox 59ecbb63-5a7a-4569-b578-fed944025bfa and elapsed sending lease 75861b88-7e53-4ba0-a7fb-c91c95660435. A fresh server processed pending work, quarantined the stale lease and rejected retry via the command handler with 409. The test runner applied audited local enable/disable commands only around these fixtures.
- Final snapshot after tests: disabled, revision 5, 10 done inbox events, 7 conversations including controlled fixtures, 13 audit entries, 3 delivered outgoing messages. Outbox 5 sent and 2 deliberately uncertain. No pending or sending records. Synthetic records retained subject to configured housekeeping. No manual cleanup performed.

Screenshots contain local opaque audit identifiers. Review before publishing. These observations cover the exercised mock paths, not absolute tenant isolation or crash safety under every schedule.
