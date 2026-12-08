# Existing GST and billing audit

Read-only local check on 7 December 2026, using `rotihai.public` on port 5432. The backend is on `dev`. The Customer React Native checkout was carrying staged and unstaged changes on `main`. Its current source was copied to the separate `codex/gst-billing` worktree for this task. Partner React Native is also on `main`.

| Area | Baseline | Observed path and gap |
| --- | --- | --- |
| Cart catalog, categories and variants | WORKING | Catalog price, selected size, availability, quantity and offers come from server storage. Home Chef, Restaurant and Quick Bites merchandising categories do not establish GST classifications. |
| GST engine and effective dates | EXISTING | `businessGstCalculation.ts` resolves one approved half-open date interval and calculates tax and discounts in whole paise. `businessGstRegistry.ts` stores approved issuer, legal basis and HSN/SAC facts. |
| Local approved GST configuration | MISSING | Zero GST rules and approvals. Local catalog and chef tables have no HSN/SAC/GSTIN assignment columns. Onboarding can collect restricted tax evidence but does not authorize a checkout rate. |
| Quote and delivery | PARTIAL | `POST /api/checkout/quote` prices server-validated products and variants, distance-based delivery, platform fees, promotions, coupons and wallet tender. Existing checkout did not call the GST engine. Packaging has no approved separate checkout charge. |
| Checkout, payment and order snapshot | WORKING for saved price | `billing.ts` checks quote ownership and expiry, reprices under existing order locks and stores `billingSnapshot`. Gateway amounts use saved payable paise. Guest payment proof and private Hotel pricing have their own access boundaries. |
| Subscriptions and prepaid drops | PARTIAL | Separate subscription pricing/final amount and Rider/Hotel settlement paths use prepaid and delivery-drop policies. No approved GST allocation across these supplies was configured. |
| Invoice and credit note | PARTIAL | Finance prepares reconciled paid orders, freezes issuer-specific lines in invoices and uses maker-checker numbering, PDF artifacts and successful gateway refund evidence. Older orders require independently reviewed classifications. |
| Customer Web | PARTIAL | Existing Cart/Checkout and tracking have pricing summaries. Tracking can list/download issued invoices for the order owner or guest proof. |
| Customer React Native | PARTIAL | Cart and checkout consume quote hooks. Tracking has saved order presentation and an authenticated tax-document component. Statutory GST has no shared quote display baseline. |
| Partner finance and settlement | PARTIAL | Partner Web finance read and Hotel/commission workflows are separate from public customer billing. Native Partner has Hotel agreement/settlement surfaces, but no dedicated GST document view identified in the initial source audit. |
| Governance | EXISTING | Finance permissions, separate approval, immutable SQL tables, issue flags, and reconciliation exceptions exist. No automatic production rollout is authorized. |

93 stored quotes, 81 products and 19 kitchens existed at inspection. The traced one-item delivered order had a linked quote, saved payable and order total of 17,500 paise, and order payment status `confirmed`. It had no matching confirmed ledger receipt, issued invoice, successful gateway refund or settlement source. Global counts for those finance tables were zero. The real local dataset cannot establish an invoice-to-refund pass for that order. Existing customer and finance history was read only.
