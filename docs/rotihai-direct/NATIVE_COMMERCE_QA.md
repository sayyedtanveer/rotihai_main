# RotiHai Direct · Partner catalog QA review

Scope: RH-167, backend QA base 2391336, Partner QA base 8f74cf2. Review builds only. No changes to hosted records, production, OTP, products, GST, payments or sender credentials.

## Decision and existing behavior

| Requirement | Existing behavior | Gap | Enhancement | Evidence |
|---|---|---|---|---|
| Routing | Signed webhook, allowlisted QA recipients and assignment time, per-connection encrypted sessions and outbox | One shared business profile | Dedicated QA binding and one authorized catalog per WABA, phone, chef and connection | Local isolation tests. Shared profile isolation still needs devices |
| Products | Partner-managed products, variants, photos, discounts, stock and kitchen schedule | No Meta replication | Existing worker reconciles eligible items with stable per-variant retailer IDs | Synthetic Graph and disposable PostgreSQL |
| Cart | Per-item options and #171 numbered shortcut | No native order decoding | Signed order replaces cart after checks. Exact item-name quantities and original shortcut supported | Fixture only |
| Address | Session reuse, text and location | Delimiters | Static Flow template and signed reply with session token. Fallback accepts one field per line | Mock response only |
| Billing | issueQuote and second reprice on confirmation | Native amounts untrusted | Retain current price, stock, quantity and serviceability gates. Quote shows partner, address, unit and line prices, aggregate additional GST and delivery | Mock quote. Separate delivery tax breakdown not added |
| Retention | Session-bound guest | No secure customer linking | Repeat order and marketplace addresses remain hidden. No new persistent customer identity | By design |
| Partner and Admin | Existing Direct setup and commerce | No per-connection feedback | Last successful check and action hints. Super Admin only discovery | Type checks and local component test |
| Onboarding | Existing Meta pilot, shared tester routes, conditional embedded signup | Asset consent and account eligibility unresolved | Authorized catalog discovery and ownership checks, one-time guide. No automatic creation or linking on an unverified account | Blocked for live QA |

## Research and applicability

