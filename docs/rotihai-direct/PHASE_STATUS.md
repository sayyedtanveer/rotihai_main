# Direct phase status

|Phase|Current checkpoint|
|---|---|
|P0|Delivered on QA at 346d828.|
|P1|Local mock runtime verified on isolated codex/rotihai-direct-p1. 58 tests passed across two runs. Both builds and TypeScript passed. Owner accepted the mock foundation and authorized a P1 checkpoint push.|
|P2|Authorized on a separate branch after remote P1 checkpoint verification.|
|P3–P7|Not started.|

See [acceptance](P1_ACCEPTANCE_REPORT.md) and [evidence](P1_RUNTIME_TEST_EVIDENCE.md) for exact limits. Direct is off locally. No QA merge, deployment, P2 migration execution or P3 authorized.

## P2 development checkpoint

P1 approved and published at 3d6c71b39b21a19755d62be32fe10b17204d790b. Local codex/rotihai-direct-p2 starts there. [P2 implementation](P2_IMPLEMENTATION_REPORT.md) is under verification. Manual local 03 and 04 confirmation, real two-hotel tests, browser regression and owner acceptance remain open. No P2 publication or QA merge. P3 blocked.

## P2 local acceptance result

[Acceptance](P2_ACCEPTANCE_REPORT.md) and [runtime evidence](P2_RUNTIME_TEST_EVIDENCE.md) supersede installation and runtime items above for P2 sections 4–19. Guest preview passed for both hotels, 180 offline and one PostgreSQL regression passed. Account address book and history remain deferred.

## Current gate · P3

P2 formally approved and published at 3c559f7ddee85dda2e8c6b5fb50af29479b2be71. Local codex/rotihai-direct-p3 is based on that verified SHA. [P3 changes](P3_IMPLEMENTATION_REPORT.md) remain uncommitted. [Verification](P3_VERIFICATION_REPORT.md) records mock evidence only. Owner directed COD blocked. Pending manual schema approval, compatible mock payment profile, existing alarm regression, native UI and actual end-to-end acceptance. No P4, deployment or QA merge.

## P3 remediation · approval required

P3 remains unaccepted. Profile is a proposal only. Reviewed SQL has not been executed. Rerun 311 passed, one existing Partner alarm failure and one isolated gateway integration skipped. No P3 runtime acceptance. [Decision and blockers](P3_ACCEPTANCE_REPORT.md). COD deferred, P4 NO-GO.

## Current P3 closure • supersedes earlier approval requests

The local schema upgrade and synthetic payment profile are approved and verified in the local run. Read [acceptance](P3_ACCEPTANCE_REPORT.md), [runtime](P3_RUNTIME_TEST_EVIDENCE.md) and [the remaining plan](MASTER_REMAINING_IMPLEMENTATION_PLAN.md). No automatic Git or phase promotion. P4 blocked until P3 acceptance and authorization. P5 awaits P4, P6 awaits P5. After P6 assess non-AI readiness and stop. P7 remains deferred.

## End of closure run

Local app and synthetic test runner stopped. Direct switch OFF. Verified release to A only, successful B refund, cancellation, expired checkout, payment timeout and late payment hold. Read [P3 acceptance](P3_ACCEPTANCE_REPORT.md) before further work. Gate pending, no P3 publication and no P4 branch.

## Partner sound follow-up

The approved 1.20 s notification asset passes the unchanged contract. P3 rerun 374 pass, zero failure, one unavailable gateway fixture. Partner suites 67 pass. Supplementary temporary-table rollback and replay passed. No attached Android device. See [final acceptance](P3_ACCEPTANCE_REPORT.md) for remaining limitations. Owner acceptance pending. P4 remains blocked.

## P3 owner decision

Owner accepted P3 with the recorded verification limitations and authorized checkpoint publication followed by P4 on a separate branch after remote SHA verification. This supersedes prior pending gate decisions. Outstanding device and provider checks remain open. COD stays blocked. P7 remains on hold.

## P4 started from verified P3 f68a91b

[Inventory and inbox](P4_IMPLEMENTATION_REPORT.md) · [Checks](P4_VERIFICATION_REPORT.md) · [Runtime](P4_RUNTIME_TEST_EVIDENCE.md) · [Security](P4_SECURITY_REVIEW.md) · [Open gate](P4_ACCEPTANCE_REPORT.md). No P4 commit or merge.

