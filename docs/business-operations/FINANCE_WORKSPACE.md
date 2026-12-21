# Finance & Tax administration

## Audit and gap analysis

QA baseline c5ad26c. The AdminBusinessFinance page owns 14 views. The previous generic request box parsed JSON for GST, customer and commercial invoices, adjustments and statement creation. Simple operations required copying IDs, with no saved form, preview or review notes. Long tables obscured the next action and reset input after success. Bill Preview and Official Updates already had task-specific controls. Subscription Rider Settlement and legacy payout reconciliation are separate operational tools. Their posted liabilities remain the source of truth.

Reviewed the existing Finance access layer, GST registry, official publication monitor, invoice snapshots and rendering, settlement routes, pricing model, managed permission map, schema 08–11 and 22. Existing independent approvals, overlap guard, named permissions, receipt checks, discount allocation, document series, frozen balance checks and payment proof remain authoritative. The gaps were authoring, resumable work, protected supporting documents, withdrawal and independent rejection. No second ledger, tax engine or payout path was introduced.

## Operator guide

1. In GST Overview open Tax Rules → Prepare GST rule. Select a template. Use the signed classification and issuer register. Never infer taxability from a kitchen name.
2. Enter effective dates and select the jurisdiction, liability, tax, discount and evidence details. End dates exclude the specified day. For checkout select kitchen, PIN codes and menu items. Check coverage of every applicable product and nonzero fee before the first approval.
3. Save draft to resume the latest private working copy per preparation action. Attach the PDF again after a reload. Preview, use Edit details to correct entries, then submit. A draft alone does not affect orders.
4. In recent records open View details and history. Another authorized operator can start review, reject with reasons or approve against a legal reference. Approval publishes the version for its dates. Future records show scheduled status. After the exclusive end date they expire. To amend, create a new version using the original rule name and non-overlapping dates. Withdraw only pending submissions. An open-ended approved rule requires a separately authorized closure policy before replacement. Do not rename it to evade overlap checks.
5. Check the customer basket in Bill Preview. Compare the saved order, receipt and invoice. Official Updates highlights source changes for manual assessment. No source check automatically changes tax.
6. Use Customer Invoices for delivered orders. Use Partner Commission Invoices for a separate contract fee. In Credit/Debit Notes choose the issued invoice, then a confirmed refund for credit or documented charge for debit. A different operator issues the permanent number using an authorized series. Download the issued PDF from history. For invoice or reporting exceptions inspect the source and remedy it before retrying.
7. Freeze Partner Statements from legacy payout IDs or hybrid order IDs. Freeze Rider Statements from hybrid order or subscription drop IDs. Open the frozen lines and event history before taking a decision. Group approved statements in Payout Runs. Independent approval is followed by actual reconciliation in the existing payout tool. Resolve discrepancies at source. Payment History shows paid statements only.

## Version 1 catalogue

The typed template definitions in client/src/lib/financeTemplates.ts control fields, examples, options and request mapping. FinanceForm renders input, preview, edit and result from the same definitions. Changes to the catalogue require code review. Submitted tax facts retain the template key and revision. The server validates source domains, dated versions and issuer/tax compatibility. Finance specialists verify the contents and authenticity of the referenced document.

| Template | Applicable fields and boundaries |
| --- | --- |
| Food supply | Restaurant service with FSSAI or packaged goods. Checkout uses the selected supplier kitchen and products. |
| Platform commission | Commercial invoice classification, separate from the customer platform fee. |
| Delivery service | Reviewed delivery service, optional checkout charge coverage without product IDs. |
| Packaging and additional charges | Existing packaged goods or platform service only. New fee types require a separate business decision. |
| Credit or debit adjustment | Approved debit classification for the original supply. Credit inherits its original lines and refund. |
| Other approved scenario | Existing supported classifications only. No arbitrary rate or category fallback. |

Required common fields include stable name, version, start, HSN/SAC, supplier, issuer details, GSTIN, liability, tax components, combined percentage, price treatment, section 9(5), ITC, IRN, discounts, source notification, HTTPS reference, effective date and justification. End and supporting PDF are optional. New commercial adjustments need a PDF or archived SHA-256 reference. Structured statement forms require a payee, date interval and at least one source. The service resolves amounts.

## Access and lifecycle