- [JioMart demonstration](https://about.fb.com/news/2022/08/shop-on-whatsapp-with-jiomart/) demonstrates catalog browsing, a single cart and in-chat payment. RotiHai stops at quote confirmation.
- [MonkMagic](https://monkmagic.in/) and [Heritage Foods](https://www.heritagefoods.in/) public pages were reviewed. Neither page established a verifiable end-to-end WhatsApp selection or reorder sequence. No assertions about their private flows.
- [Meta inventory](https://developers.facebook.com/documentation/business-messaging/whatsapp/catalogs/upload-inventory) specifies a single catalog per account hierarchy. Filtering a message alone cannot isolate menus. [Commerce settings](https://developers.facebook.com/documentation/business-messaging/whatsapp/catalogs/set-commerce-settings) describe the storefront icon and profile preview. Require hidden visibility and cart enabled. Still check forwarded links, product details, old carts and profile on both clients before exposure.
- [Business catalogs](https://developers.facebook.com/docs/marketing-api/reference/business/owned_product_catalogs/) supports discovery and creation by authorized businesses. [WABA product catalogs](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/product_catalogs/) supports GET and POST with catalog_id. An eligible business can authorize a reusable catalog. Business consent, asset permissions, category compliance and any verification or review stay with the owner and Meta. When access is unavailable use WhatsApp Manager once. Do not blindly retry a create or replace an existing link.
- [Product creation](https://developers.facebook.com/docs/marketing-api/reference/product-catalog/products/) and [updates](https://developers.facebook.com/docs/marketing-api/reference/product-item/) use integer minor units. [Single](https://developers.facebook.com/documentation/business-messaging/whatsapp/catalogs/single-product-messages) and [multi-product](https://developers.facebook.com/documentation/business-messaging/whatsapp/catalogs/multi-product-messages) formats use retailer IDs. The pilot sends one section with up to 30 products. Larger or partly ineligible menus keep legacy browsing. Meta owns the quantity UI. The current backend accepts ten distinct lines. [Order payload](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/order) prices never set the bill.
- [WhatsApp Flows](https://developers.facebook.com/docs/whatsapp/flows/), [sending a Flow](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/sendingaflow), [endpoint requirements](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/guides/implementingyourflowendpoint). The supplied English draft uses Form, TextInput and Footer, navigate and complete. No dynamic data endpoint. Data exchange would require separately registered public keys and encrypted endpoint handling. Validate and preview in the correct WABA. Permission to publish was not verified. Hindi and Hinglish chat remain available, separate localized Flow assets are pending.
- [Meta pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) depends on market, account policy, window and message category. Verify actual current rate card and eligible allowance before enabling. No paid sends, subscription or new infrastructure. No verified account-specific fee quote for catalog creation or Flow publishing. Existing database, Graph request quota, hosting CPU and network remain costs.

## Operator checklist and isolation gate

1. In [QA WhatsApp Manager](https://business.facebook.com/latest/whatsapp_manager/phone_numbers?business_id=377895647609003&asset_id=1062909810155142) the sender ending 0821 was Connected, Catalogue disabled. Flows showed message quality and business verification requirements. The UI alone does not prove an API denial. Do not change the OTP token. Have the owner check messaging, WhatsApp business management, business asset and catalog management grants. Never paste secrets in chat.
2. Confirm a dedicated QA catalog owned by that authorized business and an isolated test WABA. Reuse only an empty or compatible RotiHai-managed catalog. Review all five tester routes. No second kitchen on the same visible catalog. Keep showcase disabled until isolation proven. If Meta cannot isolate access, use a dedicated test sender instead and preserve the shared text route.
3. After separate release and SQL approval only, run 15 and 16 in QA. Require protected=true and invalid_bindings=0. Do not repeat 13/14. DIRECT_META_CATALOG_QA is off by default. Only enable on verified QA after schema checks. Use the existing DIRECT_CATALOG_TOKEN only. Catalog access never falls back to OTP credentials. Keep rollout off for read-only preflight. Existing Direct activation and send controls still apply.
4. Admin Direct commerce → Check WhatsApp catalog → Check linked catalog. GET /api/admin/whatsapp/commerce/:id/catalog is read-only. Approve ownership, the actual QA chef and connection, written compliance approval and eligible category IDs. An operator must fill and review authorize-catalog-qa.sql once. It refuses blank authorization and never creates kitchens. No auto-reassignment, automatic catalog creation, live link changes or manual product duplication. Product changes are picked up via periodic reconciliation. Only the approved QA binding is in scope.
5. Inspect sync status, then read back prices, descriptions, images, variants and availability in Commerce Manager. Snapshot before editing. Temporarily edit a QA price, create a test item and two variants in an approved category, disable and restore availability, then restore the original price and archive the test item. Verify Meta after each sync. Never exercise this against another partner. Simulate a provider failure only in a fixture. No live product was changed during this review.
6. If eligible, validate address-flow.qa.json in Meta, configure the approved address_flow ID and separately enable showcase for that binding after isolation review. On Android and iPhone check profile and catalog visibility from a second routed tester. With ••5103 mapped to Kira send Hi, Order food, edit the quantities, submit one cart, complete address, share location and confirm current quote. Verify signed webhook correlation, same-session updates, another tester’s cart, unavailable items and changed prices. Stop before payment. Compare actual clients and time each step.
7. Rollback by switching off DIRECT_META_CATALOG_QA, reviewing queued sends, disabling the binding and reverting both PRs if needed. Keep the evidence table. Remote catalog changes are not automatically reversed by a code rollback. Restore QA products while authorized sync is still controlled or have the catalog owner restore them. Check profile visibility separately.

## Implementation limits

- QA pilot only. One claimed binding per sweep using lease, SKIP LOCKED, 10 writes per run and capped retry delay. No real thousand-partner load claim. Production needs dedicated partner consent, WABA-aware credentials, independent ownership verification, revocation and a throughput plan before reuse.
- Polls current Direct-eligible menu. Ineligible and removed rows previously managed by this catalog become out of stock. Stable item hashes include partner and catalog. Foreign rows stop writes. Comparison uses the RotiHai custom label and availability. External edits that preserve the label, same-URL image replacements and provider-side review delays need separate drift verification. Accepted Graph responses alone do not prove WhatsApp visibility.
- Only verified dedicated catalogs with public HTTPS photos, descriptions, approved categories and sellable items participate. Eligibility is a prefilter, not legal clearance. A changed catalog fingerprint falls back to chat while syncing. Confirmed prices come from the billing engine.
- The lightweight partner-only web route would require scoped short-lived access and isolated navigation. It was not implemented. P7, new COD and online payments remain on hold.

## Measurements and verdict

Fixture: 10 plain rotis, 2 parathas, one half and one full paneer. Six Kira QA rows were previously observed without Half/Full. A 100-run in-memory replay used a stub quote, no provider latency. Actions count logical selections and messages including location, not operating-system taps or device screens.

| Path | Cart selections + messages | Quote selections + messages | Median cart / quote processing |
|---|---:|---:|---:|
| Existing individual selection | 15 + 5 | 18 + 7 | 5.27 / 6.90 ms |
| Existing #171 codes | 2 + 2 | 5 + 4 | 0.84 / 2.11 ms |
| Exact product names | 2 + 2 | 5 + 4 | 0.99 / 2.32 ms |

The shortcut saved 80% of logical cart actions versus individual selection, 0% versus #171. No device timing, native tap count, live receipt, signed real order or real final quote has been verified here. The 50% native improvement target remains open.

Native Catalog and Flows BLOCKED for live use. Customer UX, isolation and QA PARTIALLY READY. Production and paid order creation NOT READY. No production or hosted SQL changes.

## Follow-up QA evidence and release hold

Backend b67e8a7 was healthy before the follow-up. The active 0821 sender belongs to WABA 1062909810155142. Manager showed Catalogue disabled. The QA system user has catalog 1727371738989054, but that grant does not establish a WABA link or a valid token. The 8724 sender belongs to a different multi-number WABA 4430960163852866 with catalog 1016043804503644. Both catalogs have the same name. Do not change their links or expose a shared storefront. The additional sender has a rejected display name. Free messaging eligibility is unverified.

After manual migration 15 and verification 16 expect true, 0, 0, 0 on an empty binding table. Use only the first SELECT in authorize-catalog-qa.sql and compare the route with Admin. Stop on a mismatch. Confirm credential remediation, asset rights and category approval. Supply the missing Laccha Paratha image through ordinary QA product management. Do not enable native sync before isolation review. Leave customer native menus off during controlled reconciliation. A public product URL or a forwarded product card can escape local session checks. Require device evidence for other tester, business profile, catalog icon, forwarded links and old carts before general use.

Four-item fixture, 100 runs through quote, excluding final acceptance and phone typing time. Ordinary path 18 taps and 7 messages, previous short codes 5 taps and 4 messages, guided names 3 taps and 4 messages. Location counts as one message. These are local state transitions. Actual native cart taps, delivery latency and Android/iOS rendering remain unknown. Kira currently has six menu rows including three separate packs and no structured variants. Test variants in fixtures until a real authorized variant is available. No new product master was created.

## QA follow-up for the empty Graph result

Manager showed the correct catalog on 0821 while the Graph product_catalogs edge returned no visible rows. Do not disconnect it. The QA Admin check now queries the same credential for permission status, sender visibility and commerce settings. Unknown means the read could not establish the answer. Do not enable sync on an empty edge. Revert this follow-up to restore the previous diagnostic and all-photo requirement. No migration or credential change.

A missing image alone no longer blocks a scoped photo menu. Full menu opens the existing text menu and invalidates the previous native selection. Customer-visible native IDs must match the reconciled subset. Category, tenant, stock, freshness, price and rollout checks still apply. Verified in direct-native.test.ts using fixtures. Device test pending.

### Empty catalog troubleshooting

The QA Admin check reports the scopes listed in the [Meta product catalogs reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/product_catalogs/). On an empty or failed v25 lookup it compares a read-only v27 lookup using the same Direct credential. A visible v27 result never authorizes writes. HTTP status and numeric Graph codes are safe for the operator to share. Unknown scope means inconclusive. Do not rotate OTP credentials or reconnect an existing link based on this check alone.
