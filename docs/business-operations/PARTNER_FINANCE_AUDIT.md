# Partner finance audit before implementation

Baseline QA 3a173c2. Static inspection of migrations and code only. No database introspection. Implemented below means a call path exists, not that a deployed database or legal treatment has been verified. The brief's Partner clarification supersedes its hotel terminology.

| Surface | Existing evidence | Assessment and smallest change |
|---|---|---|
| Finance navigation and GST Overview | AdminBusinessFinance groups 14 links, overview repeats GET tax-rules (last 100) | UI-only overview of rules, not portfolio totals. Add persisted aggregates and Partner search here. |
| Bill Preview | GstBillingWorkspace → POST checkout-preview → billing.calculateQuote | Implemented for one kitchen and simple products. Fixed QA sample is UI-only. Variants, complex discounts and multi-supplier allocation are gaps. |
| Official Updates | businessGstOfficialSources and 22 | Monitoring exists. Source changes are not legal approval. |
| Tax Rules | financeTemplates, FinanceForm, businessGstRegistry, financeWorkspace, 08/26 | Implemented drafts, official URLs, evidence, reviews, withdrawal, version exclusion and dated approval. Missing reusable applicability, independent Partner link, reporting party and statutory decision. Open-ended approved versions cannot be silently shortened. |
| Customer invoices | businessInvoiceRoutes, businessInvoiceModel, businessTaggedInvoicePdf, 09/14 | Issuer GSTIN grouping, locked series, PDF and owner/paid guest access implemented. Frozen lines preferred. Missing safe cancellation and some mixed treatments. Require review for unsupported types. |
| Partner commission invoices | commercial-adjustment and Partner PDF routes | Separate document, evidence and recipient. Not a measure of margin. Registered recipient assumptions limit coverage. |
| Credit/debit notes | credit-note and commercial-adjustment | Verified refund and original linkage, independent issue. No blanket void authority. |
| Invoice and GST reporting exceptions | business_finance_exceptions, invoice preparation, approval conflict | Partial incident queues. No return filing or failed/cancelled document ledger. |
| Partner statements | businessSettlementRoutes, 10/12 | Legacy payout and hybrid vendor earned liability, frozen sources and review. Missing universal itemised commission and statutory breakdown. |
| Rider statements | same, hybrid_rider and subscription_rider | Implemented separate earned sources. No general incentive/deduction agreement. Do not invent deductions. |
| Payout runs, reconciliation exceptions, payment history | run membership, approvals and settlement events | Grouping and manual payment evidence, no automatic transfer. Paid state differs from gateway receipt. Reuse businessOperationsDashboard rollups. |
| Onboarding | shared/schema chef_type home/restaurant, onboardingFields, businessReadiness, businessOnboardingPolicy, 02/16/18/23 | Both have legal identity, business profile, addresses, tax_profile, FSSAI, signed terms, decision fingerprint and activation. Tax step partly verified but disconnected from pricing. No separate Rider tax profile needed. |
| Access and audit | shared/adminCapabilities, businessFinanceAccess, 08–12 and 26 | Named view/prepare/approve/execute plus legacy grants, no-store, immutable review and issue history. No cancellation privilege. Review raw facts before widening read access. |
| Payment, checkout and settlement | billing, businessCheckoutTax, businessGstCalculation, services/orderGateway, shared/checkoutTaxSchema | Quote revalidation, paise rounding, saved bill, gateway receipt/refund and separate payables. A single chefId scopes a quote. No approved checkout rules preserves legacy pricing. After first approval incomplete coverage blocks orders. Do not attach tax by name or silently change historical totals. |

## Design and acceptance sequence

1. Version a reusable classification in existing GST facts. Preserve independent publication. Only an explicit Partner application may participate in checkout. Keep six templates (food, delivery, packaging via existing supplies, commission, adjustment, other). Neither partner type implies a rate.
2. Derive PartnerTaxProfile from the reviewed encrypted submission revisions. Use legal name, signatory, constitution, trade name, business and pickup addresses, registration status, GSTIN when registered, type, validity, evidence and FSSAI. Draft, submission, review, approval, activation and suspension stay in the existing case. Expiry is evaluated on the supply day. No automatic legacy backfill.
3. Record supplier, issuer, liable party, reporter, payee and TCS decision separately. Partner, platform and operator are reviewed roles. Section 9(5) requires reviewed responsibility. Block unsupported documents and unimplemented withholding.
4. Pin approved parent and profile revision to each scoped rule. Revalidate at approval and quote. Preserve frozen lines, avoid volatile timestamps in quote equality.
5. Preserve one-Partner orders and existing issuer split. A future multi-Partner order needs reviewed fee, discount, refund, tender and rounding allocation before accepting mixed carts.
6–8. Extend existing overview, onboarding and templates. Use persisted financial facts only. Do not infer net revenue or payable tax from gross totals. Preserve statement source controls.
9–11. Reuse JSONB and existing checks. Provide manual verification, permission checks and regression evidence. No automated DB connections. Delay hosted acceptance until authorized manual setup.

## Policy decisions

Obtain professional approval for each constitution, registration class, supply, location, source, rate, issuer, ITC, reporting, IRN, TCS, discount and effective period. Require approved exception authority, closure of indefinite rules, correction vs cancellation policy, multi-Partner allocation and incentive contracts before enabling those operations. No automatic legal defaults.
