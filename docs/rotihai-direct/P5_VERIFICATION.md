# P5 verification and acceptance gate

**NO-GO for hosted testing until prerequisites and separate approval. No live pilot evidence.** See the [operator checklist](P5_PILOT.md) and [template inventory and cost worksheet](P5_TEMPLATES_AND_COSTS.md).

## Local results

- node --import tsx --test tests/direct-*.test.ts tests/direct-*.test.cjs ran 121 passing, zero failing, one skipped. The skipped P1 PostgreSQL write test requires separate opt-in. The original checkout fixture lacked provider identity, which is now required. Updated the mock row and verified tracking.
- Signed numeric fixtures checked destination A/B with the same sender, revoked, ambiguous and unapproved routes, WABA mismatch, exact signature bytes, list, button, point, image reference and receipt parsing. Existing synthetic decode remains restricted.
- Loopback Express challenge and signed POST used a database double. Asserted invalid signature rejection, hashed sender, insert arguments and simulated Graph dispatch. This does not establish SQL durability, live delivery or end-to-end checkout on Meta.
- Injected transport checked approved and unapproved templates, test recipient gating, access rotation, unavailable credentials, phone ID health, pair throttling, transient provider codes, permanent rejection and uncertain submission. No real requests. Mock and Meta paths share the existing conversation, catalog, pricing, checkout, payment, receipt and outbox services.
- TypeScript no-emit passed. No migration execution. Manual scripts 09 and 10 require database validation. No device, Admin UI acceptance or hosted provider testing claimed. P4 financial and native evidence is historical.

## Real test-number evidence worksheet

Record timestamp, redacted correlation, expected and observed outcome, operator and decision for each row. Store private artifacts separately.

|Gate|Required result|Status|
|---|---|---|
|QA schema and release|Verified QA identity, approved scripts, worker heartbeat, synthetic checkout only|Pending|
|App and assets|Test WABA, test phone, recipient consent and permissions verified|Pending|
|Callback|Challenge response and WABA messages subscription, tampered bytes rejected|Pending|
|Actual Hi on A and B|Separate branding, menus, carts and recipient isolation|Pending|
|Checkout|Verified same-phone account, wrong user rejected, one order and sandbox receipt|Pending|
|Support|Claim, resume, duplicate callback, restart, STOP and START|Pending|
|Delivery|Partner release, Rider or hotel completion, sent/delivered/read or failure, no duplicate|Pending|
|Operations|Reconcile uncertain result, revoke connection, rehearse rollback, measure load and cost|Pending|
|Pilot|Kurla West consent, commercial, legal, security, finance and owner UAT approvals|Pending|

## Boundaries

The QA adapter is limited to synthetic hotels, test India phones, existing 24-hour window and one worker. Only image references are supported for incoming media. No binary download, transcription or payment proof. No approval polling, outside-window automation or production transport. Templates are operator-maintained and unsubmitted. Connection health indicates credential access and does not establish subscription or delivery. Real test evidence, external eligibility, cost baseline and pilot approval must precede phase closure. P6 is blocked. P7 stays deferred.

Final client and server builds both exited 0 in temporary output directories. Vite reported a large chunk warning. Git whitespace check passed.
