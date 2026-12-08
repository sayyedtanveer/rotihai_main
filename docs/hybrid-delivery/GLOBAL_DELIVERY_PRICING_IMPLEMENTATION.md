# Global delivery pricing implementation

Delivery Management now opens the existing Delivery Areas master and has views for Global Delivery Pricing, Hotel / Rider Payouts and Coverage Preview. Global Delivery Pricing reads all saved fee slabs, shows the effective customer pricing mode, lists coverage warnings and provides access to the existing legacy overrides. An Admin can stage global slabs while the existing rule is still effective. A Super Admin can approve the customer pricing revision through the existing policy editor.

| Component | Implementation |
| --- | --- |
| Customer pricing selection | Both rollout flags and an effective, approved `customerPricing/default` revision with `rateScope: "global"` and `removeOrdinarySubtotalWaiver: true` are required. |
| Coverage | The server verifies active Delivery Area membership by pincode, verified pickup coordinates, delivery coordinates, active kitchen, any kitchen pincode restrictions and the kitchen's maximum straight-line distance. |
| Fee selection | The existing distance matcher selects an active positive global slab in Global Pricing mode. It uses the current Haversine distance, current road multiplier setting and two-decimal chargeable distance. |
| Quote and order | The quote includes the matched rate, chargeable distance, fee, pricing version, scope and revision. Checkout revalidates the same pricing before order insertion and returns `PRICE_CHANGED` when the reviewed pricing changes. Both existing client quote contracts continue to use the saved paise totals. |
| Payment and refund | The existing payment path binds the amount to the order's reviewed bill. The refund path uses the verified payment and remaining refundable amount. |
| Hybrid and Rider | The existing Hotel policy resolver controls fulfillment, commercial terms, fallback and funding. The existing Rider slabs independently determine configured earnings. The Admin preview labels the amount as the configured payout and avoids promising settlement. |
| Persistence | Existing `delivery_areas`, `delivery_settings`, `delivery_partner_payouts`, `hybrid_delivery_policy_revisions`, `checkout_quotes` and order snapshots are reused. |

The existing Admin settings endpoint has read-only `view=global` and `view=coverage-preview` query modes. A preview uses a selected kitchen, active Delivery Area and valid pincode, with customer coordinates or an explicit straight-line test distance. The proposed preview calculates Global Pricing with V2 while the runtime mode stays unchanged. The current checkout preview shows the effective policy version. The existing Hotel policy preview remains the place to evaluate the Hotel minimum and compensation.

Clients send their existing pin confirmation. A first-time global order needs either confirmation for the request or a matching confirmed address on the authenticated customer's record. A customer can get a quote during pin review. A saved legacy pin may need review before order placement.

The local payment rehearsal found that Node could interpret the stored UTC expiry as local time. PostgreSQL now compares the recorded provider instant with the UTC order expiry. The existing reconciliation rule handles receipts arriving after the expiry.