## P4 support update

Partner main checkpoint 92fff5d verified. Partner Web latest-message unread handling and local connection restrictions added on P4. Authenticated runtime, device validation and remaining operational gates open.

## P4 verification gate • 18 December 2026

[Acceptance decision](P4_ACCEPTANCE_REPORT.md) remains open. 2,604 automated tests passed, zero failed, one isolated fixture skipped. Verified P3 base f68a91b. Only local hybrid migration 09 applied with explicit approval. No P4 commit or push, no P5, P7 deferred. Resume with handset evidence and a single fully linked order, including the remaining payment fixture and financial checkpoints.

## Physical Rider follow-up

[Android Rider evidence](P4_RIDER_DEVICE.md) supersedes the previous disconnected-device entry. Physical fixture sign-in, claim eligibility, claim, acceptance, pickup gating and Out for delivery passed. On 18 December the unlocked device passed confirmation, Delivered status, return to the claim queue and fixture API status verification. See [run markers](evidence/P4-rider-android.json). The full Direct checkout and settlement flow remains open. Keep P4 acceptance open. No Git publication or P5.

## P4 follow-up · WA-09, WA-11, WA-12, WA-13 and WA-15

[Payment regression](P4_PAYMENT_VERIFICATION.md) supersedes the earlier skipped gateway case. The shared gateway concurrency fix and expanded persistence checks passed 6/6 including Chrome and Mobile API, zero skips. Earlier suite counts overlap. Three USB test APKs matched their installed SHA-256 hashes and cold-launched with embedded JavaScript. Customer reached the pincode screen, Partner reached the dashboard and Rider reached sign-in. The phone received HTTP 200 from the local backend through USB. These are startup checks. The separate Rider fixture completed delivery. Full native checkout, cross-device notification lifecycle and one linked Direct order through financial reporting remain open. P4 acceptance pending. P5 and P6 have not started.
## 18 December · WA-12, WA-13, WA-15 and WA-16

[Android and settlement evidence](P4_ANDROID_FOLLOWUP.md) supersedes the earlier device and migration status. Customer reached native ₹91 review and removed the test item. Owner confirmed the custom Partner alarm on a synthetic v2 background push. The isolated device and server tests remain separate. Partner npm test passed 49/49, chef push messages 6/6 and cross-app alarm checks 6/6. Both typechecks passed. Hybrid reconciliation and rollback passed. Approved SQL 07 and 08 completed locally only, after disposable validation. The owner selected latest support question and event metadata only. No full transcript. Outstanding checks include one linked Direct journey through settlement, integrated native registration and paid-order foreground handling, cross-device resolution and customer cancellation. P4 is open and remains uncommitted. P5 NO-GO.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.

## P4 owner decision

Local P4 accepted with documented limitations. Owner authorized P4 feature branch publication and P5 development from the verified backend checkpoint. No live pilot, QA merge or production release. P7 deferred.

## P5 started on verified P4 a14ee59

[QA pilot preparation](P5_PILOT.md) covers initial WA-01–03 and WA-21–22 work. Offline signed routing and receipt parsing passed. Actual provider, hotel pilot and acceptance pending. P7 on hold.

## P5 · Meta QA adapter

P5 development on codex/rotihai-direct-p5. Local tests 121 passed, one opt-in DB test skipped. Hosted QA, live Meta and pilot UAT pending. P6 NO-GO. P7 held.

[Verification and open gates](P5_VERIFICATION.md)

## P5 QA mock correction

Local checks on isolated P5 base 2987dd6 passed including a signed loopback webhook and mock delivery with live notifications disabled. The linked PostgreSQL rollback run reached a single ₹259 payment and ₹160 hotel settlement. Hosted activation and hosted hotel E2E require separate evidence. No P6 code or schema included.

## Isolated QA rehearsal

P5-based QA only. Run from Direct with the Hotel A draft. Signed mock handler, two-thali checkout, duplicate receipt rejection and both settlement balances covered. Evidence is a simulation. Actual onboarding approval, external messaging, approved gateway and database settlement require separate verification. P6 excluded.

## P6 local integration

