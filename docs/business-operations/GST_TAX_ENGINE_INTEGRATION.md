# GST tax engine integration

Checkout uses the existing quote and invoice calculators. The quote contains one versioned tax snapshot with the reviewed rule ID and version, HSN/SAC, tax treatment, place of supply, issuer, taxable amount, and CGST, SGST, UTGST or IGST in paise for each supply. The snapshot also includes totals for GST already in the selling price and GST added to it. The amount added enters the existing bill calculation before wallet credit. Web and Mobile render the amounts sent by the server.

Checkout GST requires `ROTIHAI_CHECKOUT_GST_ENABLED=true` and the existing development Finance pilot. The server resolves approved rules applicable on the delivery date, using the reviewed kitchen, destination PIN, and product or charge mapping. Each supply must resolve to a single rule. Missing or ambiguous mappings block a GST-enabled quote before the customer pays. Tax-inclusive and tax-exclusive lines use the existing integer-paise calculation. Promotion and fulfillment combinations outside the reviewed contract fail closed in the pilot.

An accepted checkout quote drives the payment request and the stored order. A change to the payable amount or the reviewed tax snapshot requires a refreshed quote. Invoice issuance validates the stored breakdown and the receipt before generating documents. Historical orders remain readable without the new snapshot.

Before rollout, Finance must review the seller and place-of-supply facts, inclusive/exclusive price policy, classification and reporting for every enabled type. Subscription advance payments, e-invoicing, mixed-issuer partial adjustments, and Hotel self-delivery treatment require separate acceptance.

The Customer Android `codex/gst-billing` development checkout reconciles added GST before tender and validates that included plus additional GST equals the returned GST total. The expandable bill uses the returned breakdown. The order screen reads the existing authenticated invoice endpoint. Tests cover inclusive and exclusive quote totals and invalid GST summary values. Device and release verification are separate.
