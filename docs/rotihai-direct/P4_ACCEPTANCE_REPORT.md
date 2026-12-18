# P4 final local acceptance report · 18 December 2026

**Linked local E2E passed. Owner approved local P4. P5 development authorized.** Branch codex/rotihai-direct-p4 based on f68a91b4a5470d468f9c202b9f7f79b2a4952ebb. Partner checkpoint 8c662043b11c84b172b4f6d02d4f11a5e94a5534 verified. Customer test edits depend on unrelated staged work and remain local. Screenshots retained locally. P7 deferred.

## One order from Hi to settlement

[Settlement transcript](evidence/P4-final-settlement.txt) · [Android repeat](evidence/P4-final-phone.txt) · [Runner](../../tests/direct-p4-linked.cjs)

1. Order 6bfcb618-30ba-4a34-8576-18088d489c5e used signed mock WhatsApp ingress, language, menu, category, product, variant, quantity two, cart, synthetic address, pin, validated quote and consent. Local OTP verified the customer. Replaying checkout retained one order.
2. Two ₹119 items plus ₹21 delivery produced ₹259 payable. No discount or wallet movement. Failed payment, retry and duplicate signed success produced one matched receipt. Kitchen access before Admin release returned 404. Hotel B acceptance returned 403. One new order event targeted Hotel A.
3. Hotel A accepted. Rider claimed, kitchen marked ready, Rider accepted, picked up and delivered. Customer tracking and mock delivery notice agreed. The existing standard delivery earnings endpoint showed one ₹10 earning. Rider bank disbursement was outside this test.
4. The payout report used ₹80 per unit from the synthetic hotel price. Statement 409eb16a-bce8-4235-9fdf-032e44b904d3 and batch 60232ce8-bea5-46b6-add7-ef8a2d2f500c reconciled to ₹160 paid using simulated bank evidence and distinct authorized actors. Duplicate statement and premature reconciliation returned 409. Self-approval returned 403. Replay and report refresh retained one payout.
5. Test invoice TACAB/26/000001 reconciled ₹244.47 taxable plus ₹7.26 CGST and ₹7.27 SGST. Repeat issue retained the invoice. The transcript records the 2,037-byte PDF digest. These fixture values do not establish live tax policy or platform margin.
6. Repeat order 85a7f1c0-8b9d-4e89-b300-7b94c28dcd9f used a temporary isolated Partner build on a physical Android phone. Login returned 200. The foreground banner changed from one to two orders after release and back to one after independent API acceptance. That order also reached paid reconciliation and invoice. Original APK restored and SHA-256 matched. Other actors used authenticated APIs. Two physical handsets and foreground audio were not verified together.

## Financial correction and controls

Opening the payout report on a rejected, refunded Direct order previously generated a ₹160 liability. The shared filter in server/storage.ts now requires delivered status, delivery timestamp and confirmed payment for WhatsApp orders in chef reporting, platform earnings and payout details. Other channels retain their existing selection. No historical rows were repaired. Refunds after an already settled delivery still need a separate reversal test.

Local A/B fixtures have zero hotel price. The positive run supplied ₹80 only inside the rollback transaction. [Missing cost](evidence/P4-final-missing-cost.txt) verified a delivered order generated no payout. Validate hotel costs before operational use. Never infer a hotel liability from the customer total.

## Master acceptance matrix

|Case|Result and scope|Remaining evidence|
|---|---|---|
|A Hotel|Agreement enforced. Approved hotel commitment blocked Rider claim. Evidence dispute held payment until Admin completion earned ₹25.|Separate self-delivery fixture.|
|B Rider|Hybrid offer restricted addresses to assignee. Pickup and delivery earned ₹22.|Separate hybrid fixture.|
|C Rejection|[Paid rejection](evidence/P4-final-reject.txt) reached full ₹259 mock refund, replay retained one record and no payout.|Refund initiation used the gateway service. Admin button excluded.|
|D Cancellation|[Owner cancellation](evidence/P4-final-cancel.txt) before payment passed without payout. Wrong user denied 403 and paid cancellation denied 400.|Native tracking cancellation screen.|
|E Retry|One confirmed receipt on the linked order after failure and replay.|Live gateway excluded.|
|F Competing claims|Two independent PostgreSQL sessions produced one claim and one 409.|Reduced schema on disposable cluster.|
|G Recovery|Pre-pickup reassignment passed. Post-pickup release denied. Admin cancellation voided entitlement and blocked stale completion.|Physical failed drop excluded.|
|H Handover|Edge and Partner API claim, read, reply and close passed with audit and automation pause.|Multi-device resume unverified.|
|I Retry|Transient mock failure retried once. Hindi projection deduplicated. STOP suppressed dispatch and START restored inbound support.|Live templates excluded.|
|J Isolation|Hotel B denied Hotel A session and rejection. Scoped Admin response omitted phone and address. Support role denied.|Concurrent physical accounts excluded.|
|K Regression|132 selected automated tests passed with zero skips. Backend TypeScript passed. Physical Partner banner passed. Separate native Rider fixture reached Delivered and Customer reached ₹91 review.|One continuous three-app UI journey and automatic device registration.|
|L Reconciliation|Same order through receipt, delivery, earnings, paid hotel statement, reconciliation and invoice passed twice.|No real transfers, nonzero wallet adjustment or live fiscal validation.|

Cases A and B describe earlier hybrid fixtures. The new linked order used standard Rider delivery. The separate hotel self-delivery and hybrid evidence remains valid within its fixture scope. Earlier controlled push tests covered background, terminated and foreground receipts. The owner heard the custom background kitchen alarm. Latest support question and event metadata only. COD stays blocked.

## Reproduction and decision

Use an idle loopback port 5002, disabled local Direct settings and the approved synthetic A/B fixtures in 127.0.0.1:5432/rotihai. From the backend worktree run the following command, substituting the local environment file path. Repeat separately with --reject, --cancel or --missing-cost appended.

    node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-file>

The runner uses a serializable transaction with savepoints, synthetic scoped roles and mock providers. All five transcripts confirm rollback. Orders are absent from the dashboard afterward. This test does not prove cross-process durability. The phone repeat required a separate temporary USB build. No real WhatsApp, bank or production traffic.

Owner accepted the local scope with these limitations and authorized publication and P5 development. This report supersedes older open linked-flow entries.

[Android](P4_ANDROID_FOLLOWUP.md) · [Rider](P4_RIDER_DEVICE.md) · [Payments](P4_PAYMENT_VERIFICATION.md) · [Runtime](P4_RUNTIME_TEST_EVIDENCE.md) · [Verification](P4_VERIFICATION_REPORT.md) · [Security](P4_SECURITY_REVIEW.md)
