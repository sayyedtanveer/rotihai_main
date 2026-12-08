# O3 GST engine

**Status: implemented for controlled evaluation. Production tax activation is BLOCKED.**

Finance records immutable canonical versions per supply key with effective half-open date range, HSN/SAC, legal category and basis, issuer, supplier, person liable, section 9(5), ITC, IRN applicability, discount treatment and inclusive/exclusive rate. Only explicitly named approvers can approve another operator's version. PostgreSQL guards concurrent effective overlap. The invoice prepares documentation from approved facts and the order's actual saved supplier/charges. There is no category-wide default. Inclusive/exclusive calculation uses the existing integer paise prototype. Wallet remains tender. Saved bonus credits requiring a tax policy and changed-charge results enter a Finance exception.

The current order preparation accepts separately classified saved items and separately charged delivery/platform fees when they share an issuer. Mixed issuers, unresolved facts, missing approved rules and required IRN stay blocked. The date basis currently requires the saved delivery event for customer invoices. Refund allocation reuses the original invoice basis and applies only to successful, order-scoped saved gateway refund evidence.

No tax rates are seeded or applied to checkout. Finance/CA approval must settle actual supplies, statutory time and place of supply, GST issuers, coupons and wallet refunds, taxable value, own-account versus marketplace service and export/reporting policy. [Existing legal source register](INDIA_GST_CLASSIFICATION_AND_COMPLIANCE.md)
