# Partner Finance | implementation and QA handoff

Local branch feature/RH-140-partner-finance from QA 3a173c2. Read [the baseline audit](PARTNER_FINANCE_AUDIT.md) first. This is an incremental candidate. Do not approve for rollout yet.

## Operator guide

1. Use existing Partner onboarding. Select Home Chef or Restaurant / Hotel. Collect the legal constitution and authorized signatory, actual trading name, business address, kitchen location, FSSAI and current tax declaration. Add the two-digit business state. A registered Partner also needs the registration class, effective date, GSTIN and a clean certificate. Use the exclusive end date only when appropriate. No GSTIN is expected for an unregistered declaration. Separate registration for another establishment needs its own review.
2. Review evidence and the latest submitted revision. Keep the normal agreement and approval sequence. Check Partner billing under Documents & compliance or the final step. Activation alone is insufficient for new shared policies. Existing activated Partners with missing facts need an authorized amendment process. Do not edit encrypted records by hand.
3. In Finance → GST & bills → GST Overview, distinguish active Partners, verified profiles and approved charges. Charge labels summarize approved date ranges. They do not prove product, PIN, expiry or fee coverage for a basket. Check each basket in Bill Preview. The old static QA sample has no connection to aggregates.
4. In Tax Rules choose Prepare GST rule. Choose food, delivery, packaging or a supported other checkout classification. Use Shared policy for eligible Partners. Record professional evidence, role, payee, reporting reference, state, registration class, constitution and explicitly eligible Partner types. Reference issuer details remain required by the registry. No legal authority may be inferred from these examples. An independent approval publishes a version for its dates.
5. Open an active shared policy’s details. Apply to a verified Partner, name the individual version, enter dates, select coverage, verify actual issuer and responsibility, preview and submit. A different Finance approver decides again. An unapproved or unassigned policy does not affect checkout. Coordinate the entire product, PIN, delivery and platform scope before first approval. Existing single-rule publication is not atomic across charges. Do not switch an operating Partner over piecemeal.
6. Verify billed lines, not just the dashboard. For paid and delivered orders inspect the stored bill, prepare the invoice and have a different authorized operator issue it. Use the existing approved series, protected PDF and adjustment flows. Review Partner and Rider statements by source. Payment history reflects reconciled statements, not bank confirmation inferred from order status.

## Profile, contracts and authority

The logical PartnerTaxProfile joins chefs.id → one non-rejected Partner case → latest exact legal_identity, business_profile, confirmed_kitchen, tax_profile and fssai_standing revisions. The original agreement and approval stay on the case. Its version is a digest of Partner, type, case and revision vector. Submitted evidence remains sealed. Only a private projection used during validation sees the issuer identity. No new GST document endpoint, profile master table, payment path or order calculator was added.

| Record | Implementation |
|---|---|
| Applicant and assisted tax step | Existing step API also accepts stateCode, registrationType (regular, composition, other), registeredFrom and exclusive registrationUntil. Existing declarations remain readable. Admin readiness adds billingProfile only for eligible Partner cases. |
| GST policy | Existing POST tax-rules accepts facts.policy with partnerType, registration, constitution, stateCode, issuerRole, reporterId, payeeId and tcs. Existing immutable approvals, reviews and evidence still apply. |
| Application | Existing POST tax-rules with checkout and binding containing policyId, policyVersion and profileVersion. Fixed legal facts must match the approved parent. A separate application cannot change its rate. Review any variance as a separate policy. Date interval must be contained. Cross-key approval checks intersect Partner, charge, PIN, product and dates. |
| Quote and invoice | Existing tax lines optionally carry policy reference, issuerId and supplierId. Existing rate, liability, jurisdiction, component and amount fields remain. Only linked quotes add private taxCalculation metadata when persisted, outside quote comparison. Historical invoices use their own frozen evidence. Shared policies and linked applications cannot be selected as ad hoc classifications for untaxed historical orders. |
| GET /api/admin/business-finance/partner-overview | Finance view with invoice_read check. Filters partner, from, until (inclusive report dates), document, payment, settlement. Returns day, rows, invoices, statements, transactions and portfolio-wide exception counts. Profile status filters locally. Date filters apply to record creation, not supply day. A Partner filter excludes unallocated Rider balances. GST totals count original snapshots by liable party and can include unpaid orders. These are not returns, net collections, or platform revenue. |

