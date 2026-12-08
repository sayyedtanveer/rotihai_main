# Business operations readiness

**Release decision: NO-GO.** O0 repository audit is complete. The development-only onboarding preview can create and review drafts for existing inactive Partners and Riders, records a revisioned event history, and has a mode-aware checklist. A standalone GST calculation module resolves an effective version and computes exact paise against supplied classifications. The calculator is not connected to customer checkout or invoice issuance.

## Open release gates

| Gate | Owner and required evidence |
| --- | --- |
| Approved disposable PostgreSQL test | Authorized target and fixture manifest; reviewed application of the manual draft schema; concurrency, replay, rollback and access checks. |
| Private evidence and bank verification | Security/Operations approve protected capture, access, retention, permissions, and authoritative bank/KYC evidence. Independent bank approval and payout release are required. |
| Secure Partner/Rider activation | Complete approval workflow and coordinated eligibility checks across dispatch, subscriptions and push. Preserve working assignments and existing configured policies. |
| Residential address privacy | Existing public chef payloads and consumers need a coordinated server, Customer Web/Mobile and Rider rollout that preserves delivery estimation and authorized pickup. |
| Legal and financial decisions | Finance/CA approve RotiHai-specific supply classification, GST issuer, liability, dates, discount/rounding, registrations, TDS/TCS, e-invoicing and credit treatment. |
| Fiscal documents, statements and reporting | Implement and verify issuance, document numbering/PDF, ledger-linked statement/payout workflows, maker/checker, reporting exceptions, and browser/mobile acceptance. |
| Legacy finance access | Address broad paid-marking role authorization as part of controlled legacy migration. Verify payer evidence before recording successful runs. |

No existing database was contacted. No SQL was applied, providers called, runtime flags enabled, deployment made, or commit created. Mobile repositories were audited/tested without source changes. The scoped implementation and remaining test work are indexed in [the BRD](BUSINESS_OPERATIONS_BRD.md), [migration inventory](DATABASE_MIGRATION_INVENTORY.md) and [results](BUSINESS_OPERATIONS_TEST_RESULTS.md).
