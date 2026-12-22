# RotiHai GST policy validation

## Decision

Ready for review and a separately authorized QA preview. Keep enforcement disabled pending environment checks, real-device review and Finance decisions. No hosted writes, deployments, hosted migrations, commits or pushes were performed.

| Worktree | Branch | QA base |
| --- | --- | --- |
| gst-backend | codex/gst-policy-resolution | bb7fc3c |
| gst-policy-rotihai-user | codex/gst-policy-mobile | 4967b30 |
| gst-policy-RotiHaiMobileApp | codex/gst-policy-mobile | 4b353f9 |

## Implementation and use

| Phase | Before | Local implementation |
| --- | --- | --- |
| 0 | Existing QA code | Rechecked the billing, profile, approval and invoice paths. Baseline 117 passing tests. |
| 1 | Manual adoption | businessGstRegistry.ts validates automatic scope and company identity at preparation and independent approval. Existing immutable rules, approvals and capability checks remain. |
| 2 | Repeated menu selection | gstResolution.ts matches approved category, product or variant IDs, registration class, legal constitution, Partner type, state, supply and PIN. No policy rows are copied. |
| 3 | Untaxed legacy path | businessCheckoutTax.ts fails closed in enforce mode. Unscoped, future, expired, stale, contradictory or multiply matched decisions cannot authorize checkout. Scoped exceptions require explicit permission when a common policy also matches. |
| 4 | Incomplete fee estimate | billing.ts and CheckoutDialog.tsx retain the HTTP 409 estimate with pending fee names. Refresh is required. Free delivery and disabled fees need no charge classification. |
| 5 | Profile-only activation | businessReadiness.ts and partnerTaxProfile.ts evaluate reviewed pre-activation inputs in enforce mode. gstReadiness.ts checks menu, PINs, fee settings and policies. adminRoutes.ts returns a readiness indication on Admin product creation and edits. Existing active Partners remain active. |
| 6 | Invoice blockers were ambiguous | businessInvoiceRoutes.ts distinguishes unmatched wallet evidence and cross-day supply. Existing receipt, issued series, issuer, IRP, commission, credit-note and settlement checks are retained. |
| 7 | Technical default view | AdminBusinessFinance.tsx, FinanceForm.tsx and financeTemplates.ts use the existing Tax Rules screen and a focused dialog. PartnerFinanceOverview.tsx and partnerFinance.ts provide readiness, issue filtering and exports. No additional navigation. |
| 8 | Customer QA validator omitted exclusive GST | Customer billingQuote.ts, customerApi.ts and CheckoutScreen.tsx validate tax, show the server breakdown and handle pending estimates. The native disclosure and contract mirror shared code. Partner EarningsScreen.tsx and partnerApi.ts show issued commission references and totals separately from Partner earnings. |
| 9 | Existing SQL storage | Reused JSON facts, profile history, approvals and billing snapshots. No SQL migration or backfill. |

### Operator steps

1. Open GST & Bills → Tax Rules. Check the company record and authorized issuer identity.
2. Select Manage for a charge. Choose the scope and pricing. An approved existing scope can seed a new version. For a different population, choose Add a different scope. Do not overlap an existing effective version. An open-ended approved record cannot be silently replaced.
3. Open Advanced Tax & Compliance for the first setup. Check applicability, supplier, company responsibility, effective source, classification and evidence. Choose only catalog IDs covered by the same decision. Include all covered PINs in one policy where appropriate. A suggestion requires confirmation.
4. Preview and submit. A separate reviewer checks the submitted version in Pending approvals and policy history. Automatic coverage requires a verified company issuer and liability. Manual food adoption remains under Partner-specific exceptions.
5. GST Overview shows projected readiness. Inspect warnings and View applied policies. Use Issues to resolve for problems and Bill Preview for a specific basket. Export coverage or open financial records for paged order tax lines in paise and separate issued credits.

## Initial local verification

- 165 passing backend and web tests, 203 Customer and 48 Partner. Zero failures or skips in these selected suites. The baseline overlaps the final suite.
- Both local Chrome checks passed. tests/gst-workspace-browser.cjs uses the real Finance content and local CSS, fixture API responses and a stubbed authenticated layout. The before capture reads the original QA component sources from HEAD. The after test opens Manage, previews and submits to a mock, then checks incomplete configuration and profile fill. tests/partner-finance-browser.cjs verifies existing review, draft and registration flows.
- Backend type-check and web/server build passed. Both app type checks and offline Expo Android JS exports passed. No APK installation, external gateway call, hosted testing or device interaction.
- tests/gst-automatic.test.cjs runs real profile verification, readiness, resolution and pricing on synthetic evidence, using an in-memory adapter. Two Home Chefs and two Restaurants reuse three approved fixtures. Cases include new menu items, packaged variants, foreign PIN, exceptions, expiry, stale bindings, rejected provider and credit allocation.
- A separate disposable PostgreSQL 17 check used a minimal local schema, synthetic reviewed onboarding steps, the real profile and coverage queries, checkout tax calculation and export. Four profiles reused three rules. Each fixture had INR 200 food, INR 30 delivery and INR 5 platform fee. Synthetic rates yielded INR 16.30 GST and 12 exported lines across four synthetic snapshots. No real order, invoice or settlement was issued. The transaction was rolled back when the client disconnected and the cluster was stopped.
- Reproduce the backend tests with node --import tsx --test and the billing, customer-bill-card, finance-templates, partner-finance-routes, partner-tax-profile, business-finance, gst-automatic, phase7-settlement, phase3-pricing-compatibility, hotel-menu-pricing, admin-rbac, onboarding-invitation and local-qa-onboarding test files. Set ROTIHAI_TEST_MOBILE_ROOT to the isolated Customer worktree. The browser tests require ROTIHAI_OPS_PLAYWRIGHT_MODULE pointing to the installed Playwright package. Set GST_CAPTURE to an existing private output folder for screenshots.