Owner authorized P5 publication and parallel P6 development. Remote QA and P5 at 2987dd6. QA recovered after redeployment. Health and readiness 200, Admin connections 401 without login, webhook gated 503. P6 local rollback E2E passed. 166 tests passed across Direct, QA policy and finance suites and one opt-in PostgreSQL test skipped. Both builds and TypeScript passed. Formal acceptance pending. Production NO-GO. P7 deferred.

[Evidence and remaining gates](P6_READINESS.md)
P6 follow-up on isolated OTP branch. Server build, 22 OTP tests and 54 Direct tests passed with simulated provider responses. Live activation NO-GO pending portfolio access (3441067), App Review and controlled end-to-end verification. See META_WHATSAPP_SETUP.md.

## P6 · parallel development and branch publication authorized

The owner authorized P6 development and a branch checkpoint while Meta approval is pending. The companion Customer App uses the same feature branch name. Read [implementation](P6_IMPLEMENTATION_REPORT.md), [verification](P6_VERIFICATION_REPORT.md), [runtime evidence](P6_RUNTIME_TEST_EVIDENCE.md), [security review](P6_SECURITY_REVIEW.md) and [acceptance](P6_ACCEPTANCE_REPORT.md). These supersede earlier P6 installation and regression notes for this work. Formal acceptance, QA promotion, live onboarding, billing and production remain separate. P7 remains deferred.

## P6 QA integration

