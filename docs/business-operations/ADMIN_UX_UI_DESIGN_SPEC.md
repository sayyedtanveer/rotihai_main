# Admin operations and finance UX specification

Extend the existing AdminLayout and route registry. Put Partner Applications, Active Partners, Rider Applications, Active Riders, Compliance Reviews and Agreements in Business Operations. Place Customer Invoices, Credit/Debit Notes, Partner Statements, Rider Statements, Payout Runs, Tax Rules, GST/TDS Reports and Reconciliation Exceptions in Finance. Reuse current Chefs, Partners, Delivery Settings, Reports and Payments views where they already own the underlying record.

## Queues and details

Use dense, keyboard-navigable tables with status, owner, source, last change, ageing and stable filters. On narrow screens expose a list with the same fields and actions. Persist case form steps and resume state. Use a single detail workspace with summary, task checklist and timeline. Private preview has a clear access state and opens within the workspace. Show missing evidence and correction detail at the field. Keep reviewer actions contextual, with optimistic lock conflict recovery and clear success/error feedback. Show a sticky reconciled amount and source/approval summary on financial details. Reuse existing theme, typography and focus behavior.

| Metric | Database-backed definition |
| --- | --- |
| Pending applications and average review time | In-progress cases grouped by subject, plus duration from first review start to terminal decision within window |
| Missing documents and compliance exceptions | Applicable open requirements from current evidence version and unresolved review findings |
| Eligible Partner/Rider count | Approved decision, complete effective prerequisites and pending activation, filtered by entity and service scope |
| Failed invoice and tax reconciliation | Failed/unresolved document attempts and mismatches among approved supply, tax, invoice and export snapshots |
| Settlement mismatches/pending payouts/bank failures | Current reconciliation exception, eligible approved run awaiting evidence, and failed or unmatched bank events |

Provide loading, empty, denied, field validation, stale, and retry states. Use visible labels, status text with color, meaningful focus return and screen reader live feedback. Keep identity/bank values masked within permission-scoped routes. Partner and Rider Mobile show a compact checklist, actionable corrections, terms and statement amount/status in their existing navigators.
