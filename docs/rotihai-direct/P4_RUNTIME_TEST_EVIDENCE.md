# P4 evidence boundary

Local Node tests exercised case-insensitive public identifiers, private text exclusion, stale support requests and assignment ownership. Six alarm checks exercised local source and assets. No P4 database, browser, push or physical device execution yet. Prior P3 runtime evidence belongs to P3. Pending A/B test should compare pre-release, released, unrelated and expired records under authenticated accounts.

## Fixture execution

tests/direct-inbox.test.ts invoked the registered handlers with a simulated transaction client, real session sealing and a synthetic identity. An unlisted partner received 403, the assigned agent read successfully, stale replay returned 409, one audit was recorded and no outbound insert was attempted. No actual SQL was executed in this test.

## Final local run

The following results supersede the opening test boundary. Run tests/direct-p4-postgres.cjs only on an approved local fixture using node --import tsx, --check, a local config path and ROTIHAI_TEST_MOBILE_ROOT pointing at the Customer checkout. The harness checks host, database, cluster identity, role, checkout constraints and disabled Direct settings. It runs shared services inside one outer transaction with savepoints. It creates temporary synthetic business rows and rolls back. Database sequences may advance.

The harness uses synthetic onboarding states, orders, agreement events, quote data, mock payment attempts and refund requests. It exercises real service transitions. It does not test the issuance of a real agreement, the quotation UI, provider authentication or actual bank settlement. The support page mounts the actual Partner inbox component on a local test page and uses signed synthetic Partner tokens. No real messages were sent.

|Database assertion|Observed|
|---|---|
|Hotel vs platform|Hotel claim denied to a rider, ₹25 hotel and ₹22 Rider earned on separate delivered orders. Hotel evidence dispute kept payout pending.|
|Failed drop|Release after pickup refused, Admin cancellation voided the entitlement, stale completion rejected.|
|Rider data|Unassigned and released riders did not receive street addresses. The assignee saw the synthetic address and pickup.|
|Payment failure, retry and replay|One confirmed receipt and a paid order. One successful refund for 24,000 paise following duplicate success.|
|Inbox and notices|Four support audit actions in order. Two dispatch attempts on one message. One Hindi notification after two polls. STOP blocked the queued send.|
|Admin|Support-role refusal. Test-run projection returned only the expected order and excluded phone and address.|
|Cleanup|ROLLBACK confirmed. Readback during verification showed Direct OFF, nine original Direct orders and zero synthetic P4 orders, rider rows or agreement events.|
|Separate race cluster|Two concurrent blocked requests, one 409, one owner, one busy rider and one claim event. Disposable PostgreSQL process stopped.|

### Captured evidence

[Partner inbox](evidence/P4-inbox.png) · [Closure](evidence/P4-closed.png) · [Physical Android labels](evidence/P4-android.json)

[Rider offer](evidence/p4-rider/rider-open-offer.png) · [Assignment](evidence/p4-rider/rider-confirmed-assignment.png) · [Completion](evidence/p4-rider/rider-completed-payout.png)

The Rider screenshots come from tests/hybrid-rider-browser.cjs with intercepted requests, a synthetic origin and two browser contexts. The physical Partner test used an isolated USB bundle with a fixture order. The separate Rider handset run produced no verified completion before the phone disconnected.

## Physical Rider follow-up

[Android Rider evidence](P4_RIDER_DEVICE.md) supersedes the previous disconnected-device entry. Physical fixture sign-in, claim eligibility, claim, acceptance, pickup gating and Out for delivery passed. On 18 December the unlocked device passed confirmation, Delivered status, return to the claim queue and fixture API status verification. See [run markers](evidence/P4-rider-android.json). The full Direct checkout and settlement flow remains open. Keep P4 acceptance open. No Git publication or P5.

## P4 follow-up · WA-09, WA-11, WA-12, WA-13 and WA-15

[Payment regression](P4_PAYMENT_VERIFICATION.md) supersedes the earlier skipped gateway case. The shared gateway concurrency fix and expanded persistence checks passed 6/6 including Chrome and Mobile API, zero skips. Earlier suite counts overlap. Three USB test APKs matched their installed SHA-256 hashes and cold-launched with embedded JavaScript. Customer reached the pincode screen, Partner reached the dashboard and Rider reached sign-in. The phone received HTTP 200 from the local backend through USB. These are startup checks. The separate Rider fixture completed delivery. Full native checkout, cross-device notification lifecycle and one linked Direct order through financial reporting remain open. P4 acceptance pending. P5 and P6 have not started.
## 18 December · WA-12, WA-13, WA-15 and WA-16

[Android and settlement evidence](P4_ANDROID_FOLLOWUP.md) supersedes the earlier device and migration status. Customer reached native ₹91 review and removed the test item. Owner confirmed the custom Partner alarm on a synthetic v2 background push. The isolated device and server tests remain separate. Partner npm test passed 49/49, chef push messages 6/6 and cross-app alarm checks 6/6. Both typechecks passed. Hybrid reconciliation and rollback passed. Approved SQL 07 and 08 completed locally only, after disposable validation. The owner selected latest support question and event metadata only. No full transcript. Outstanding checks include one linked Direct journey through settlement, integrated native registration and paid-order foreground handling, cross-device resolution and customer cancellation. P4 is open and remains uncommitted. P5 NO-GO.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.