Owner approved QA promotion and mock verification only. Combined P6 9892bdc with QA 491ce3e including the existing mock gate and Hotel A rehearsal. Customer client reference d4b3ed3. The merged local PostgreSQL rollback run verified payment retry, invoice, settlement, metering and balanced fees. See [QA steps](../deployment/ROTIHAI_QA_ENVIRONMENT.md#p6-promotion-to-qa). Deployment and hosted results require independent confirmation. No automatic migrations, production release or P7.

## Direct India QA preview
Owner selected ₹5 per completed order plus Meta cost for QA simulation. The Admin preset uses 500 paise per extra order, no allowance or base and zero flat message fee. Estimate only delivered billable India templates separately with the [Meta INR list](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) effective 1 October 2026. Utility outside the service window and domestic authentication cost ₹0.115 each, marketing ₹0.8631 and international authentication ₹2.4971 where applicable. Manual estimate excludes discounts and tax. No automatic cost import, fee posting or changes to checkout or hotel settlement. A saved plan requires an eligible connection and future month.

## Direct India QA billing

P6 QA billing extension. Local rollback verified default assignment, duplicate protection, hotel isolation and invoice preview. Hosted verification and native device acceptance tracked separately. Live tax posting remains blocked. P7 deferred.

## Guided hotel setup in QA

Admin opens RotiHai Direct → Onboard hotel. Choose a verified hotel or start an application. Confirm eligibility, enable a mock connection and save menu settings. Review delivery and billing manually, run the Hotel A practice order and review readiness. Draft position is tab-local. The sample never certifies another hotel. Partner opens More → WhatsApp Business. POST /api/partner/whatsapp/commerce/enroll creates a pending mock connection only for an authenticated eligible hotel in QA mock mode. Admin approval is still required. Pilot verification and QR download use the Partner web dashboard. Only Admin can resume orders. No migration or production release.

### Existing-kitchen Meta QA pilot

Hosted QA can explicitly authorize one existing kitchen ID via DIRECT_META_APPROVED_QA_KITCHEN. The ID must match its DIRECT_META_ROUTES entry, which must supply the Meta test sender display number. Existing synthetic routes still work. Admin and Partner can see the provider and configured number. Admin can also see the last persisted inbound webhook. Pausing and resuming retains the binding and history.

Hosted verification is pending. Confirm the approved sender and recipient, ensure the old mock connection is paused before activating the Meta mapping, and verify the sandbox checkout provider before taking an order. Production requires separately authorized partner-owned Meta assets and the appropriate Embedded Signup or Coexistence flow.

### Shared Meta QA sender routing

Local change adds one sender with up to five approved testers, each assigned to an eligible Partner in Admin. See the shared-sender section of P5_PILOT and reviewed migration 13 plus verification 14. No hosted schema write, Meta connection, conversation, or Partner order evidence yet. Hosted Direct COD remains unsupported.


RH-167 · Direct quick cart (QA) — P2 journey refinement. Existing product master, signed routing, session expiry, address confirmation and authoritative quote remain in place. No migrations. Quick replies set absolute quantities for currently listed codes only. Photos via item details. Native catalog, Flows and account address linking remain unverified. Two products took 4 vs 10 customer inputs locally with six QA menu rows. Live Meta validation pending. Rollback by reverting the patch. Older sessions can reopen Browse menu.


RH-167 · Native commerce QA pilot — OFF. Local backend and Partner typechecks, QA web and server builds passed. 113 backend tests passed, one existing local-write test skipped. Partner 53 passed. Disposable PostgreSQL 17 checked SQL 15/16 (RLS true, zero invalid bindings), concurrent claims, retry, readback, price and availability against a simulated Graph adapter. Test WABA Catalogue disabled in Manager. No hosted SQL, product edits, payment or live cart test. See [review and rollout checklist](NATIVE_COMMERCE_QA.md).

RH-167 follow-up — Guided shared QA chat and read-only catalog checks tested locally. Native rollout held for asset isolation, credentials, SQL, eligible menu and real mobile tests. See NATIVE_COMMERCE_QA.md.

## RH-167 shared QA conversational cart
Native rollout remains on hold. For a staffed, open QA kitchen with at most six short menu rows, send Hi, then 10 Gehu Roti (Plain), 2 Gehu Roti (with Oil) in one message. Verify 10 and 2, then edit a quantity, remove a line, and continue shopping. Choose Delivery address, enter flat, building, street, area, city and PIN in one message, then share a QA pin. Review the fresh bill before Confirm total. No payment, order or release acceptance. Only the current scoped session may offer its address for confirmation. No account lookup.
Local comparison on six QA menu rows with a quote fixture, 100 iterations per version. Before 0c6b520 required four actions plus four messages including the pin. Guided chat requires two actions plus four messages. Measure actual mobile time from sending Hi to receiving the final acknowledgement, separately from local code execution. Record the number of messages and taps, including list navigation, and the slowest reply. Native catalog, production, OTP and payment settings unchanged. Rollback by reverting the change and requesting a fresh Hi.

## RH-167 shared QA web entry
Shared QA sender defaults to Web menu. In Admin Direct, expand Welcome, hours & support on the active connection, select Order food opens, save and send Hi again. Choose WhatsApp chat to restore guided chat. The two carts are independent. Web tracking opens authenticated My Orders. No customer binding, automatic web order messages or new payment paths. No SQL or Meta catalogue rollout.
Local mobile viewport with public QA menu data verified the kitchen route, mixed cart, removal, return to menu, closed kitchen and invalid link. Hosted WhatsApp, device authentication, payment and order evidence pending.

## RH-167 partner storefront
QA-only /order/{chefId}/{name-label} reuses Home and checkout. ID is stable, the name label is decorative and older links continue resolving. Copy public web menu link from Direct commerce settings. Guest or signed-in browsing always relies on the existing browser session. WhatsApp adds an encrypted fragment bound to that kitchen and live conversation. Ten-minute proof is consumed once under a conversation row lock. New links supersede old proofs. It authorizes no login, address, phone disclosure or order. Unavailable proof falls back to public ordering. Keep chat mode available for rollback. No schema or DNS change. End-to-end acceptance requires actual tester orders and receipts.

## RH-167 QA reply latency
Keep the six-second recipient slot and 250 ms kitchen guard. The worker wakes after a committed webhook and now also at a deferred delivery deadline. A PostgreSQL claim rechecks timing and authorization on every attempt. Normal polling remains a recovery path. Shared QA drains chat before housekeeping. No catalog rollout, schema, OTP, pricing or production configuration change.
Measure on 5103 only after QA revision verification. Match a single inbound_committed and delivery_receipt by correlation for an isolated exchange. Subtract inboundAt from deliveredAt for an approximate interval in ms, with Meta timestamps rounded to seconds. Exclude batches, missing receipts and ambiguous matches. providerMs measures HTTP response, not phone arrival. Use a phone recording to validate 1–2 seconds on eligible requests. Measure rapid follow-ups separately. Revert the PR to roll back.
