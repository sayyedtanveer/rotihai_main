# P3 runtime evidence • 18 December 2026

## Actual local execution

The owner authorized synthetic testing on PostgreSQL 127.0.0.1:5432/rotihai and the A/B-only restriction after adding another local mock connection. DB identity, local settings, cluster and role were checked. Development app on loopback port 5002, acceptance mode, local-only transport guard, per-run OTP, subject and signing keys. Mock replies marked sent are local outbox events only. No live provider, QA, production, migration or payment-row edit.

06 ran read-only against an existing installation of 05 plus the earlier 05a upgrade. The initial snapshot showed 5 mappings, 3 paid orders with 3 receipts and 2 unpaid orders. Zero invalid links. RLS enabled, backend role unfiltered with DML, zero client grants or unexpected policies. Eight checks, five FKs, four unique constraints, one PK. Eight valid ready indexes. An upgraded table has two additional legacy checks compared with a fresh install. Schema presence and observed behavior do not establish a historical execution timestamp.

## Reproducible scenarios

Use [the simulator guide](P3_CUSTOMER_SIMULATOR.md) and [the payment profile](P3_PAYMENT_PROFILE_REVIEW.md). The identifiers below are shortened synthetic order IDs. For simultaneous requests use authenticated clients in the same bound test run. Never share session keys or replay captured customer links.

|Case|Action against the application|Observed result|
|---|---|---|
|A/B checkout|Authenticate both mock phones through OTP and both synthetic Partner accounts through normal login. Use signed inbound messages from Hi through two full portions, pin, confirmation and review.|Different bills of ₹259 and ₹270. Simultaneous confirmation pairs returned one reference per pair. Four new submitted mappings across all cases had four distinct quotes, order IDs and idempotency keys, valid versions and timely consent.|
|Ownership|Swap customers for review and tracking, force COD and change amount.|Foreign review and tracking 404, COD 400, altered amount 409, foreign cancel 403.|
|A 305dec48|Inspect Partner list before payment. Start payment, submit bad signature, wrong amount, signed failure, retry and two concurrent identical signed successes.|Unpaid hidden. 401, 409, failed, then two 200 acknowledgements. One confirmed receipt. Gateway confirmed, persisted payment paid, kitchen still hidden. Tracking persisted across worker restart.|
|A release|Use existing authenticated Manager payment confirmation twice after the gateway receipt. Inspect both Partner lists.|Both order and payment confirmed. A sees one WHATSAPP line group, B does not see the order. Source verified by API. No physical alert or acceptance by a kitchen asserted.|
|B 5c2c4494|Cancel as owner after a rejected foreign attempt. Post signed success after cancellation.|Order stayed cancelled, payment pending, receipt review_required with order_already_paid_or_closed. Absent from Partner queue.|
|Expired B checkout|Wait past the database expiry of the second reviewed link without submitting it. Attempt review again.|DB expiry true. Review returned 409. No artificial clock or timestamp edits.|
|B 74c91f32|Create a new paid order. In authenticated Super Admin Chrome select Direct → Orders → Mock refund. Send incorrect amount, valid signed success twice, then a delayed pending event.|UI acknowledged pending. Webhook responses 409, 200, 200, 200. Exactly one successful refund of 27,000 paise. Customer tracking returned refunded.|
|A 96e0495c|Leave the payment session open through the original deadline.|While diagnosing admin controls, order status changed to confirmed with payment pending. The actor and originating endpoint were not independently established. The kitchen could not see the order. Preserve this exception. New status and legacy approval guards returned 409 in authenticated retests.|
|Isolation|Compare the additional connection's row version and message, conversation, checkout and outbox counts across the run.|Unchanged at observation points. Only signed A/B subjects are selected for worker claims and order notices. Global Direct enablement and heartbeat are shared.|
|Operator lifecycle|Existing DB protection prevented a second Super Admin. No such row was created. A lower-privilege local test Manager used the normal login for release only.|After testing, access_disabled_at set, role reduced to viewer, password rotated to an unusable temporary credential and session version advanced. Previous access returned 401. No change to owner's credentials.|

