# Customer Cart redesign acceptance

The Cart shows the food subtotal and applicable savings. A confirmed address and a current server quote unlock the estimated total and its disclosure. Checkout retains the authoritative bill, expandable GST breakdown and payment total.

## Included GST display verification, 8 December 2026

Checkout and Order Details render included GST alongside its supply inside **View tax breakdown**. The mixed-tax fixture displays **Food GST (included in price)** at ₹2.38, **Additional GST payable** at ₹6.00 and **Total GST accounted for** at ₹8.38. The server quote, saved order and confirmed mock gateway amount each record ₹176.00. [Quote, order and mock payment evidence](../../.local/gst-inline-evidence/checkout-gst-qa-arithmetic.json)

| Check | Result | Evidence |
| --- | --- | --- |
| Customer Web Cart, Checkout and saved Order Details | **PASS** | Chrome checked the updated build against the disposable PostgreSQL fixture, expanded and collapsed the bill, and verified the payable and saved tax values. The runner also verified invoices, partial and full refunds, and PDF downloads. [Checkout collapsed](../../.local/gst-inline-evidence/customer-web-gst-checkout.png) · [Checkout expanded](../../.local/gst-inline-evidence/customer-web-gst-checkout-expanded.png) · [Saved Order Details expanded](../../.local/gst-inline-evidence/customer-web-gst-order-bill-expanded.png) |
| Customer Android source and Bill Card interaction | **PASS** | Metro served the new Android bundle. A 360 px Chrome run rendered the actual React Native component using React Native Web, loaded the app's Inter fonts and tested expand and collapse with the saved QA quote. [Collapsed component preview](../../.local/gst-inline-evidence/customer-native-card-preview-collapsed.png) · [Expanded component preview](../../.local/gst-inline-evidence/customer-native-card-preview-expanded.png) |
| Customer Android device UI | **BLOCKED** | The physical phone was unavailable. The existing ARM64 development APK installed on the x86-64 emulator but failed to load `libreactnative.so`. A connected phone or an x86-64 development APK is required for this revision's native UI check. |
| Focused regression and type checks | **PASS** | The 17 focused tests and the Web and Customer Android TypeScript checks passed. Cases include mixed, inclusive-only, added-only, zero GST and discounts. |

## Changed files

| Area | Files |
| --- | --- |
| Customer Web | `client/src/components/CartSidebar.tsx`, `client/src/components/CartCard.tsx`, `client/src/hooks/use-cart.ts` |
| Customer Android | `src/presentation/user/screens/CartScreen.tsx`, `src/presentation/user/components/UI.tsx`, `src/core/api/customerCartEstimate.ts` in the `rotihai-user` checkout and the isolated Android development copy |
| Shared quote presentation | `shared/customerCartEstimate.ts` and its matching Android module |
| Tests and documentation | `tests/billing-web.test.cjs`, `tests/gst-billing-live.cjs`, `docs/business-operations/CUSTOMER_BILL_CARD_DESIGN.md`, this report, `docs/business/ROTIHAI_PRICING_MODEL.md`, `docs/business/ROTIHAI_PRICING_CHANGELOG.md` |

The redesign reuses the checkout quote endpoint, cart store and quantity logic, the Android Page and QuantityControl components, the cooking note editors, and the existing Checkout Bill Card, screen and payment flow. Web Cart mutations now pass the selected variant to the existing cart store. Older callers that supply only a product ID retain their prior behavior.

## Screenshots

| Platform | Before | After |
| --- | --- | --- |
| Desktop Web | [Previous Cart](../../.local/gst-billing-evidence/customer-web-polished-collapsed.png) | [Compact Cart](../../.local/gst-billing-evidence/customer-web-compact-cart-after.png), [360 × 640 Cart](../../.local/gst-billing-evidence/customer-web-compact-cart-mobile.png) |
| Physical Android | [Previous Cart](../../.local/gst-billing-evidence/customer-android-polished-collapsed.png) | [Compact Cart](../../.local/gst-billing-evidence/customer-android-compact-cart-after.png), [estimate expanded](../../.local/gst-billing-evidence/customer-android-compact-cart-expanded.png), [full Checkout bill](../../.local/gst-billing-evidence/customer-android-compact-checkout-bill.png), [one item](../../.local/gst-billing-evidence/customer-android-compact-cart-one-item.png), [empty Cart](../../.local/gst-billing-evidence/customer-android-compact-cart-empty.png) |

