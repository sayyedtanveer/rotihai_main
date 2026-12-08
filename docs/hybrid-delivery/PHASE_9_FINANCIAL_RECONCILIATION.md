# Phase 9 financial reconciliation

**Local financial checks · PASS. Real reconciliation · BLOCKED.** Preserve the saved sell subtotal, fees, discounts, wallet tender, external payable and payment state. Read vendor food from the pinned selected-item/variant agreement and delivery obligations from the current execution. Gateway fees and applicable taxes must come from actual finance/provider records. Gross contribution excludes costs and is not net profit. [Phase 7 accounting](PHASE_7_FINANCIAL_CLOSURE.md)

| Outcome | Expected accounting |
| --- | --- |
| A. ₹200 customer food + ₹30 delivery, ₹180 hotel food + ₹25 delivery | ₹205 hotel payable, ₹25 gross contribution before costs and taxes |
| B. ₹220 agreed food meets ₹200 minimum | ₹220 food payable, ₹0 hotel delivery, independent ₹30 customer delivery charge |
| C. Covered prepaid drop | ₹0 incremental collection, ₹22 rider obligation once against approved funding |
| Below/above minimum platform fallback | Vendor food remains separate. Only the authorized completing rider earns the pinned amount. Shortfall needs approved sponsor and cap. |
| Home Chef | Platform rider only. Legacy payout path remains for existing unmarked orders. |
| Cancellation, failed or disputed delivery | No completion earning on an incomplete delivery. Accepted hotel food cancellation requires evidence and reviewed contractual amount. |
| Reassignment and duplicate completion | Superseded rider cannot earn. Retry does not post another earnings obligation. |
| Partial and full refund | Reconciled separately against saved bill and verified references. Reversal caps remain and previously paid recovery stays visible. |

Phase 8–12 review found a tender cap asymmetry. Previously, a delivery-only refund could bypass the aggregate tender check after a food refund. The existing engine now checks prior managed refund events for every allocation with valid saved tender. Gateway allocations use external payable and merchant allocations can include saved wallet tender. Recorded evidence and the component caps still apply. [Refund engine](../../server/hybridDeliveryEngine.ts) · [Refund regression](../../tests/hybrid-delivery-engine.test.cjs)

Actual provider evidence, tax/expense linkage and PostgreSQL uniqueness remain release items. [Full-bill fixtures](../../tests/phase6-financial.test.cjs) · [Hotel and subscription fixtures](../../tests/phase7-settlement.test.cjs)
