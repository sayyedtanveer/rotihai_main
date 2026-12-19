# Verification plan

## Local runtime result • supersedes earlier preflight status

The local approved test ran separately with DIRECT_TEST_PHONE=test-p1-0d8b8b02-a, workers stopped and empty pending queues. It passed. Use only the approved local profile, current approved synthetic mapping and fresh isolated test credentials. Do not reset the preserved evidence. No hosted tests. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

## Observed baseline

On 17 December 2026 in the detached qa-assisted-intake checkout at 96dc95d, ran the following offline tests against the QA source.

```text
node --import tsx --test tests/hosted-qa-policy.test.ts tests/hybrid-delivery-engine.test.cjs
36 tests, 36 passed, 0 failed, 0 skipped, 0 cancelled
```

These cover existing policy and hybrid fixture behavior only. No known failure in this subset. The historical deployment guide reports a skipped Android/web parity check and a TLS trust failure during earlier investigation. Neither was retested. No current full build, broad regression result, live DB state, device or hosted verification. Do not interpret baseline results as Direct acceptance.

## BRD §14 cases • all pending

|Test|Required result|
|---|---|
| T01 Invalid signature / unknown number | No order or unauthorized message; audit safe rejection |
| T02 Duplicate/concurrent inbound events | One state transition and one order/payment intent |
| T03 Hotel A attempts Hotel B access | Denied across API, UI and worker paths |
| T04 Closed hotel / unavailable variant | No invalid checkout; clear recovery |
| T05 Changed price / expired quote | Requote and explicit confirmation |
| T06 Invalid address / outside zone | No order until valid serviceable address |
| T07 COD eligible/ineligible | Existing rules enforced |
| T08 Payment success / duplicate / mismatch / late | Correct reconciliation; no double fulfilment |
| T09 Partner rejection after payment | Approved refund workflow and status |
| T10 Self-delivery vs rider claim | Existing policy and atomic assignment preserved |
| T11 Bot handoff / staff reply / resume | No competing replies; audit complete |
| T12 Provider outage / retry / dead letter | Durable recovery; no duplicated side effects |
| T13 Service window / opt-out | Only permitted messages sent |
| T14 Existing web/mobile checkout | No regression in price, payment, delivery or push |
| T15 QA environment safety | No production DB, recipients, credentials or live payments |
| T16 Invoice and settlement reconciliation | Direct order attribution and financial totals correct |
| T17 Disconnect hotel with active orders | New orders blocked; existing obligations preserved |
| T18 Repeat order / identity link | Current prices, no unauthorized history disclosure |

## Execution design

- P1 use fixed signed byte fixtures with invalid signature, wrong account, mixed child batches and duplicate receipts. Kill the worker before commit and after intent commit. Replay and compare inbox, state version, orders and provider calls. Deny forged hotel IDs across list, detail, cursor, WebSocket, retry and queue. Check redacted logs, revocation, least privilege and disabled QA recipients.
- P2 run a model-based walk over each BUSINESS_RULES state and recovery row. Include all greeting actions, fallback, pagination, quantity limits, variant removal, notes, clear, back, expired review, wrong sender and repeat. Compare quote components with web fixtures. Race two staff claims and a bot reply.
- P3 race confirmation under two workers and conflicting hashes. Reconcile gateway sandbox success before and after expiry, repeated callbacks, wrong currency/amount, spoofed screenshot, paid rejection, partial and orphan refunds. Assert one order, one usable tender and balanced evidence across invoice, settlement and report.
- P4 test restaurant subtotal just below, at and above threshold, home chef exclusion, two competing riders and stale revision. Verify customer charge separately from payout. Check partner badge, notes, alarm and legacy payloads. Exercise every lifecycle notification, support and cancellation, all inbox filters, operator pause, delayed sends past the window, template revocation and disconnect.
- P5 rerun all scenarios with synthetic tagged records in the explicitly authorized local development PostgreSQL database after identity and schema approval. Preserve records for inspection. Exercise actual web, customer, partner and rider apps. Disposable fixtures supplement these runs. Then use separate approved hosted QA accounts, test devices, allowlisted recipients and sandbox payments. Verify API and WebSocket targets, backup restore, revocation and rollback. Never point at production.
- L22 rotate two tenants independently and prove revoked tokens and expired signup state fail. L23 replay a signed Flow and change menu price between selection and submission. L24 replay usage across rate boundaries and reconcile invoice credits. L25 inject ambiguous, multilingual, voice and malicious input, require clarification and prove zero unauthorized commands.

## Proposed measurable gates

Sustain 10 inbound events/s for 10 minutes (6,000 events). Record acknowledgement p95 ≤2 seconds and bot processing p95 ≤5 seconds excluding provider latency. Reconcile every accepted unique ID to a terminal or recoverable state. Require zero lost accepted events, duplicate orders or tenant leaks. Exercise outage, lease expiry and poisoned messages. Record queue drain time and recovery against approved RPO/RTO.

Pilot one authorized Kurla West hotel. Track chat-to-order conversion (ordering sessions / eligible sessions), completed orders, median first inbound to confirmation, handoff share, duplicate orders, payment exceptions and delivery success. Divide messaging, gateway, delivery, support and infrastructure costs by completions, flag zero denominator. Track hotel retention by cohort, manual entries, missed chats and reconciliation effort against pre-pilot observations. Proposed gates include zero duplicate paid orders, zero cross-hotel leaks, 100% reconciled payments and at least 95% scripted checkout success. Any unresolved critical security or fiscal failure blocks release regardless of averages.

