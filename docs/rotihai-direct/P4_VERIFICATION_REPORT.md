# P4 opening regression

Node test runner with tsx including tests/direct-inbox.test.ts and the selected P3 compatibility suites passed 371 of 372. The isolated guest/mobile payment fixture was disabled and skipped. Separate tests/order-alarm.test.cjs passed 6 of 6. Total 377 passed, 0 failed, 1 skipped. TypeScript no-emit and server and client builds exited 0. The new SQL projection needs authenticated runtime coverage.

## Latest support increment

Partner main checkpoint passed all 67 tests, typecheck and offline Expo Android export. No APK or physical-device acceptance. Backend selected regression including five inbox tests passed 373 with zero failures and one disabled payment fixture. TypeScript and both builds passed. Earlier test totals overlap and should be counted separately.

## Final regression run

|Suite|Pass|Fail|Skipped|
|---|---:|---:|---:|
|Selected backend, website, fiscal, inbox and PostgreSQL race suites|449|0|1|
|Separate cross-repository alarm suite|6|0|0|
|Customer App|2053|0|0|
|Partner App|67|0|0|
|Rider App|29|0|0|
|Total test-runner results|2604|0|1|

Earlier counts overlap. These are automated test results, separate from E2E scenarios. Backend and all three app typechecks passed. Client and server builds passed. Android fixture bundles built. The isolated P4 database and browser harnesses passed separately.

The skipped order-gateway.test.ts case needs a dedicated seeded 127.0.0.1:55497/postgres Web guest and verified Mobile gateway fixture. Never point it at rotihai on 5432. The Android and Web tax adapter comparison passed after resolving the real Customer checkout. It is source-level parity only.

Initial pulls of the Customer tests reported missing apiBase and customerProduct doubles. The fulfillment test now uses the selected P4 route and isolates the product presentation helper. A timing-sensitive native capture test also failed on one parallel run. The full bounded-concurrency rerun passed. A browser retry assertion was stabilized by waiting for each actual handoff HTTP response.

## Physical Rider follow-up

[Android Rider evidence](P4_RIDER_DEVICE.md) supersedes the previous disconnected-device entry. Physical fixture sign-in, claim eligibility, claim, acceptance, pickup gating and Out for delivery passed. On 18 December the unlocked device passed confirmation, Delivered status, return to the claim queue and fixture API status verification. See [run markers](evidence/P4-rider-android.json). The full Direct checkout and settlement flow remains open. Keep P4 acceptance open. No Git publication or P5.

## P4 follow-up · WA-09, WA-11, WA-12, WA-13 and WA-15

[Payment regression](P4_PAYMENT_VERIFICATION.md) supersedes the earlier skipped gateway case. The shared gateway concurrency fix and expanded persistence checks passed 6/6 including Chrome and Mobile API, zero skips. Earlier suite counts overlap. Three USB test APKs matched their installed SHA-256 hashes and cold-launched with embedded JavaScript. Customer reached the pincode screen, Partner reached the dashboard and Rider reached sign-in. The phone received HTTP 200 from the local backend through USB. These are startup checks. The separate Rider fixture completed delivery. Full native checkout, cross-device notification lifecycle and one linked Direct order through financial reporting remain open. P4 acceptance pending. P5 and P6 have not started.
## 18 December · WA-12, WA-13, WA-15 and WA-16

[Android and settlement evidence](P4_ANDROID_FOLLOWUP.md) supersedes the earlier device and migration status. Customer reached native ₹91 review and removed the test item. Owner confirmed the custom Partner alarm on a synthetic v2 background push. The isolated device and server tests remain separate. Partner npm test passed 49/49, chef push messages 6/6 and cross-app alarm checks 6/6. Both typechecks passed. Hybrid reconciliation and rollback passed. Approved SQL 07 and 08 completed locally only, after disposable validation. The owner selected latest support question and event metadata only. No full transcript. Outstanding checks include one linked Direct journey through settlement, integrated native registration and paid-order foreground handling, cross-device resolution and customer cancellation. P4 is open and remains uncommitted. P5 NO-GO.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.
