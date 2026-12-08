# Consolidated Business Operations readiness

**Production release: NO-GO.** Admin integration, the pilot Finance workflow and the migration package are in source. No deployment, push, automatic release migrations or production financial flags were used.

| Area | Exact status |
| --- | --- |
| O0.5 security | Implemented for tested paths. Release blocked on distributed caches, coordinated clients, role and bank evidence configuration. |
| O1/O2 Admin visibility | The existing console now exposes the six requested views. Missing schema and disabled writes are explicit. True external evidence verification and physical-device acceptance remain blocked. |
| O3 GST | Implemented effective rule registry and dual approval with calculator integration in invoice preparation. Live tax and checkout changes have no approved configuration. |
| O4 invoices | Controlled drafts, numbering, PDF, credit/refund and commercial note paths exist. Separate issuers, live IRP, full Unicode and native downloads are open. |
| O5 statements | Existing sources can be frozen, independently approved, grouped into payout runs and reconciled against verified payment evidence. Bank release, general deductions and statement supersession remain open. |
| O6 Admin operations | Queue and document/statement counters are database-backed. Statutory reporting and full exception population still need approval and integration. |

## Required SQL and configuration

The DBA should inventory the target and execute only outstanding scripts in the [manual SQL order](BUSINESS_OPERATIONS_ALL_MIGRATIONS.md). The Finance write pilot uses a development or test environment, `ROTIHAI_BUSINESS_FINANCE_ENABLED=true` and named maker/checker grants. Issuance additionally requires `ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED=true` and an approved issuer, fiscal year and series. Onboarding uses `ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true` and `ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true` in the approved development/test pilot, with a managed `ROTIHAI_ONBOARDING_EVIDENCE_KEY` for readiness and evidence.

## Required approvals

Operations must authorize invitation handling, evidence scanning and retention, identity and compliance checks, onboarding agreements and Partner/Rider acceptance. Security and release owners must confirm cache invalidation and device behavior. Finance and the CA must approve live tax treatment, issuer and invoice rules, deductibility, bank evidence, posting and reconciliation. Keep issuance and settlement writes in the pilot until the open workflow and integration gaps are resolved.

## Reports

- [O0.5 security](O05_SECURITY_FINAL_STATUS.md)
- [O1/O2 Admin verification](O1_O2_ADMIN_UI_VERIFICATION.md) and [release blockers](O1_O2_RELEASE_BLOCKERS.md)
- [O3 GST](O3_GST_IMPLEMENTATION.md) and [O4 invoicing](O4_INVOICING_IMPLEMENTATION.md)
- [O5 settlements](O5_SETTLEMENT_IMPLEMENTATION.md) and [O6 Admin operations](O6_ADMIN_OPERATIONS_IMPLEMENTATION.md)
- [Ordered SQL](BUSINESS_OPERATIONS_ALL_MIGRATIONS.md) and [test results](BUSINESS_OPERATIONS_FINAL_TEST_RESULTS.md)