## Release steps after separate approval

1. Verify QA origins, schema and branch heads again. Confirm existing onboarding, Finance workspace, payment receipts, company profile and GST migrations are present. Do not run new SQL for this change. Review any existing Partner overrides, expired rules and legacy coverage.
2. Review the three feature diffs. Exclude generated dist-server and build artifacts. Use protected PRs and mandatory CI for QA. Release backend and web in preview mode with ROTIHAI_TAX_RESOLUTION unset. Distribute compatible QA clients only to authorized testers.
3. Confirm QA-only issuer records, encrypted profile access and permission boundaries. Check central policy preparation and independent review, readiness exports, exception and expiry warnings on populated data. Verify each active service region, new item, variant and positive delivery or platform fee. Current dashboard projections require real basket confirmation including distance and free thresholds.
4. Resolve every material gap before enforcement. With separate approval set ROTIHAI_TAX_RESOLUTION=enforce only on QA. Revalidate enrollment, mixed carts, free and paid delivery, disabled and enabled platform fees, discounts, stale quotes, 409 retry, wallet funding, gateway simulation, payment reconciliation, delivery, issued PDF, credit note and final Partner statement. Test unchanged and newly installed Customer and Partner builds on devices.
5. If rollout causes incorrect charging, pause affected checkout first. Restore the last reviewed QA mode only after reviewing the legacy untaxed path. Clear stale client quotes and confirm actual totals. Do not delete rules, reverse approvals, mutate historical invoices or run destructive rollback SQL. An older backend that does not recognize automatic facts must not read newly approved automatic records without compatibility review.

## Limits and pending Finance decisions

Rates, HSN/SAC, issuer, liable party, Section 9(5), TCS, ITC, IRN, discount and jurisdiction are Finance decisions. Test credentials and synthetic classifications have no statutory authority. Confirm actual supply responsibility for ordinary platform delivery. Restaurant hybrid routing remains guarded until the provider is certain before checkout. Partner self-delivery cannot inherit company delivery tax. The resolver accepts an explicit Partner provider, but no uncertain dispatch is treated as a confirmed provider.

Only supported taxable invoice paths can resolve automatic billing. Exempt, nil-rated, other non-taxable, IRN-dependent and unsupported mixed documents stay blocked for Finance review pending approved models. No bill of supply is inferred from a zero rate. Wallet-only receipts and differing supply dates require reviewed evidence. Commission stays in the existing Partner invoice path. No new rate, waiver, legal classification, historical recalculation or production configuration was introduced.

The overview is an on-demand projection, not a guarantee for every distance, slot or promotion. Validate catalog completeness, volume, all sales channels and legacy migration on QA. History loads in pages of 100. Check the selected scope before preparing a new version. No hosted end-to-end acceptance is claimed.

## Final acceptance matrix

These results supersede the initial fixture smoke check. All data is synthetic. The three isolated worktrees remain unpublished. Only the disposable HTTP test server and local test processes used enforcement. There is no hosted approval or deployment evidence.

