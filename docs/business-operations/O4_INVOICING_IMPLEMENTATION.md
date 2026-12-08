# O4 Invoicing implementation

**Status: partially implemented and release BLOCKED.**

- Customer preparation requires a paid saved bill, matching confirmed payment receipt, an approved rule per relevant line, and reconciliation to the saved payable plus wallet tender. The issued snapshot is immutable. No historical bill is edited.
- Commission preparation records an independently issued document against saved payment, an approved commission rule, verified recipient details supplied by Finance, and a reviewed commercial source reference/digest. Debit notes link an original issued invoice from the same order and GSTIN. Production acceptance needs authoritative contract and debit-evidence review.
- Credit notes require a confirmed order-scoped gateway refund. Partial and cumulative credits stay within the original tax component balance. Other refund providers, separate-issuer orders and the statutory adjustment approval policy remain release gaps.
- Numbering uses a transactionally locked issuer/year/series counter and unique source key. Issue requires a separate named operator, an approved series, and an explicit development/test-only flag. An applicable IRN gate blocks issue pending genuine IRP integration.
- Customer Web exposes PDF download for an authorized owner or guest with the existing cryptographically verified payment proof. Legacy guests without durable proof require assisted support. Native Customer Mobile download is not added in this continuation. Finance only sees controlled views and downloads.
- The PDF is generated from the frozen snapshot. Unsupported non-ASCII issue text fails explicitly and needs approved Unicode font support before live release.

Tests cover allocations, PDF generation, uniqueness, immutable issuance and concurrent series allocation. [Final test results](BUSINESS_OPERATIONS_FINAL_TEST_RESULTS.md)
