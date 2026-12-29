# RotiHai pricing changelog

## RH-189 local candidate

Replaces whole-rupee coupon rounding, rejects zero savings and reserves limited coupons transactionally. Separates verified buyer and inviter credits and freezes reward terms at attribution. Existing usage stays legacy and visibility defaults to private. Requires [manual SQL](../../database/manual-migrations/rewards/01_rewards.sql) before new writers. See [local acceptance notes](REWARDS_REMEDIATION.md).

Record every future change to pricing, checkout totals, GST, commissions, payout or settlement here in the same task as the implementation. Record the date, module, previous behavior, new behavior, reason, affected APIs/fields/UI, regression tests, migration and backfill requirements, and verification evidence. Include the source revision and environment when known. Record deployment or migration execution only when verified.

This initial record consolidates identifiable milestones and the source baseline. Earlier commit history and uncommitted work do not provide a complete release or migration ledger. Dates for historical entries are Git commit dates or evidence dates, as indicated.

## 2026-12-14 - Hosted QA startup

- Hosted QA does not seed payment settings and masks live merchant details in
  `GET /api/payment-settings`. Pricing and production behavior are unchanged.
- The offline Express startup smoke test verifies payment providers remain
  unavailable. No migration, backfill, or hosted verification was performed.

## 2026-12-07 — Pricing architecture baseline

- **Module and previous behavior** — Catalog and checkout practices were documented across separate billing, GST, delivery, onboarding and settlement guides.
- **New behavior and reason** — Established the [pricing architecture reference](ROTIHAI_PRICING_MODEL.md), this changelog and the root maintenance rule to make future commercial changes traceable.
- **Affected APIs, data and UI** — Documentation only.
- **Regression and verification** — Trace reviewed across Web/API HEAD `8a9cdc5e156d45e2cf038a3b5bbfefe0b745846a`, Partner Mobile HEAD `029e38aa13ccfca017d5ca85b348a1cee75aa23b` and Customer Mobile HEAD `c9bf88d392145e91f7272eb3bd3136b536c97cea`, reading the local files including existing working-tree changes. Overall **Partially Verified**. See the model for inspected contracts and unverified runtime behavior.
- **Test run** — On 2026-12-07, the six Node suites `billing-wallet`, `billing-sync`, `billing-web`, `phase3-pricing-compatibility`, `phase7-settlement` and `business-finance` produced 77 passes out of 78 on the first run. The remaining mocked HTTP quote test was blocked by sandbox loopback `EACCES` and passed on an isolated localhost rerun. No live database or device suites ran.
- **Migration** — None for the documentation audit.

## 2026-12-07 — Working-tree implementation inventory

This date denotes source inspection. The activation dates and deployed state of these implementations are unknown.

| Module | Previous behavior → inspected behavior and reason | APIs, data and UI | Regression and verification | Migration requirements |
| --- | --- | --- | --- | --- |
| Partner catalog review | Direct Admin catalog prices → revisioned partner draft prices plus separate Admin-approved Hotel cost, to review prices before publication. | Application menu and Admin review routes, product/variant price and partner draft fields, Partner Menu Review. | Source trace in `server/partnerCatalogDrafts.ts`. Existing `tests/partner-self-onboarding-live.cjs` and [onboarding implementation](../business-operations/O1_PARTNER_ONBOARDING_IMPLEMENTATION.md). | Use the onboarding schema inventory for prerequisites. Applied state unverified. |
| Global delivery | Pincode-first and waiver path → approved global V2 slabs and separate managed Hotel/Rider compensation where runtime policies enable it. | Quote delivery evidence, delivery settings and policy revisions, Admin Delivery Management. | `tests/phase3-pricing-compatibility.test.cjs`, `tests/global-delivery-pricing-live.cjs` and [existing E2E evidence](../hybrid-delivery/DELIVERY_PRICING_E2E_TEST_RESULTS.md). | [Manual SQL and policy prerequisites](../hybrid-delivery/GLOBAL_DELIVERY_PRICING_MANUAL_SQL.md). |
| Hotel food settlement | Legacy item-cost reporting and delivery-only attribution → managed entitlement from private saved Hotel basis, independently reversible, for auditable food versus delivery payouts. | Quote JSON, hybrid execution/event ledger and Admin reconciliation endpoint/panel. | `tests/phase6-hotel-evidence.test.cjs`, `tests/phase7-settlement.test.cjs` and [settlement scenarios](../hybrid-delivery/PHASE_7_HOTEL_FOOD_SETTLEMENT.md). | Existing managed delivery schema. Historical customer bills and legacy orders receive no backfill. |
| Checkout GST and documents | Historical bills can lack tax snapshots → pilot classifies eligible quotes, saves approved tax evidence and supports verified invoice and refund workflows. | Quote `tax`, order billing snapshot, GST rules and approvals, invoice/refund tables, Web Checkout and Finance UI. | `tests/business-finance.test.cjs`, `tests/gst-billing-live.cjs` and [GST regression evidence](../business-operations/GST_REGRESSION_TEST_REPORT.md). The inspected Customer Mobile checkout has no GST row, and its quote validator excludes added GST from the reconciliation formula. | Finance schema and reviewed rule data. [Manual GST prerequisites](../business-operations/GST_MANUAL_SQL_MIGRATIONS.md). |
| Finance payout review | Operational payout records → frozen statements and independent settlement/payout-run decisions, to prevent duplicate or unsupported settlement claims. | Finance settlement and payout-run APIs, business settlement/source/event and payout-run tables, Finance UI. | `tests/business-finance.test.cjs` and [prior settlement notes](../business-operations/O5_SETTLEMENT_IMPLEMENTATION.md). | [Business Operations SQL manifest](../business-operations/BUSINESS_OPERATIONS_MASTER_SQL_MANIFEST.md). |
| Gateway payment and refunds | Legacy verification paths → reviewed-order payable binding and verified sandbox refund evidence, to prevent mismatched or excessive refunds. | Gateway attempt, verified receipt and refund records, checkout payment UI, Admin refund API. | `tests/order-gateway.test.ts` and [sandbox guide](../CASHFREE_SANDBOX.md). | [Sandbox gateway SQL](../../migrations/20261201_sandbox_gateway.sql). |