| Capability | Responsibilities |
| --- | --- |
| finance.view | Lists, bill preview and authorized evidence access |
| finance.prepare | Own preparation drafts, tax submissions and withdrawals, source checks, invoice preparation, freeze or supersede, create runs |
| finance.approve | Independent review, rejection, tax approval, statement decisions and payout run approval |
| finance.execute | Issue another maker’s document or reconcile a paid statement against proof |

Existing legacy permission grants and pilot gates still apply. Decisions are submitted directly after preview, never saved as reusable approvals. Roles do not waive maker separation. Existing invoice issuance and paid history are immutable. Statement corrections use supersession. A generic cancellation of an issued invoice or paid run is unsupported.

## API and database

Under /api/admin/business-finance, GET and POST drafts/:operation use the authenticated actor and a revision check. One encrypted draft per preparation form is retained. Zero starts a new draft. A stale revision returns 409. POST tax-rules/:id/review records reviewing or rejected with a reason. POST tax-rules/:id/cancel records maker withdrawal. Existing approval is the sole publication operation. GET evidence/:id downloads a verified private PDF. Tax and commercial preparation accept an optional base64 PDF up to 2 MB. Server validation and screening run before encrypted storage in the same transaction. The sealed original is bound to its evidence ID and uploader. No file is written to browser storage. Access requires the existing evidence encryption key and working PDF scanner. These are Finance records in PostgreSQL, distinct from case-scoped onboarding objects.

Run database/manual-migrations/business-operations/26_FINANCE_WORKSPACE.sql once after the existing Finance schema, using its owner. Run 27_VERIFY_FINANCE_WORKSPACE.sql and expect 3 protected tables, 4 triggers, 0 conflicts. Verify the service role can access the protected tables. No backfill. On failure roll back the open transaction and investigate. For release rollback pause new Finance writes and preserve the tables, guard triggers and encryption key. Keep a compatible facts parser for versions containing documentation. Older strict parsers reject that field. Never drop evidence or remove closed-rule guards.

## Evidence and acceptance

Disposable PostgreSQL and Chrome used synthetic records and mock payments. Tests cover template selection, required fields, stale drafts, preview and editing, independent review, rejected approvals, quote arithmetic, invoice issuance, credit notes, refund and settlement. The settlement fixture seeds delivery and the Partner liability. It does not exercise a bank. The operator reported the QA migration verified. Hosted QA acceptance remains partial. No production acceptance is implied.

### Hosted QA · 21 December 2026

PR #136 merged into QA at c210578. Render QA returned 200 with the matching revision and the deployed page displayed the new transaction selector. Signed-in QA Admin opened all 14 views. This navigation check does not certify every write or list query.

The test maker selected Platform commission GST and saved a private draft. Reload restored revision 1 and its rule name, rate and reason. The maker attached RH136-Finance-QA.pdf, previewed, edited the justification and submitted a synthetic invoice-only version. It appeared under Submitted for review. ClamAV 1.5.5 reported clean. The original and retrieved 631-byte document had the same SHA-256, aacc98ca0a8ade09202e2aee8d43e93d17bde5cb72f56725797625831ba26ec0. The maker withdrew the submission and the reason remained visible. No checkout rule or payment was activated.

Follow-up RH-137 addresses a misleading empty browser file control after Edit details, preserves the open confirmation after draft completion and removes repeated classification fields. No further SQL is needed.

Local coverage includes 86 passing billing, role and template checks, plus a focused 390px Finance test. The older full browser smoke stopped at the separate onboarding Overview heading. The focused test verifies disabled issuance and payout grouping against an intercepted API. Hosted checker approval, invoice issuance and paid settlement remain unverified. The dummy notification reference and rate are test data only.

### Finding a task in Finance

All 14 links are still available. Only the selected group shows its tools.

- GST & bills — start with Bill Preview for a customer question. Tax Rules is for changes in coverage or rates. GST Overview and Official Updates support review.
- Invoices — prepare the appropriate customer or Partner invoice. Use Credit/Debit Notes only for corrections.
- Payouts — start with Partner or Rider Statements. Use Payout Runs after approval and Payment History after reconciliation.
- Issues to resolve — check invoice, reporting and reconciliation exceptions when investigating discrepancies.

On the hosted QA frontend only, Bill Preview shows a fixed example before kitchen selection. ₹200 of food plus 5% additional GST gives ₹210. Expand GST & Other Charges to see Food GST. Selecting a kitchen clears the sample. The actual preview requires the basket and serviceable address as before. The example does not create a rule or change customer checkout.
