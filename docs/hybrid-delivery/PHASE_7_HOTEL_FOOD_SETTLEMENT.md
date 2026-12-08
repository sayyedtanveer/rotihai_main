# Phase 7 managed hotel food settlement

The existing [private quote basis](../../server/hybridDeliveryPolicyResolver.ts) resolves the agreed selected-variant or product cost multiplied by saved quantity. The execution snapshot freezes the aggregate. An available amount becomes earned at authorized hotel or rider completion. Managed orders without a verified basis remain in review. Historical Phase 4 completed orders use the same frozen snapshot and existing paid delivery attribution. Customer and legacy records receive no backfill.

| Case | Food | Hotel delivery | Rider | Reconciliation |
| --- | ---: | ---: | ---: | --- |
| Hotel self-delivers under the minimum | ₹180 | ₹25 | ₹0 | Hotel is owed ₹205. A verified bank entry can allocate ₹180 food and ₹25 delivery in one atomic event. |
| Hotel food with platform rider | ₹180 | ₹0 | ₹22 | Hotel is owed ₹180 and rider is owed ₹22 separately. |
| Old delivery-only settlement | ₹180 | ₹25 paid | ₹0 | ₹180 remains outstanding. No second delivery payment is allowed. |
| Cancelled before acceptance | ₹0 | ₹0 | ₹0 | No earned food or delivery liability. |
| Cancelled after acceptance | Review | ₹0 unless previously earned under a closed delivery | ₹0 | Super Admin records the contract-approved food amount once, capped by the saved agreement. |
| Refund or correction after completion | Separate food reversal | Existing delivery reversal | Existing rider reversal | Original bill remains. Paid history remains visible, with recovery required if paid exceeds effective earned. |

The [existing reconciliation endpoint](../../server/hybridDeliveryRoutes.ts) accepts current revision, stable operation ID and the command. `record_vendor_paid` uses a reviewed `bank:` reference and explicit food/delivery paise allocations. `review_cancelled_food` records the verified contractual amount with reason. `record_refund` retains delivery-only compatibility and accepts optional `foodRefundPaise` and `reverseFoodPaise`. Food refund validation is bounded by the saved net food charge and recorded tender, and a gateway reference must cover the combined refund. Missing saved billing detail cannot authorize new food refunds. The ordinary rider `record_paid` command still uses the earned delivery entitlement and preserves prior payments.

Settlement is separate from delivery completion. It stays outstanding, review-required or recovery-required as appropriate. Item adjustment evidence is recorded as an authorized whole-paise reversal against the saved aggregate. The app provides no payout transfer or bank recovery automation. Verify offline contract documentation before using a manual reference. [Admin view](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) · [Settlement tests](../../tests/phase7-settlement.test.cjs)
