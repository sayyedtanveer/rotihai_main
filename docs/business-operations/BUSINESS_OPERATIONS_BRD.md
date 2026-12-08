# RotiHai business operations BRD

The platform needs a traceable route from Partner or Rider intake to controlled activation, and from an existing order or delivery to accurate fiscal documents, statements, and verified payment. Admin owns review queues. Partners and Riders act on their own applications and statements. Customers download authorized documents for their own orders. Finance owns tax and payout decisions.

## Phase gates

| Phase | Outcome | Release evidence |
| --- | --- | --- |
| O0 | Repository-wide inventory and reuse decisions | Signed review of gaps, dependencies, and existing tests |
| O1 | Partner legal, kitchen, bank, and agreement readiness | Home Chef and Hotel cases, correction and audit trail, scoped evidence access and dispatch compatibility |
| O2 | Rider identity, mode-aware checks, terms and availability integration | Non-motor and motor cases, blocked pending/revoked evidence, assignment and push regressions |
| O3 | Approved date-specific supply rules and immutable tax calculations | Finance/CA approval with real supplier facts, rule/version coverage and paise reconciliation |
| O4 | Authorized tax documents and linked adjustments | Concurrency, numbering, issuer, PDF retrieval, guest ownership, credit limits and IRN handling |
| O5 | Payee statements and controlled payout workflow | Source-to-statement and bank evidence reconciliation, separate authorizers, idempotent retries |
| O6 | Admin queues/reporting and cross-client readiness | Accessible screens, database-backed indicators and regression matrix |

Core constraints are no new vendor/rider masters, no second delivery policy or liabilities engine, no inferred GST from vendor labels, and no reclassification of historical charge snapshots. Existing active records require an explicit rollout decision with uncovered records inventoried. Applicant corrections must preserve archived decisions and invalidate affected approvals. Sensitive evidence has scoped access, masked views, verifiable provenance, encryption, purpose and retention. Production activation depends on the appropriate approval and audited migration process.

See [O0 business requirements](00_BUSINESS_REQUIREMENTS.md), [integration map](00_SYSTEM_INTEGRATION_MAP.md), and [final readiness](FINAL_BUSINESS_OPERATIONS_READINESS.md).
