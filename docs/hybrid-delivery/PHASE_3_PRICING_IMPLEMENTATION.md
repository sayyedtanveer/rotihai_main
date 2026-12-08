# RotiHai Phase 3 pricing and billing integrity

**Founder review · 3 December 2026**

This phase prepares the ordinary-order fee cutover and a separate hotel-agreed food-cost basis. The production pricing path stays on the legacy delivery-fee rule by default. Hotel confirmation, dispatch, payout and settlement remain later work.

## Phase 2 preflight

- The [Phase 2 handoff](../HYBRID_DELIVERY_PHASE_2_ADMIN_CONFIGURATION.md) and [Phase 1 amendment](../HYBRID_DELIVERY_PHASE_1_AUDIT_AND_DESIGN.md) govern this implementation. The Admin switch `ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED` enables Admin configuration only with the exact value `true`. Its isolated revision table is read by Admin code. Ordinary orders still call the existing rider rate calculator. [Admin flag and policy reader](../../server/adminHybridDelivery.ts), [order routes](../../server/routes.ts), [rider payout engine](../../server/storage.ts).
- The Phase 2 migration creates an empty Admin history table with append-only constraints. No live order, quote or estimate in Phase 3 requires that table. Phase 2 PostgreSQL verification was prepared and unexecuted. [Phase 2 migration](../../migrations/20261203_admin_hybrid_delivery.sql), [isolated Phase 2 checks](../proposals/HYBRID_DELIVERY_PHASE_2_ISOLATED_DB_TEST.sql).
- Phase 3 reuses the existing delivery/rider tables and the current billing schema. The existing November billing migration supplies reviewed quote JSON, order snapshot JSON, unique quote and idempotency references, and the order snapshot write guard. Actual database migration state was outside this verification. [Schema](../../shared/schema.ts), [existing billing migration](../../migrations/20261115_billing_quotes.sql).

## Pricing call graph

```mermaid
flowchart TD
    A[Web cart and Native address estimate] --> B[Delivery estimate endpoints]
    C[Web and Mobile checkout] --> D[Authoritative checkout quote]
    B --> E[Shared delivery slab selector]
    D --> E
    D --> F[Server menu and variant prices plus credits]
    F --> G[Persist reviewed checkout quote]
    E --> G
    G --> H[Order creation with quote and idempotency guards]
    H --> I[Immutable saved bill and payable]
    I --> J[Payment and receipts]
    K[Prepaid subscription term] --> L[Separate scheduled delivery log]
```

Before Phase 3, `calculateDelivery` used the adjusted distance and a matched pincode-specific or global slab, then waived the fee when the subtotal reached the larger of the legacy slab and chef thresholds. Web cart estimates, both estimate routes, and server-authoritative checkout used that behavior. The customer app already consumed server quote fees and legacy free-delivery progress metadata. [Shared delivery selector](../../shared/deliveryUtils.ts), [authoritative billing](../../server/billing.ts), [estimate routes and order creation](../../server/routes.ts), [Web cart](../../client/src/hooks/use-cart.ts), [Web checkout](../../client/src/components/CheckoutDialog.tsx), [Mobile quote adapter](C:/Users/sayye/source/repos/rotihai-user/src/application/user/cart/billingQuote.ts:11).

Current online payment initiation uses the stored payable. The Cashfree/mock gateway checks the order total against the immutable reviewed snapshot in paise, verifies provider amounts against the saved attempt, and reuses the same session at retry. UPI verification similarly checks the saved total. Historical orders and refunds use original amounts, subject to the existing payment channel's eligibility rules. [Gateway amount and session](../../server/services/orderGateway.ts#L33), [payment receipts](../../server/services/paymentReceipts.ts), [saved order view](../../client/src/lib/orderPresentation.ts).

## Calculation examples

An applicable ₹30 slab and a legacy ₹200 effective threshold produce the following ordinary delivery components for the same delivery address. Platform fee, discounts and tender are separate.

| Customer food subtotal | Legacy delivery fee | Phase 3 delivery fee |
| ---: | ---: | ---: |
| ₹80 | ₹30 | ₹30 |
| ₹180 | ₹30 | ₹30 |
| ₹200 | ₹0 | ₹30 |
| ₹250 | ₹0 | ₹30 |
| ₹500 | ₹0 | ₹30 |

