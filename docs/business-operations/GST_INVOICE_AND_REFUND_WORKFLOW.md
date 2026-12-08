# GST invoice and refund workflow

1. Confirm that the saved order, checkout tax snapshot, captured receipt and payable amount reconcile.
2. Use the existing authorized Finance issuance action. The service uses the captured tax snapshot to validate the taxable amounts, component sums, issuer grouping and delivery date. It preserves the original terms of an issued invoice and stores the generated PDF artifact.
3. Customers open **Bill & Invoice** in Order Details on Web or Android. **Download invoice** appears when an issued invoice is available. A mixed-issuer order can have one Bill Card and several separately issued documents. Each PDF contains the statutory issuer, invoice number, GSTIN and tax breakdown. The document list and the PDF each verify order ownership or the saved guest proof. Synthetic documents also require the authorized isolated QA environment and display **TEST MODE**.
4. Record a provider-confirmed refund through the payment workflow. **Bill & Invoice** displays the recorded refund total after a successful refund and offers a separate download for each issued credit note. The Finance workflow links the adjustment to the original issued document.

Credit-note creation does not allocate an entire mixed-issuer refund to one invoice. This case requires a reviewed allocation before statutory issuance. Exempt-only document policy and IRN-required issuance require their own authorized rules and evidence. Retain all issued originals, payment and refund events, credit notes and digests.

Partner commission records have a separate Partner view scoped to the signed-in chef. Customer-issued documents and Partner commission documents have separate ownership checks.