## Historical source milestones

| Date and Git evidence | Module | Previous behavior → new behavior and reason | Affected APIs, fields and UI | Regression evidence and migration |
| --- | --- | --- | --- | --- |
| 2026-11-23 · `1c2be0b` | Checkout, offers and settlement review | Legacy/client totals and simpler pricing → reviewed quote, offer tiers and order snapshots to reconcile the reviewed amount, usage and payment. The current code also interprets `offer_percentage` as rupees off. | Quote and order APIs, checkout quote/order snapshot and offer usage tables, checkout UI. | `tests/billing-sync.test.cjs`, `billing-wallet.test.cjs`, `billing-web.test.cjs`, [billing evidence](../billing-validation/) and [manual billing migration](../../migrations/BILLING_MANUAL_MIGRATION.md). This commit is an integration milestone, not the introduction date for every behavior in the current tree. |
| 2026-10-13 · `8302fdf` | Product variants | Product-only cart selection → variant selection for size-specific catalog and cart pricing. | Product/variant APIs and cart line selection, `product_variants.price`, product linkage. | Current variant coverage in `tests/phase3-pricing-compatibility.test.cjs`. Historical rollout and migration application unverified. |
| 2026-04-10 · `1871cfc` | Platform fee | Added a configurable fee and waiver for ordinary orders. | Payment settings, order platform-fee field, Admin payment settings and checkout. | Current arithmetic coverage in `tests/billing-wallet.test.cjs` and `billing-web.test.cjs`. Historical migration execution unverified. |
| Historical SQL · `0012_add_hotel_price.sql` | Supplier price | Added a separate supplier amount with a zero compatibility default, to measure the menu price spread. | `products.hotel_price` and optional `margin_percent`; the current product UI computes the spread. | [SQL definition and verification query](../../migrations/0012_add_hotel_price.sql). No historical execution date or runtime verification established here. |

## 2026-12-07 — Development Hotel price separation and GST reconciliation

- **Catalog and approval** — Old Hotel draft prices could become customer prices and new variants copied parent cost. The Hotel application now tags agreed payout drafts. The review route writes the base and size payouts to existing Hotel columns, preserves published selling prices unless Admin enters a new price, and requires explicit prices for unpublished products and new sizes. Untagged submissions require explicit review. Partner Web and the Partner Android development worktree show saved payout and listing prices. Mobile uses the existing authenticated menu handoff.
- **Customer selling price and variant integrity** — Admin manual controls retained. The preview describes the actual spread, without a threshold or automatic default. Variant create and price/reactivation checks require a positive independent Hotel amount. Ordinary quote rejects invalid variant IDs in either pricing version. Public product list, offer list and detail responses remove supplier and margin fields.
- **Payout reporting** — Legacy Hotel earnings and Admin payout reporting no longer use incomplete supplier basis for those totals. Missing evidence is marked for review, and the report does not create a new legacy payout from incomplete data. Managed settlement, refund rules, tax rates, withholding and agreement terms retain their existing behavior. No zero-commission terms were activated.
- **GST** — Customer Android development branch already carried the server-driven bill card and payable reconciliation. Validation now also checks aggregate GST consistency. Customer Web and Android use the existing order invoice endpoints.
- **Migration** — No new columns, SQL script or data backfill. The existing onboarding JSONB/catalog, checkout and Finance prerequisites still apply.
- **Verification** — Web/API working tree on `dev`, mobile worktrees on `codex/gst-billing` and `codex/gst-partner-finance`. Seven Web/API suites passed 86/86 including mocked HTTP, checkout, quote snapshot, managed settlement, and invoice cases. `tests/hotel-menu-pricing.test.cjs` passed 4/4 entry and approval fixtures. Customer Android customer-flow suite passed 63/63. TypeScript passed in all three worktrees. Production configuration, device UI, PostgreSQL restart persistence, authorized commercial terms and bank settlement remain unverified.