| Area | Status | Result and limits |
| --- | --- | --- |
| Shared eligibility and approval | Tested locally | Six common policies approved by an independent test account before enrollment. Three charge types per registration class, both Partner types. Rule count stayed at six throughout enrollment. |
| Admin onboarding and catalog | Tested locally | Four cases, test OTP, encrypted dummy evidence, simulated clean scan decision, agreement acceptance, 12 verified steps, rejection before menu creation, Admin product creation, independent approval and activation. |
| Food, paid delivery and invoices | Tested locally | Each test charged ₹100 food + ₹20 delivery + ₹8.60 synthetic GST. Admin quote matched Customer API. All four issued totals were ₹128.60. |
| Registration and payment | Tested locally | Registered Home Chef and registered Restaurant used mock payments. Unregistered Home Chef used ₹15 wallet + ₹113.60 mock. Unregistered Restaurant used ₹128.60 wallet and the existing zero_payable receipt. A missing receipt still blocks issuance. |
| Delivery, settlement and export | Tested locally | Standard company delivery through Admin status actions. Default payout report produced ₹90 per order from agreed menu price. Maker and checker reconciled each run to paid using synthetic bank evidence. Two exported lines and ₹8.60 GST per order. No real money, Rider device or bank. |
| Fee switches, coupons, scheduling | Tested locally | Zero delivery charge omitted the delivery tax line. Platform charge ₹5 raised total GST to ₹9.50. A ₹10 coupon reduced GST to ₹8.10. Same-day quote worked and a future-day request returned 409. These are quote tests. |
| Credits and history | Tested locally | Separate ₹176 mixed basket. Signed mock payment, duplicate webhook, issued PDF, ₹10 partial and ₹166 remaining refund, separate credit notes. Draft credit excluded. Issued credits reconcile by original order, rule and line. Saved tax JSON remained unchanged. This suite uses a fixture delivery marker. |
| Incomplete and conflicting coverage | Tested locally | Real HTTP missing classification returned 409. Targeted tests covered pending fees, duplicate scopes, invalid supplier, inactive or stale profile, explicit exceptions, unsupported documents and mixed item types. |
| Scale | Tested locally | 1,000 synthetic Partners, 250 per type and registration combination, one item, two PINs and three applicable policies each. All classifications matched. Final three profile plus readiness runs took 1,766 / 2,224 / 1,673 ms. Coverage alone took 221 / 77 / 89 ms. Sequential tax calls took 9,389 ms total. Minimal indexed PostgreSQL 17 schema, no network or concurrent load. |
| Rule and export pagination | Tested locally | 111 unique rule records including equal timestamps. 10,002 unique original lines over pages of 5,000 / 5,000 / 2. UI collects pages for history and CSV. Memory still grows with result size. No multi-page snapshot guarantee during concurrent changes. |
| Customer Web and Admin screenshots | Tested locally | Local QA source baseline vs working tree. Live local Admin Bill Preview and Customer checkout used the mixed basket regression. Finance layout captures use an authenticated shell fixture. The old inline controls are the predecessor for both new dialog screenshots. |
| Customer and Partner native code | Implemented | Customer contract, disclosure and pay guard. Partner commission totals separate from earnings. Partner Earnings screenshot uses React Native Web with fixture responses. No physical device acceptance. |
| Mobile devices, deployed schema, bank and provider configuration | Pending hosted QA | Verify deployed permissions, invoice artifacts, historical timezone convention, real account isolation, browser export at expected volume, actual QA client versions and simulator reconciliation. |
| Statutory treatment | Pending Finance decision | Review classification, supplier, registration classes, jurisdiction, liability, TCS, issuer, ITC, IRN, effective dates and supply timing. No test values are legal guidance. |
| Uncertain hybrid supplier, deferred tax point, unsupported documents, multi-issuer refund allocation | Blocked | Retain Finance review. Standard Restaurant fulfillment passed. No automatic reassignment to company delivery for a Partner-provided service. No end-to-end hybrid acceptance claimed. |
| Real payments, production changes and new database migrations | Not applicable | Out of scope for isolated acceptance. No new production SQL required. |

### Review findings and repeatability

- Corrected a stale browser locator after the inline form became a dialog. Restored the draft, edit, submission and independent review regression.
- Replaced the first-page history and export caps with deterministic continuation. The transaction CSV shows original amounts and separate issued credit columns. It is an order-cohort export, not a filing-period return. Overview totals remain gross. For multi-issuer refunds, allocation requires Finance.
- A newly delivered order was missing from the default payout report on a PostgreSQL server using Asia/Calcutta. The previous JS comparison converted a zone-less creation time differently from the database. server/storage.ts now filters the period in SQL. Default and out-of-range queries passed for all four cases. Verify the session timezone against stored historical conventions before rollout.
- Grouped menu and individual rules by Partner before readiness evaluation. The resolver still scans common policies. Recheck performance with large real-world catalogs. Do not assume these isolated timings predict Render throughput.
- Backend and web regression suite including phase6-financial passed 172 tests. Customer passed 203, Partner passed 48. Zero failed or skipped. The live suites and scale run are separate. Backend type check and build passed. Existing mobile type and offline Android bundle checks passed in the earlier local implementation run. No binary distribution or hosted changes.
- For a disposable local repeat use the isolated web build path in ROTIHAI_WEB_TEST_BUILD and installed Playwright in ROTIHAI_OPS_PLAYWRIGHT_MODULE. Run node tests/business-operations-postgres.mjs "<PostgreSQL bin>" --gst-billing --gst-built-in-pdf once normally and once with --gst-automatic. Run node tests/gst-scale-postgres.cjs "<PostgreSQL bin>" separately. The automatic fixture creates an isolated company profile table. Hosted RLS and the QA-only solo approval exception are not exercised. Exclude generated dist-server output from source changes.

**Recommendation** — GO for separately authorized hosted QA preview. Hold broad enforcement until verified coverage, hosted controls, mobile checks and Finance sign-off. Production remains NO-GO.