- A selected hotel variant agreed at ₹180 with quantity two yields ₹360 in agreed food value, even if its parent is agreed at ₹100. A missing selected-variant price does not establish a ₹200 parent-based subtotal. Applicable customer selling prices and offers still determine customer food charges.
- A hotel minimum below or above the agreed subtotal affects future eligibility alone. The same serviceable address retains its applicable ₹30 customer fee in both cases.
- For an illustrative ₹250 selling subtotal, ₹30 fee, ₹25 coupon and ₹50 applied wallet balance, the external payable is ₹205 when the service fee is zero. A positive fee can remain on the saved bill even where wallet tender covers the whole payable.
- A prepaid delivery-inclusive scheduled drop adds ₹0 incremental delivery charge and advances the existing subscription delivery log.

## Implementation and compatibility

### Hotel agreed food value

The billing quote loads the selected product and variant from the server, checks ownership, availability and stock, then multiplies the applicable agreed unit cost by the requested quantity. When a variant is selected, its positive, valid `productVariants.hotelPrice` supplies the agreed cost. An item without a selected variant uses its valid positive catalog `products.hotelPrice` as the available basis. A missing, zero or invalid amount makes the agreed subtotal unavailable. The schema describes the variant field as an optional override, but the repository contains no business contract authorizing automatic parent fallback for a selected variant. Phase 3 makes no such assumption. No vendor menu prices were altered. [Product/variant schema](../../shared/schema.ts#L146), [hotel pricing basis](../../server/billing.ts#L108).

Catalog selling prices, regular-item discounts, and quantity-tier offers continue to calculate the public food subtotal. The private quote metadata records the selected IDs, quantities, agreed unit and line money, original and sold customer line amounts, and menu markup in integer paise. The independent minimum comparison uses the agreed total and returns met, below minimum, or unavailable. It takes a supplied minimum and performs no runtime lookup of the Phase 2 Admin policy. The existing legacy `order.items.hotelPrice` remains the input to current partner earnings reporting. The new private basis is the future source for hotel minimum decisions. The current ordinary bill does not itemize tax. The private snapshot records that the component is unavailable and adds no tax amount. [Quote item pricing and composition](../../server/billing.ts#L135), [legacy order enrichment](../../server/routes.ts), [legacy payout reporting](../../server/storage.ts#L2228).

### Ordinary delivery

Version 2 applies to new individually quoted orders, including a one-off scheduled order that uses ordinary checkout. It uses the existing road multiplier and distance rounding, prefers applicable pincode-specific rates, falls back to the general slab when appropriate, and preserves the lower slab at a shared adjacent endpoint. The dedicated delivery fee is the applicable positive slab amount across both Home Chef and restaurant orders. Missing, invalid, overlapping and explicit zero rates cause an unavailable quote. An address outside coverage is rejected. The legacy calculator path still uses the current threshold and explicit zero behavior when the switch is off. The existing data in fee, payout, vendor, and legacy free threshold settings supplies the baseline. [Shared pricing selection](../../shared/deliveryUtils.ts#L76), [server quote/estimate pricing](../../server/billing.ts#L53), [existing estimate endpoints](../../server/routes.ts#L3660), [legacy storage guard](../../server/storage.ts#L3395). The legacy storage fee helper used by fixture scripts is still available in V1. It rejects V2 because its address and rate inputs cannot supply the current authoritative quote.

The order bill captures food subtotal, recorded discounts, selected rate, computed customer fee, platform fee, wallet, and external payable. The independent food-price basis is stored as private metadata in the persisted checkout quote JSON. It is excluded from the customer quote and saved public-facing order bill. The order's existing immutable `billingQuoteId` identifies that private quote. Retain linked quote rows as billing records even after quote expiry. Existing runtime recovery expires unused quotes without changing their data. Any proposed cleanup, backup or restore process must preserve available linked data. A missing linked record makes the hotel basis unavailable. [Stored quote and order snapshot](../../server/billing.ts), [order immutability migration](../../migrations/20261115_billing_quotes.sql), [recovery](../../server/checkoutRecovery.ts).

### Customer Web, Customer Mobile and subscriptions

Web carts read the rollout version from the existing public payment settings endpoint and use the shared calculator for estimates. Checkout uses the reviewed server bill, and prompts for review when the fee or policy changes before placement. Version 2 returns `delivery.freeDeliveryEligible=false` and `delivery.amountForFreeDeliveryPaise=0` for valid quotes. Native customer cart prefetch and checkout already read the authoritative quote and render the charge. The address estimate fails with a non-success response on unusable pricing, and native shows an unavailable message. Current native checkout refreshes the quote before placing the order and obtains the current payable for payment. Older native source at revision `e8a987e` placed orders without reviewed quote IDs and needs an update before a Version 2 rollout. The server blocks inconsistent placement. Installed production builds were outside this source/fixture verification. [Public pricing version](../../server/adminRoutes.ts#L5456), [Web cart](../../client/src/hooks/use-cart.ts), [Web checkout](../../client/src/components/CheckoutDialog.tsx), [Native checkout](C:/Users/sayye/source/repos/rotihai-user/src/presentation/user/screens/CheckoutScreen.tsx:78), [Native address estimate](C:/Users/sayye/source/repos/rotihai-user/src/presentation/user/screens/AddressScreen.tsx:90), [Native payment](C:/Users/sayye/source/repos/rotihai-user/src/presentation/user/screens/PaymentScreen.tsx:87).

Subscription purchases, renewal, delivery logs and rider assignment continue on the separate existing subscription paths. The prepaid drop fixture advances the assigned rider's log and remaining deliveries without an incremental ordinary charge. Existing plan terms, amounts and coverage are still read from their saved records. Partner Mobile continues to read persisted item prices. [Subscription routes](../../server/routes.ts), [scheduled-drop handling](../../server/deliveryRoutes.ts#L830), [Partner Mobile order screen](C:/Users/sayye/source/repos/RotiHaiMobileApp/src/presentation/partner/screens/OrdersScreen.tsx:115).

## Rollout and rollback

1. Keep `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED` unset or false through review. The separate Admin configuration flag does not select the customer fee. Enable Version 2 only under a later founder-approved rollout.
2. Verify the existing checkout quote and immutable order snapshot migration in the approved environment. Use [the read-only cutover SQL](./PHASE_3_CUTOVER_REVIEW_ONLY.sql) to review invalid, overlapping and zero-priced slabs and orphaned quote links. No Phase 3 DDL, data changes or Phase 2 schema activation is required. The prepared SQL was reviewed against the schema and was not run.
3. Obtain explicit disposition for each zero-priced slab. Version 2 fails closed for a matched zero-price slab and will not bypass a pincode-specific zero by silently using a global price. Review separately funded or bundled commitments before changing any applicable price.
4. Verify authorized disposable database execution, released Web and native clients, sample pincode/distance coverage, saved payment and recovery compatibility, and prepaid contracts before enabling any customer cohort. First verify V2 on an authorized staging environment, then use an approved coordinated server cutover. The switch acts on the serving process. A production cohort requires routing both quotation and placement to the same version. Monitor quote failures by pincode, reviewed repricing conflicts, checkout completion and payment mismatches.
5. Existing orders and saved payment sessions retain their original amounts. An existing matching idempotent retry returns the saved order. An unplaced quote with a stale version or changed rate/bill requires review. V2 rejects new legacy requests that carry no current reviewed quote. Rolling back the switch applies legacy rules to future quote decisions and forces a fresh review for unplaced incompatible quotes. It does not recalculate stored orders, refunds or payment sessions.

## Verification and limitations

| Check | Result |
| --- | --- |
| Ordinary fee and hotel agreed-price basis | Eleven added backend cases passed. Coverage includes all five requested food subtotals, both business types, minimum met and below, valid/missing variant costs, mixed quantities and markups, coupon and wallet application, positive and invalid slabs, both existing estimate handlers, pre/post cutover, rate/price changes and an already-placed retry. |
| Web cart and checkout | Ten Web billing tests passed within the combined suite. A local intercepted-API Playwright run passed at 375 px and 390 px. A ₹250 cart showed free delivery in V1 and ₹30 in V2. V2 checkout showed ₹280 and then ₹240 after ₹40 wallet credit with the ₹30 fee still shown. Address pin validation and recovery, plus the WebView picker bridge fixture, passed. |
| Backend, Web and native parity | The shared HTTP quote fixture returned the same reviewed bill for Web and Mobile request shapes. The backend-to-native fixture used the actual backend quote service and current native adapter for positive charges, unusable pricing, fresh review on cutover and rejection of obsolete no-quote submissions. Dedicated fixtures exercised both estimate handlers and confirmed neutral waiver fields and non-success responses for invalid pricing. |
| Gateway, history and prepaid scheduled delivery | Five added tests passed with mocked storage/provider. They cover saved V2 and already-created V1 payables, repeated payment sessions, zero external tender after wallet, mismatch rejection, and a paid covered drop with no ordinary charge. Existing UPI, historical rendering, coupon/wallet, idempotency, referral, rider payout, Admin authorization and subscription renewal regressions passed. |
| Builds and types | Replitrotihai TypeScript, Vite production build, and server esbuild bundle passed. Both referenced native repositories passed TypeScript. Build outputs were staged in temporary directories. |
| Reference mobile suites | Customer Mobile 181/181 and Partner Mobile 47/47 passed. Sixteen additional inline assertions covered the current native quote/client behavior and the backend/native quote and estimate boundaries. Both mobile repositories were read-only. |
| PostgreSQL and production validation | No database was connected. In-database quote transaction behavior, rollout rate inventory, real gateway session/refund validation, and deployed binary coverage remain to be verified in their approved environments. |

**Primary-repository result:** 101/101 tests passed in the targeted non-database suite.

```powershell
node --test tests/admin-security.test.cjs tests/billing-sync.test.cjs tests/billing-web.test.cjs tests/billing-wallet.test.cjs tests/billing-payment.test.cjs tests/subscription-renewal.test.cjs tests/checkout-recovery.test.cjs tests/hybrid-delivery-admin.test.cjs tests/phase3-pricing-compatibility.test.cjs
```

## Next dependencies

- Verify vendor contracts, including selected-variant fallback, explicit zero menu prices, vendor-funded discount treatment, and completeness of agreed item rates. Audit quote retention, backup and restore before using private pricing in allocation.
- Approve and validate Phase 2 business eligibility, effective vendor limits, payout revision pins and fallback funding. Connect them to the independent hotel minimum calculation only in the approved fulfillment phase.
- Establish one transactional assignment and one payout outcome with rider/Hotel confirmation, retries, reassignment and cancellation. Reconcile restaurant compensation, rider earnings, funding, taxes, gateway fees and refunds separately from the fixed customer bill.
- Reconcile production zero-rate slabs, released client versions and prepaid commitments before customer pricing activation. Review any discretionary coupon or subsidy rule change separately.

## Files changed in Phase 3

| Area | Files |
| --- | --- |
| Shared pricing | [shared/deliveryUtils.ts](../../shared/deliveryUtils.ts) |
| Server pricing, endpoints and compatibility | [server/billing.ts](../../server/billing.ts), [server/routes.ts](../../server/routes.ts), [server/adminRoutes.ts](../../server/adminRoutes.ts), [server/storage.ts](../../server/storage.ts) |
| Customer Web | [client/src/hooks/use-cart.ts](../../client/src/hooks/use-cart.ts), [CartSidebar.tsx](../../client/src/components/CartSidebar.tsx), [CartCard.tsx](../../client/src/components/CartCard.tsx), [CheckoutDialog.tsx](../../client/src/components/CheckoutDialog.tsx) |
| Tests | [tests/billing-sync.test.cjs](../../tests/billing-sync.test.cjs), [tests/billing-web.test.cjs](../../tests/billing-web.test.cjs), [tests/hybrid-delivery-admin.test.cjs](../../tests/hybrid-delivery-admin.test.cjs), [tests/phase3-pricing-compatibility.test.cjs](../../tests/phase3-pricing-compatibility.test.cjs) |
| Review artifacts | [Phase 3 report](./PHASE_3_PRICING_IMPLEMENTATION.md), [ordered cutover SQL](./PHASE_3_CUTOVER_REVIEW_ONLY.sql) |

The scoped changes are in the local worktree for founder review. The production rollout switch was left off. No SQL was applied, and no commit, push or deployment was performed.