## P1 executed subset

See [P1 verification](P1_VERIFICATION_REPORT.md) for commands, mock evidence and pending checks. At QA baseline 346d828 and after implementation, both existing offline suites passed 36/36. P1 added 21 passing offline tests and one intentionally skipped PostgreSQL test. No migration, provider call or app-level DB test. T01–03, T12 and T15 remain partial until integrated verification.

## Acceptance preparation • migration review

Use only the authorized local acceptance profile after local installation confirmation. Exercise two independent hotel sessions and concurrent workers. See P1_RUNTIME_TEST_EVIDENCE for the checkpoint.

## P2 local acceptance after owner confirmation

Re-run [offline checks](P2_VERIFICATION_REPORT.md) and authorized local P1 database regression. Start backend and web with the local acceptance profile and mock transport. Use RH-DIRECT-TEST hotels A and B with distinct active test mappings, menus, stock, variants and approved delivery policies. Preserve revoked mappings. Enable only for the test. Use signed synthetic webhooks and inspect scoped mock outbox replies locally. Never export raw addresses or keys.

Repeat the [walkthrough](P2_CUSTOMER_JOURNEY.md) with the same sender across hotels. Compare full guest web and channel bills for identical pins, products and quantities, including self and platform eligibility. Test outside coverage, changed offers, expiry, worker restart, simultaneous updates, duplicate events, stale actions and revoked access. Verify partner B cannot read or claim A. Verify staff resume and Super Admin status in browsers. Check unchanged order, payment and rider records. Preserve synthetic data, restore disabled setting and record redacted results before acceptance.

## P2 local acceptance result

[Acceptance](P2_ACCEPTANCE_REPORT.md) and [runtime evidence](P2_RUNTIME_TEST_EVIDENCE.md) supersede installation and runtime items above for P2 sections 4–19. Guest preview passed for both hotels, 180 offline and one PostgreSQL regression passed. Account address book and history remain deferred.

## P3 post-approval execution plan

Run only after the manual [database gate](DATABASE_DESIGN.md) and an approved compatible local test profile. Use synthetic RH-DIRECT-TEST hotels A and B, distinct customers verified through the approved mock OTP path, tagged conversations, clean queues, mock transport and non-live gateway. Record pre/post counts and redacted UUIDs. Preserve tagged evidence. Restore switches to disabled and stop processes.

* A. Check COD absent and forced COD rejected without an insert. Successful COD is blocked by owner decision.
* B. Reach ready, open the private fragment, authenticate, review pin and totals, confirm online, verify one pending order hidden from the kitchen. Submit signed mock success through the canonical route. Verify one receipt, admin confirmation, Partner source, existing alert, acceptance or rejection, and only one eligible delivery policy enrollment.
* C. Record failure, reconcile, retry same order and complete once. Repeat after timeout and cancellation. Late funds must stay under review. Check approved refund retry and remaining balance.
* D. Race two confirms, redeliver identical and reordered hooks, restart workers, test a foreign customer and hotel, changed offer, bad signature, wrong currency, interrupted transaction, out-of-window delivery and handover. Verify one order, one applied payment, no duplicate dispatch or refund. Compare web and native checkout displays and confirm the canonical settlement totals.
* Do not mark device, browser or runtime checks complete from the offline harness. File P3_ACCEPTANCE_REPORT.md only after real evidence.

## P3 remediation preconditions

Require negative environment and cross-run tests from [profile review](P3_PAYMENT_PROFILE_REVIEW.md) and [identity review](P3_SECURITY_REVIEW.md) before [runtime scenarios A–E](P3_RUNTIME_TEST_EVIDENCE.md). The current scenario letters refer to the remediation request. COD remains an exclusion test. Preserve P2 contract-only classification for Customer Mobile.

## Current verification record

Use [P3 verification](P3_VERIFICATION_REPORT.md) for the non-overlapping baseline and [runtime scenarios](P3_RUNTIME_TEST_EVIDENCE.md) for PostgreSQL checks. Keep the unseeded gateway fixture, physical device evidence and real provider tests separate. Treat skipped and blocked checks explicitly.

## P4 evidence

See [verified runs](P4_VERIFICATION_REPORT.md) and [A–L matrix](P4_ACCEPTANCE_REPORT.md). The isolated race test starts a temporary PostgreSQL cluster. The local application test requires the approved loopback profile, a disabled Direct switch and synthetic hotel fixtures. Run serially and verify rollback. Keep the dedicated gateway fixture separate.

## P6 local integration

Use the --commerce variant of tests/direct-p4-linked.cjs on pre-11 local schema only. Check rollback after each success and negative case. tests/direct-p6.test.ts covers time windows, plan estimates, number verification and permission negatives using injected transport. Keep UI/Meta tests separate.

[Evidence and remaining gates](P6_READINESS.md)

Repeat --commerce and all three exception cases per P6_READINESS.md. Verify invoice replay, rule mismatch and conflicting payload. Run tests/direct-p4-race.test.cjs against its disposable cluster for cross-worker contention, retry retention, expiry and hotel isolation.

## P6 local rerun

See [runtime evidence](P6_RUNTIME_TEST_EVIDENCE.md) for the rollback-only command matrix and measured limits. Run the built-server QA fixture tests after building. Run the cross-app alarm tests from a checkout whose parent contains both application repositories. Keep SMS and Graph fully mocked. Test paused settings, disallowed recipients, stale switch snapshots, cooldown, channel replacement, failed delivery, ticket misuse, expiry and replay. Confirm SMS remains off on sites without the optional switch.