The previous browser simulator pass covered Hotel B from Hi through ₹270 mock success. The closure run independently checked the authenticated Admin refund workflow. A queue sample showed 71 local sent rows. This count does not establish provider delivery, device receipt or exactly-once notifications. Keep synthetic rows for inspection. No private browser data or secrets belong in Git.

## Remaining boundaries

No authenticated native Customer App screens, Partner device alarm or operational rider proof. No live identity binding, provider or fiscal approval. Crash injection during the billing insert, a fresh-install comparison and external gateway integration are distinct from the concurrency and restart checks above. See [the acceptance decision](P3_ACCEPTANCE_REPORT.md).

## Partner alarm investigation

The test at tests/order-alarm.test.cjs:70 is unchanged from the P2 commit. History includes ae13c1e. The actual Partner asset at RotiHaiMobileApp/assets/rotihai_kitchen_order.wav is untracked in the existing dirty Partner worktree. Its last-write timestamp is 2026-12-04, before the P2 commit on 2026-12-18. The blob hash is ce461e5558129d43fc9cb94f52d8bb14b0fe6abd. This supports a pre-existing mismatch. Git cannot establish the untracked asset's original revision or author.

The notification WAV is valid mono 16-bit PCM at 44,100 Hz with 36,162 frames, exactly 0.82 s. The separate foreground asset has 297,675 frames (6.75 s), within the 7 s cap. app.config.js registers the notification WAV. src/core/notifications/orderAlarm.ts configures high importance, vibration and permission checks with no DND bypass. The native push test checks the filename. No approved 1–2 second business requirement was found in reviewed materials. The duration assertion is a repository regression contract. A valid short chime may still be missed in a noisy kitchen. Audibility is unverified.

The owner subsequently authorized this change. The short asset now repeats its last note at 68% amplitude with edge fades. The previous 36,162 frames are intact. The resulting 52,920 frames at 44,100 Hz last 1.20 seconds. New Git blob 1f6c8ca7c2a0988c26f3a148bf0d53ea93de5caa. All six alarm tests passed without changing their thresholds. Test background versus foreground, locked devices, existing Android channels and clean installs, repeated offers, cancellation, volume and quiet-mode behavior. Device playback remains unobserved.

## Final timed evidence and shutdown

At the original 30-minute deadline for 96e0495c, authenticated tracking returned expired and pay returned expired. A signed success sent after that deadline returned HTTP 200 with a persisted review_required receipt, reason payment_after_order_expiry. Payment remained pending and the authenticated A Partner list still excluded it. The earlier inconsistent order status remained confirmed. This exercise proves the financial hold, not a clean automatic order-state expiry.

Chrome verified /admin/direct#orders after a hard refresh. The 305dec48 payment showed confirmed and 74c91f32 showed Mock refund · Success. The operator restored the shared test switch to OFF through the UI. A final query confirmed OFF and the extra connection check remained unchanged. The test process stopped cleanly after restoring the two synthetic Partner password hashes using compare-and-set cleanup. The owner's accounts were not changed.

Final read-only 06 snapshot on the same DB after shutdown: 10 mappings, one expired unsubmitted checkout, nine orders, seven associated receipts across all runs, zero invalid links, zero invalid indexes, zero client grants and zero unexpected policies. These are database totals. Only four orders and one expired unsubmitted mapping were added during this closure run.

## Supplementary fault test

With Direct disabled, run node tests/direct-rollback.cjs --check <local-env-path> from the backend root. The test verifies the local PostgreSQL identity and uses the Direct transaction helper, temporary checkout constraints copied from the installed table and a minimal temporary order projection. Injecting exceptions after order insertion and after the consent mapping rolled both back. A retry and replay produced exactly one temporary order. The connection was closed. No business table changed. This does not simulate a process kill in the full billing service or a concurrent refund and release.