### Responsibility matrix

| Selection | Authority and limits |
|---|---|
| Partner | Partner ID, verified legal name and registration must match the issuer. Check food licence for food documents. No unregistered GST issuer shortcut. |
| RotiHai or operator | Use the explicit approved issuer and liable entity. Section 9(5) selection requires operator role and matching liable issuer. No assumption that the section applies. |
| Other approved issuer | Only an explicitly reviewed issuer under the existing supported document schema. No new document type can be invented. |
| Commission and adjustments | Use separate invoice classification and evidence. No automatic commission or TCS charge. |
| Statutory review outstanding | TCS review prevents adoption. A professional must determine applicable reporting, collection and remittance. Review reporting and payment entity references on the immutable parent before applying across Partners. |

## Phase status and boundaries

| Phase | Status |
|---|---|
| 0 | Source audit and plan complete. No hosted schema inspection. |
| 1 | Shared classification and dated approval implemented. No automatic supersession of indefinite terms. |
| 2 | Derived profiles and onboarding guidance implemented. Profile verification gates shared adoption. Old independent checkout rules and activation remain compatible. No mass conversion, separate profile suspension or active-case amendment introduced. |
| 3 | Responsibility selection and validation for supported classifications. Statutory collection, specialized documents and legal determination pending. |
| 4 | Canonical quote and immutable references extended. Unsupported scheduled, hybrid and discount combinations retain existing restrictions. |
| 5 | Single-Partner preview and issuer groups reused. Mixed-Partner carts and invoice cancellation pending approved allocation and legal controls. |
| 6 | Portfolio, charge coverage, order snapshots, invoice and statement summaries implemented. No cancellation count without an underlying event. Load testing, pagination and net return reconciliation pending. |
| 7 | Existing frozen financial sources and role decisions preserved, labels clarified. Separate commission tax, incentive, deduction and refund allocation require authoritative source links. |
| 8 | Existing forms and four navigation groups reused. No separate wizard. |
| 9 | Optional index 28 and read-only verification 29 prepared, not executed. |
| 10 | Existing RBAC and approval separation reused. No new grants or cancellation authority. |
| 11 | Local checks below. Hosted and native workflows pending. |

## Manual QA sequence

Review 02, 08–12, 14, 16, 18, 22–23, 26–27 and the actual QA catalog first. No mandatory schema migration or data backfill. Under database-owner control inspect 29 before and after optional 28. Use a standalone concurrent index statement. Expected results after creation are valid and ready, zero invalid links and zero self approvals. Counts by business type are only a declaration inventory. Review any absent profile through onboarding.

Before creating a new policy, full rollback is withdrawal of the candidate code and removal of the optional index only if newly created. Once new facts exist, older strict validators may reject them. Keep the compatible reader and stop further publication until a forward fix is ready. Never delete approved evidence, edit old snapshots or roll back to an incompatible reader.

### Verification record

112 automated checks passed including role, billing, order documents, finance, settlement, templates and new profile and route tests. The route adapter simulates SQL and permission infrastructure, not PostgreSQL locking. A separate headless Chrome component check at 390px used intercepted fixtures and no backend. It covered both types, status filtering, the Partner preview link, template selection and registration controls. No external messages, financial activity or database connection.

Before release execute the following only in authorized QA with synthetic Partners and a separate reviewer.

- Tests 1–7. Prepare and approve two dated policies, attempt self-approval, verify both registration classes and legal types, check wrong issuer, stale profile, scope collision and expired policy. Verify permissions and evidence redaction with restricted accounts.
- Tests 8–14. Compare Admin preview, Customer checkout, payment receipt, Partner order and immutable invoice PDF. Check separate issuers, credit, debit, later rate change, and absence of duplicate series numbers. Mixed Partner checkout must remain unsupported until approved.
- Tests 15–20. Reconcile actual saved Partner and Rider test liabilities, exceptions and role controls. Verify unchanged legacy quotes, draft restoration, native screens and concurrency. No real payout. Stop on any changed historic bill or discrepancy.

Outstanding decisions include coverage cutover, who may amend active profiles, how to close open-ended periods, Partner-issued documents for unregistered suppliers, approved issuer references, collection, remittance, cancellations and multi-Partner allocation. Release remains on hold.
