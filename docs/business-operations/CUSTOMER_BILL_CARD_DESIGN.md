# Customer Bill Card

| Surface | Source | Customer action |
| --- | --- | --- |
| Web Cart and Android Cart | Saved basket food prices, replaced by the current server quote when the confirmed address and basket support quoting | Review the food subtotal and any savings. Open **View estimate** for quoted charges and continue to Checkout. |
| Web checkout and Android checkout | Current server quote and its saved payable amount | Review any refreshed price before placing an order |
| Confirmation and Order Details | Frozen order bill, shown through Web tracking and Android Order Details | Review the amount actually saved |
| Tax invoices and refunds | Issued order documents and confirmed refund receipts | View separate issuer amounts and download available documents |

Cart displays a compact price summary. **Estimated delivery fee** and **Estimated total** require a current server quote for a confirmed address. When a quote is unavailable or expired, Cart shows the food subtotal and explains that delivery and taxes are confirmed at Checkout. The optional estimate disclosure lists each applicable amount from the quote, including GST already included in prices as an informational line. The single-basket Checkout action stays visible below the scrolling cart.

Checkout and Order Details use a reusable Bill Card on each platform. The default card lists Item Total, Delivery Fee, applicable fees and credits, one expandable **GST & Other Charges** row, and **To Pay**. An already paid order uses its recorded receipt total label. Wallet credits and discounts keep their own rows. The current quote schema has no separate packaging fee field. An explicit packaging charge belongs with commercial charges when the backend supplies one.

**View tax breakdown** shows additional GST and its applicable food, delivery and platform components. Tax already in a price appears only as an individual supply line marked **(included in price)**. The collapsed amount shows only the added charge. A completely inclusive bill shows **Included**. A zero-GST bill has no GST charge row. The card uses customer-facing supply labels from the charge type. Statutory item descriptions, rates, classifications, issuer, and CGST, SGST, UTGST or IGST splits remain available in issued tax documents. Amounts are displayed from integer paise without frontend tax calculation.

| Mixed QA basket | Displayed amount |
| --- | ---: |
| Item Total | ₹150.00 |
| Delivery Fee | ₹20.00 |
| Additional GST payable | ₹6.00 |
| To Pay | ₹176.00 |
| GST included in prices, in the expanded breakdown | ₹2.38 |
| Total GST accounted for, in the expanded breakdown | ₹8.38 |

Older orders render their saved totals. A cart can quote the selected delivery area. Checkout verifies the amount for the full delivery address. A downloadable tax invoice appears only after the authorized issuance workflow has produced the corresponding document. Confirmed refunds use the recorded financial entry, including its link to a credit note when one has been issued.
