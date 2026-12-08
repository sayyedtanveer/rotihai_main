# H7 · Hybrid Delivery workflow verification

Tested with synthetic data on a newly initialized disposable PostgreSQL 17.5 server bound to loopback, isolated from the existing databases. Applied the repository’s Hybrid and O1 schema and the new manual H1 migration. The backend used a temporary JWT signing key. Feature flags were injected only into test processes. The engine tests seeded quote/order payment state and exercised actual resolution, enrollment, mutation, and ledger reads. They did not charge a payment account.

| # | Scenario | Evidence |
|---|---|---|
| 1 | Unsigned Hotel | Persisted an independently authorized Platform Only alternative with `HYBRID_AGREEMENT_REQUIRED`. No managed hotel execution. Cross-account and unauthenticated requests were denied. |
| 2 | Signed and approved Hotel | Signed the actual current agreement on the authenticated API. Approval was initially blocked. After acceptance, readiness approval and resume, enrollment saved the agreement, acceptance and readiness IDs. |
| 3 | Material policy change | Effective version 2 increased the minimum to ₹230. The old digest was rejected for new terms, and new Hotel enrollment required a fresh signature and approval. |
| 4 | Old order | The existing order retained the frozen ₹200 minimum, old consent and payout, and could record its previously authorized commitment. |
| 5 | Below minimum | Hotel completed with verified proof and one ₹25 earning, against a ₹30 customer fee. |
| 6 | Above minimum | Hotel completed with verified proof and ₹0 extra, against a ₹30 customer fee. |
| 7 | Rider fallback | Partner’s request preserved accepted food, opened one managed offer and completed a funded ₹22 Rider delivery. |
| 8 | Home Chef | Persisted a platform-only order and no Hybrid execution. Existing legacy dispatch was covered by focused regression fixtures. |
| 9 | Claim race | Two Rider attempts on the same order had one winner and one 409. Stale assignment revision could not pick up. |
| 10 | Duplicate requests | Retried acceptance recorded one signature. An exact claim retry replayed the existing revision. Completion had one earning. |
| 11 | Suspended Hotel | Both new food acceptance and a new commitment following food acceptance returned 403. |
| 12 | Active pickup | An Admin-approved transfer worked before pickup. Transfer after pickup returned 409. Reviewed proof completed the original assignment. |
| 13 | Temporary pause | Open food stayed accepted. A new hotel commitment failed, and an eligible fallback could be opened. A newly enrolled paused order had no hotel compensation and retained the approved fallback. |
| 14 | Partner Web acceptance | Authenticated Chromium used the current Web app and the real agreement endpoints. The isolated profile adapter used the synthetic Partner identity. Acceptance persisted and Admin approval stayed separate. |
| 15 | Partner Mobile acceptance | **PASS on physical Samsung SM-A276B.** The installed Partner debug app loaded the current Android bundle over USB, signed in with the fixture identity, opened More → Delivery agreement, checked the terms and accepted. The real agreement endpoint persisted acceptance under the Partner actor. The handset displayed the accepted time and kept Admin readiness pending. |
| 16 | Admin current effective policy | Authenticated Admin API selected actual current revision and exposed separate latest draft and upcoming approval fields. Chromium displayed current effective version 2 and the action blockers. Admin published the contract and confirmed readiness after the Partner signed. |
| 17 | Readiness blockers | Verified unpublished, unsigned, ineligible approval and revised agreement cases on the actual Admin/Partner API. |
| 18 | Positive V2 fee | At ₹100/₹180/₹200/₹220/₹300/₹500/₹1,000 the server’s V2 rate was ₹30. V1 waived the fee from ₹200 in the same fixture. Web/Mobile checkout contracts use the same server quote fixture. |
| 19 | Covered subscription | Completed and retried one covered drop. The prepaid ₹500 stayed unchanged, remaining drops decremented once, and one ₹22 Rider earning persisted. |
| 20 | Reconciliation | Hotel ₹25 below, Hotel ₹0 above, and Rider ₹22 fallback were earned from saved snapshots. No external transfer. The persisted reconciliation matched ₹30 collected delivery, ₹25/₹0 Hotel and ₹22 Rider for the respective rows. |

## Regression runs

- Backend delivery, pricing, billing, evidence, and subscription tests · 114 passed, 0 failed, including the seven repaired engine fixtures and the suspension/pause regression.
- GST and business finance fixtures · 14 passed, 0 failed. Existing fixtures cover both inclusive and exclusive approved GST calculations.
- Partner Mobile · 28 passed, 0 failed. TypeScript passed.
- Customer Mobile · 102 targeted checkout/payment fixture tests passed.
- Rider Mobile · 29 synthetic API and native-notification fixture tests passed and TypeScript passed.
- Backend/Web and Partner Mobile TypeScript checks passed.
- Frontend · temporary Vite build succeeded. Authenticated Partner agreement and effective Admin readiness browser flow passed, including the two distinct persisted events.
- PostgreSQL · manual migration H1 applied successfully. Postflight confirmed expected indexes, constraints and triggers with zero reported violations.

## Unverified release work

Physical Partner agreement acceptance passed on the Samsung SM-A276B. The isolated development bundle used a separate session key and suppressed provider registration. It used the real agreement API and a synthetic sign-in adapter. The full cross-app Customer and Rider release-device workflow and provider push remain **unverified**. The synthetic tests prove ledger creation and replay protection. External payment, bank disbursement, release provider push and production GST setup require their own authorized checks before rollout.

Source [agreement endpoints](../../server/hybridDeliveryAgreementRoutes.ts) · [resolver](../../server/hybridDeliveryPolicyResolver.ts) · [engine](../../server/hybridDeliveryEngine.ts) · [repaired engine fixture](../../tests/hybrid-delivery-engine.test.cjs) · [covered subscription](../../server/subscriptionRiderSettlement.ts) · [manual migration](HYBRID_DELIVERY_MANUAL_SQL_CHANGES.md).
