# Customer invoicing and credit notes

Trigger document preparation from a durable supply event/commercial source and a Finance-approved classification. A payment acknowledgement remains available for support while fiscal issuance has its own state. Provide an invoice per legally appropriate issuer/supply grouping. Include issuer legal data/GSTIN, recipient details when required, legal number, financial year, invoice/supply dates, quantities, taxable values, HSN/SAC, rates, tax components, total and relevant FSSAI references. Use saved evidence for all totals.

An issuer/financial-year/series sequence allocates numbers transactionally with a source unique key. Retries return the original document. Finalized documents and PDF content retain version/hash and protected owner retrieval. Re-render from frozen snapshots only. Platform commission has a separately identified real service, party and contractual basis. No invoice for a fabricated platform fee.

Refund, cancellation and correction flow through reviewed adjustment evidence. Generate credit/debit note against the original document and lines, cumulative quantity/value/tax cap and statutory reporting eligibility. Persist document and reporting status independently of wallet or gateway refund status. Use commercial-only adjustments where the authorized tax treatment requires them.

Customer Web and Customer Mobile place document actions in existing order details. Authorize ownership server-side and support a purpose-scoped guest entitlement. Deny arbitrary order IDs and avoid exposing protected addresses. An applicable e-invoice path awaits genuine IRP response and displays IRN/QR only when received. Keep failure/retry and exception state visible to Finance.