### Changed files by fix

| Fix | Files |
| --- | --- |
| 1 · Agreed Hotel price | `server/partnerCatalogDrafts.ts`, `server/partnerRoutes.ts`, `client/src/pages/onboarding/PartnerMenuDrafts.tsx`, `client/src/components/admin/PartnerMenuReview.tsx`, `client/src/pages/partner/PartnerDashboard.tsx`; Partner Android `src/core/api/partner.types.ts` and `src/presentation/partner/screens/MenuScreen.tsx`. |
| 2 · Customer selling price | `server/partnerCatalogDrafts.ts`, `client/src/components/admin/PartnerMenuReview.tsx`, `client/src/pages/admin/AdminProducts.tsx`, `server/routes.ts`. |
| 3 · Variant integrity | `server/partnerCatalogDrafts.ts`, `server/adminRoutes.ts`, `server/billing.ts`, `client/src/components/admin/VariantManagerDialog.tsx`, and the Partner/Admin displays listed under Fix 1. |
| 4 · Payout and commission | `server/partnerRoutes.ts`, `server/storage.ts`, `client/src/pages/admin/AdminReports.tsx`. |
| 5 · GST | Customer Android `src/application/user/cart/billingQuote.ts`. Customer Web bill card and both order-document views were inspected. |
| 6 · Regression | `tests/billing-sync.test.cjs`, `tests/hotel-menu-pricing.test.cjs`, Customer Android `tests/customer-flows.test.cjs`. |

## 2026-12-07 — Live local pricing acceptance attempt