## Verification

The physical OnePlus used the Customer development app and an isolated loopback PostgreSQL fixture. The Cart and Checkout displayed ₹176.00, with ₹2.38 GST already included and ₹6.00 additional GST. The handset verified the sticky CTA, the estimate disclosure, quantity updates, a saved cooking note, one and two products, item removal and the empty Cart. The handset stopped at Checkout before payment.

Desktop Chrome and 360 × 640 Chrome acceptance use an isolated loopback PostgreSQL fixture. Payment-path checks use the signed mock provider and the ordinary quote and order interfaces. External Cashfree authorization requires authorized Cashfree sandbox access and is outside the mock runs.

## Local GST configuration and running code

| Environment | Verified state |
| --- | --- |
| Normal API on port 5002 | Health returned **local-qa-acceptance**. The checked local environment file enables neither `ROTIHAI_BUSINESS_FINANCE_ENABLED` nor `ROTIHAI_CHECKOUT_GST_ENABLED`. A database-enforced read-only check found zero configured or approved rules and no tax snapshots among 20 recent quotes. |
| Normal Web on port 5174 | Vite served the updated development Cart module with **Estimated delivery fee** and the compact summary. |
| Customer Android development | Metro serves the `codex/gst-billing` worktree. That worktree received the estimated delivery row and compact cooking-note accents. The production-connected checkout was excluded from this pass. |
| Partner development | The existing `codex/gst-partner-finance` worktree includes the scoped commission invoice client and Earnings panel. Partner type checking passed. No Partner integration change was needed for the Customer GST quote. |
| Isolated GST acceptance | The Web runner and physical Android both connected to the same fixture API on host port 55174. The fixture enabled both Finance and Checkout GST and applied independent approved rules for the two items and delivery. |

Normal local checkout GST remains blocked until Finance records effective approved rules covering the actual kitchen, selected products, destination PIN and any charged services, then the approved local pilot is enabled. Saved bills retain their original tax snapshot. No fixture rule or amount was copied into the normal local database.

The actual authorized QA quote returned 15,000 paise for items, 2,000 for delivery, 600 additional GST and a 17,600 payable total. The 238 paise of included GST remained inside the item prices. Total GST recorded was 838 paise. The amount in the saved order and signed mock payment also matched 17,600 paise. [Quote evidence](../../.local/gst-visibility-evidence/checkout-gst-qa-arithmetic.json) · [Local database evidence](../../.local/gst-billing-evidence/checkout-gst-local-config.json) · [Running local endpoints](../../.local/gst-visibility-evidence/local-runtime-audit.json)

**Customer Web PASS.** Desktop and 360 × 640 Chrome exercised the compact cart, confirmed estimate, quantity and note edits, unconfirmed address, removal, empty cart, checkout, actual GST, saved order, invoice, partial and full mock refunds and download actions. [Web Cart](../../.local/gst-visibility-evidence/customer-web-compact-cart-mobile.png) · [Web Checkout](../../.local/gst-visibility-evidence/customer-web-gst-checkout.png) · [Web Order Details](../../.local/gst-visibility-evidence/customer-web-gst-order.png) · [Runner log](../../.local/gst-visibility-final-live.log)

**Physical Customer Android PASS for Cart, Checkout and existing Order Details.** The OnePlus added the two fixture dishes, showed ₹20.00 estimated delivery and ₹176.00 estimated total, then opened Checkout with the same payable amount and verified ₹2.38 included and ₹6.00 additional GST in the expanded detail. The Orders tab opened the same fixture order created by the Web acceptance runner and showed ₹176.00 paid, ₹176.00 refunded and the issued invoice and credit note actions. The handset did not initiate its own payment. [Android Cart](../../.local/gst-visibility-evidence/customer-android-compact-cart-after.png) · [Android Checkout](../../.local/gst-visibility-evidence/customer-android-gst-checkout-expanded.png) · [Android Order Details](../../.local/gst-visibility-evidence/customer-android-gst-order-details.png)

Web/API and both mobile development worktrees passed TypeScript. The 24 focused Web tests passed. The Android journey run passed 32 of 35 tests. The other three reference legacy sign-in helpers absent from this development worktree. Actual synthetic Android OTP sign-in and Cart, Checkout and Order Details passed. The current fixture used zero platform fee. The configured-fee rendering case is covered by the focused billing tests. Live Cashfree and operational GST approval remain blocked.
