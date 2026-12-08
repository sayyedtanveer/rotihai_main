# Approved Hybrid Delivery business rules

Source of approval is the founder’s audit brief. Amounts below are examples from the synthetic audit. Keep customer fee, hotel compensation, rider compensation and hotel food earnings distinct.

| Rule | Approved behavior | Current implementation |
|---|---|---|
| Home Chef | Accept and prepare food. RotiHai delivers. Apply the configured ordinary delivery fee. | Server rejects a Home Chef self-delivery policy and sends Home Chef orders down the existing platform route. With V2 off, V1 can still waive the fee. |
| Hotel eligibility | Require eligible vendor classification, individual opt-in, accepted delivery terms and approved readiness. | The Admin policy and runtime enforce classification and a vendor override. The Hybrid resolver only handles `restaurant`, even though Admin can configure extra business-type keys. It does not require Partner acceptance or delivery readiness. |
| Eligible food subtotal | Compare agreed food value against the contractual minimum, for example ₹200. | Resolver validates pricing lines against the stored quote and compares the agreed subtotal in paise. The customer cart total and delivery fee do not determine the threshold. |
| Hotel self-delivery below minimum | Pay the configured amount upon verified completion when enabled. | Cap and optional customer-slab override are configurable. Runtime only offers a route when the amount is no more than the customer fee. Fixture ₹180 food, ₹30 customer fee and ₹25 hotel entitlement earned. |
| Hotel self-delivery at/above minimum | Default to ₹0 extra. Charge the applicable customer fee independently. | ₹0 is fixed in the resolver, with no exception field for a negotiated nonzero amount. Fixture ₹220 food, ₹30 customer fee and ₹0 hotel entitlement earned. |
| Rider fallback | Offer to eligible riders when authorized by the hotel arrangement. Food acceptance can stand while dispatch is pending. | Saved policy must authorize fallback and fund its independently configured rider slab and any permitted shortfall. Latest rider and assignment revision own the route. A claim creates a pending entitlement. Completion earns it. |
| Declining self-delivery | Preserve an accepted food order and surface lack of a route separately. | Before pickup the Partner can request authorized fallback or report a delivery issue. Without authorization the order goes into exception and food acceptance stays recorded. |
| Covered subscription | Preserve prepaid delivery and account for the Rider separately. | Dedicated agreement and drop ledger are independent of ordinary checkout and the hotel minimum. |

The acceptance buttons currently choose an initial lane when accepting food. A separate confirmation records the hotel rider’s delivery commitment. Before pickup, a valid fallback withdraws the hotel lane. After pickup, the route cannot be switched by the Partner.

Evidence [Home/vendor policy validation](../../shared/hybridDeliveryPolicy.ts#L137) · [hotel eligibility and amounts](../../server/hybridDeliveryPolicyResolver.ts#L212) · [acceptance and fallback reducer](../../shared/hybridDeliveryExecution.ts#L247) · [subscription settlement](../../server/subscriptionRiderSettlement.ts#L23) · [scenario results](HYBRID_DELIVERY_RIDER_FALLBACK_E2E.md).