- **Scope** — Existing development stack on ports 5002 and 5174 with a read-only check of `rotihai.public`.
- **Result** — API, Kiro login, customer home and database reachable. Partner application rendered a 404. No enrolled QA Hotel case was present, and existing guards prohibit QA publication and operational activation. No QA IDs were generated. Customer Android hardware and package were detected only.
- **Verification gaps** — Draft, approval, quote, variant, GST, payout, checkout, invoice and restart persistence remain blocked. The legacy analytics spread label and missing-payout fallback are source findings.
- **Changes** — Documentation only. No migration, payments, payouts, commits or pushes. [Live acceptance evidence](ROTIHAI_PRICING_MODEL.md#live-local-acceptance--2026-12-07-ist)

## 2026-12-07 — Loopback route, read-only QA pricing preview and legacy reporting

- The existing Partner page now renders in loopback Vite development. The production flag and backend approval gates remain in effect.
- The local Admin preview reuses the normal quote calculator with an in-memory LOCAL QA catalog. No schema migration, approval, publication, order, dispatch, payment or payout is involved. Read-only local PostgreSQL verification matched ₹220 customer food, ₹200 Hotel basis and ₹20 spread for both base and independent size, rejected an invalid variant and required approved tax configuration.
- Partner order totals now require saved positive Hotel costs. Unknown amounts are marked for review. Legacy platform analytics returns verified food price difference and a missing-basis count while preserving the deprecated field and historical totals for compatibility.
- Verification includes 44 focused regression tests, 50 billing compatibility tests, 9 order presentation tests, both Web/API and Partner Android TypeScript checks, a browser check of the actual Kiro URL, and physical Customer Android pincode entry and catalogue browsing over USB. The existing API process was not restarted and its new HTTP preview path was not verified with an Admin session. [Evidence and limitations](ROTIHAI_PRICING_MODEL.md#local-pricing-preview-and-legacy-reporting-correction--2026-12-07-ist)

## 2026-12-07 — Customer Mobile GST bill source synchronization

- The GST Bill Card and compact invoice actions were present in the isolated Android worktree. The same reviewed Cart, Checkout, Order Details and quote contract changes now live in the main `rotihai-user` working tree. The server quote and saved tax snapshot supply the amounts.
- Main Customer TypeScript and 19 focused billing and document regressions passed. A PostgreSQL read-only check of local `rotihai.public` found zero configured or approved GST rules and zero tax snapshots across three recent quotes. The [Android acceptance evidence](../business-operations/GST_REGRESSION_TEST_REPORT.md#customer-android) uses an isolated QA fixture.
- The client synchronization requires no new migration or backfill. The normal local API needs the existing Finance controls and approved rules before its checkout GST pilot can be enabled. Production and release status are unverified.

## 2026-12-07 — Compact Customer Cart on Web and Android

- Cart shows food subtotal, applicable savings and a compact **Estimated total** only when a confirmed delivery address has a current quote. **View estimate** discloses delivery, fees, GST and credits supplied by the existing quote. Expired and failed quotes hide the estimated total. Checkout continues to show the full Bill Card and payment amount.
- Compact item rows reuse cart quantities, variants and cooking instructions. Web Cart now scopes edits to the selected variant. A single basket has a fixed checkout action below the scrolling list. Multiple baskets retain their separate checkout actions.
- Customer app presentation and cart actions only. No pricing, GST calculation, Cashfree, order placement or schema change. [Cart and bill design](../business-operations/CUSTOMER_BILL_CARD_DESIGN.md)
## 2026-12-07 — Local GST visibility and development Cart integration

- Web/API continues in the existing `dev` worktree. Customer Android uses `codex/gst-billing`. The Partner commission document client is already present in `codex/gst-partner-finance`. The production-connected branches were outside this follow-up's edit scope.
- The Cart shows the food subtotal, eligible savings and, when a current quote is available for a confirmed address, the estimated delivery fee and estimated total. Platform fee and individual GST lines stay out of the default Cart. Applicable additional charges and credits are available through **View estimate**. Checkout and Order Details show included GST inline against the applicable supply inside **View tax breakdown**, without an included-GST subtotal.
- The PostgreSQL-enforced read-only check of normal local `rotihai.public` found zero configured or approved GST rules and 20 recent quotes without a tax snapshot. Neither GST rollout flag is enabled in the checked local environment file. A confirmed local tax rule still requires an effective supply date, exactly one approved matching rule for the applicable kitchen, product and destination PIN, and any charged delivery or platform service.
- No rate, pricing formula, order placement, payout setting or existing database configuration changed. See the [Cart acceptance report](../business-operations/CUSTOMER_COMPACT_CART_ACCEPTANCE.md) for isolated Web and handset results.
- A shared local fixture verified Customer Web and physical Android Cart, Checkout and Order Details. The saved order and signed mock payment agreed with the ₹176.00 quote. [Screens, tests and amount evidence](../business-operations/CUSTOMER_COMPACT_CART_ACCEPTANCE.md#local-gst-configuration-and-running-code)

## 2026-12-15 — Hosted QA workflow opt-in

Enabled the existing finance, GST, invoice, hybrid and subscription rider gates for verified QA deployments. Preserved authorization, rule coverage, pricing and payout formulas. Added guest sandbox proof support. Offline billing, finance, hybrid, settlement and delivery fixtures passed. No deployed tax, payment, settlement, migration or transfer was exercised.

## 2026-12-15 — QA Super Admin choices

Verified hosted QA now reads the hybrid choice during quote and order preparation. Finance write authorization and invoice issue use separate choices. Existing checkout tax flags, approval rules, price calculations, payment verification and existing delivery reconciliation remain in place. Before the optional QA SQL is installed the original environment decisions apply. The offline QA run passed 268 checks including billing, delivery, finance, settlement and session fixtures. No real financial transactions were used.

## Direct P2 preview on 3d6c71b baseline

Added optional internal preview scope to issueQuote and guest parity fixtures for both ordinary delivery versions. No pricing formula or rate change. Live application parity remains a local acceptance test.

## Direct P3 on 3c559f7

Added authenticated account review, price reconfirmation and order-source snapshot using canonical billing. Fixture tests cover stale pricing and tampered paise. Real P3 parity and native UI remain pending.

## Direct P6 commercial simulation

Subscription previews use paise and a UTC month. The example trial suppresses the base for any trial overlap month and meters usage after trial expiry. These are test assumptions awaiting approval. No order price, GST, delivery, actual subscription collection or hotel settlement rule changed. [Test evidence](../rotihai-direct/P6_READINESS.md)

## Direct India QA preview
Owner selected ₹5 per completed order plus Meta cost for QA simulation. The Admin preset uses 500 paise per extra order, no allowance or base and zero flat message fee. Estimate only delivered billable India templates separately with the [Meta INR list](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) effective 1 October 2026. Utility outside the service window and domestic authentication cost ₹0.115 each, marketing ₹0.8631 and international authentication ₹2.4971 where applicable. Manual estimate excludes discounts and tax. No automatic cost import, fee posting or changes to checkout or hotel settlement. A saved plan requires an eligible connection and future month.

## Direct India QA billing

Added opt-in default for new Direct connections and hotel-specific closed-month Meta cost reconciliation in QA. Existing terms and settlement amounts remain unchanged.

## 2026-12-21 · Finance workflow RH-136

Base QA c5ad26c. Replaced manual JSON requests with business forms, previews and private drafts. Tax preparation now accepts documented templates and requires a source for new invoice classifications. Added review events and optional scanned PDF evidence, ordered SQL 26 and 27 without backfill. Existing invoice, GST calculation, refund, statement and reconciliation paths remain authoritative. See FINANCE_WORKSPACE.md for test scope and release conditions.

## 2026-12-21 · Partner Finance · local candidate from QA 3a173c2

Previously only individual checkout classifications were linked to a kitchen. Finance now offers opt-in reusable policy authoring and explicit Partner application through tax-rules, checks overlapping checkout scope, and derives PartnerTaxProfile from existing reviewed submissions. The new partner-overview read endpoint supports dashboard filters. Onboarding signals missing business facts. Checkout preserves policy and profile references and quote calculation metadata for linked supplies. No conversion of legacy bills, rate or payment changes. Existing statements retain their frozen allocation. Optional 28 index and 29 verification only. No SQL executed or deployment performed. TypeScript, full build, 112 automated checks and isolated browser controls passed. [Source audit](../business-operations/PARTNER_FINANCE_AUDIT.md) and [remaining acceptance work](../business-operations/PARTNER_FINANCE_ACCEPTANCE.md).


### RH-146 · GST rule preparation

Eligible food drafts can suggest the historical central rate source 20/2019, entry 7(ii). Confirm applicability, later amendments, state authority and operator responsibility separately. Review actions bind to selected records. Existing approval, coverage and checkout calculations remain unchanged.


### RH-147 · Tax master and web bill breakdown

New and resumed eligible restaurant rules reuse a central reference and editable justification template. Confirm applicability separately. Custom sources and policy bindings remain intact. Web bills show reconciled CGST, SGST, UTGST or IGST components within existing GST. Payable and tax calculations are unchanged.


### RH-148 · Exclusive restaurant pricing and compact checkout

Restaurant service drafts without a price treatment default to tax added to price. Explicit saved values and bound policies remain unchanged. The web bill expands to reconciled tax components with separate included amounts and omits percentages for mixed rates. Section 9(5) uses the operator issuer role. No change to approved rules, settlement calculations or payment flows. At 5% exclusive with no other charges or discounts, a ₹200 meal costs ₹210. A ₹150 agreed restaurant price leaves ₹50 before other costs.


### RH-149 · Approval records

The Finance approval form requests optional reviewer remarks. On approval the server assigns GST- followed by the immutable rule version UUID. The approval record stores this identifier with any remarks, reviewer and time. Existing approvals and legacy clients keep their references. An active shared policy alone does not change checkout. Verify the Partner and approve coverage for all applicable products, PINs and fees. No impact on pricing or settlements.

### RH-152 · Incomplete fee tax coverage

Web checkout shows a non-payable estimate with a refresh action when delivery or platform fee GST coverage is missing or ambiguous. Rates and settlement calculations are unchanged.

### Local GST policy worktree

Added opt-in automatic resolution and preview readiness, enrollment gating, charge-specific pending fee messaging and in-place Finance UX. No statutory rates, invoice series, commercial amounts, settlement sources or historical rows were changed. Local regression and rollout notes are in GST_POLICY_VALIDATION.md.


### RH-159 · Finance defaults

Added read-only default proposals, reusable eligibility suggestions, same-level automatic scope conflict checks and dated commission classification lookup. No commercial prices, menu data, approved rules or fee switches changed. Existing explicit invoice keys remain supported. Zero-rate and unsupported exemption documents require review before payment.

### Admin Delivery Setup

Grouped area coverage, customer rates, optional delivery policies and scheduled slots into a guided setup using the existing records. Saved coverage and fees drive setup progress. Made area edits atomic and validated six-digit pincodes on save. Updated the existing slot editor and server validation for same-day time windows. The existing checkout calculator, fee precedence and payout formulas continue to serve web and mobile orders.
