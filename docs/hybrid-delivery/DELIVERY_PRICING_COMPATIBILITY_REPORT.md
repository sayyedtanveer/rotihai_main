# Delivery pricing compatibility

| Condition | Fee precedence |
| --- | --- |
| Fee V2 flag disabled | Legacy fee logic. Use the applicable exact-pincode slab first, then the matching global slab. Apply the existing subtotal-waiver rules. |
| Fee V2 flag enabled without an effective global approval or with the global flag off | Use the exact-pincode slab first, then the matching global slab. V2 charges the selected positive fee at every ordinary subtotal. |
| Both flags enabled and the effective customer pricing policy approves Global Pricing | Check the existing Delivery Areas mapping and vendor restrictions. Select one matching active positive global slab. Scoped rates are retained and excluded from this calculation. |

Fee ranges match against chargeable distance rounded to hundredths of a kilometre. Newly configured slabs should use consecutive hundredths, for example an upper bound of 2.00 followed by a lower bound of 2.01. A legacy shared endpoint goes to the lower slab. Ambiguous overlaps and invalid pricing stop checkout through controlled errors. A missing slab or out-of-radius destination also stops checkout.

Existing approved policies with no `rateScope` continue to use pincode-first pricing. Pending and future revisions follow the existing effective-date selection. Rollback restores the compatibility mode. A quote issued under a changed price, scope or effective revision must be reviewed again before a new order is saved. Previously placed orders keep their recorded bills, including while their existing payment or refund is pending.

| Existing behavior | Compatibility |
| --- | --- |
| Home Chef and Hotel delivery | Home Chef uses the existing platform Rider flow. Hotel selection and compensation follow accepted agreements, commercial minimum, readiness and existing fallback rules. |
| Payouts | The customer fee is separate from existing Rider earnings, Hotel compensation and settlement evidence. Existing payout slabs can be global or pincode-specific under their own precedence. |
| Coupons, wallet and credit | The same server quote reconciliation and reservation rules apply. A subtotal-based waiver is distinct from a coupon or a credit. |
| GST and invoice | Existing approved treatment, issuer selection and immutable issued invoices continue to use saved financial inputs. |
| Subscriptions | Prepaid delivery and the existing subscription Rider settlement path continue through their own flows. |
| Address pin | Global order submission requires a confirmed map pin. The Web and Mobile checkout flows already provide a way to confirm the delivery point. |

The global gate and pricing policy are independent of the Hybrid runtime gate. Hotel self-delivery can be evaluated when the existing Hybrid runtime is explicitly enabled for the environment.
