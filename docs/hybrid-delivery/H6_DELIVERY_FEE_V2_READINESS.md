# H6 · Delivery Fee V2 readiness

The existing `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED` selects the server-authoritative ordinary delivery fee. The Admin pricing policy is an auditable record. Runtime activation still requires the environment flag and deployment approval.

| Synthetic food subtotal | V1 with ₹200 threshold | V2 with matching ₹30 slab |
|---|---:|---:|
| ₹100 | ₹30 | ₹30 |
| ₹180 | ₹30 | ₹30 |
| ₹200 | ₹0 | ₹30 |
| ₹220 | ₹0 | ₹30 |
| ₹300 | ₹0 | ₹30 |
| ₹500 | ₹0 | ₹30 |
| ₹1,000 | ₹0 | ₹30 |

V2 uses a positive matching slab. An unmatched, invalid, overlapping or zero rate fails by the existing server rules. Ordinary quotes and order snapshots stay server-authoritative on Web and Mobile. Prepaid subscription amounts and covered drops remain on their separate entitlement path.

The GST registry supports dated, independently approved inclusive or exclusive rules and separate invoice documents. This change leaves checkout tax calculation, GST classification, tax collection and issued invoice data intact. Finance must reconcile representative quotes to approved invoice allocations before a live cutover, including delivery fee treatment. Exclusive collection would require a separately authorized and reviewed change if the saved quote does not already include it.

## Controlled rollout and rollback

1. Inspect actual slab coverage by pincode and billed distance and resolve gaps, overlaps and accidental zero rates. Reconcile approved GST cases and prepaid subscription behavior.
2. On an isolated test backend, turn on V2 alone first. Run matching Web and Mobile quote requests for the seven amounts and check stored order values and replay behavior.
3. Review pilot scope, billing metrics and Support readiness. An authorized deployment can enable V2 independently of Hybrid routing. Leave production Hybrid disabled until the separately reviewed runtime release is implemented.
4. If an authorized release rolls back V2, return the flag to its prior state for new quotes. Allow saved orders to retain their recorded version and amounts. Operations should review in-flight quotes and payment attempts before rolling back. Do not rewrite saved orders or settled balances.

Source [ordinary pricing](../../shared/deliveryUtils.ts) · [quote and insertion](../../server/billing.ts) · [GST registry](../../server/businessGstRegistry.ts) · [GST fixture tests](../../tests/business-operations.test.cjs) · [H7 verification](H7_HYBRID_E2E_TEST_RESULTS.md).
