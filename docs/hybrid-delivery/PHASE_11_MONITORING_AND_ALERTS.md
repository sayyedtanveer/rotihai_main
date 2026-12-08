# Phase 11 monitoring and alerts

Use the existing order details, audit events, payment evidence, Rider outbox and supervised support channel. This is a setup and observation plan. Critical operational alerts have not been rehearsed.

| Observe | Trigger for review or stop |
| --- | --- |
| Current order assignment and active revision | Two active riders or an old revision progressing. Stop immediately |
| Offer generation, unpublished events, provider ticket/receipt and handset | A queued offer misses the agreed window, expired/no-device outcome or no real receipt. Investigate promptly |
| Customer quote and saved billing | Unexpected zero fee, changed saved payable or duplicate charge. Stop |
| Vendor/rider/subscription ledgers | Duplicate liability, earned total different from approved terms, bank reference mismatch or negative outstanding. Stop |
| Deadlines, disputes, cancellation, Admin order display | Review overdue or divergent state. Escalate before further enrollment |
| Drain and rollback | Stuck worker, manual intervention rejected or discrepancy after flags. Stop |
| Logs and privacy | Record event IDs, timings, codes and scope. Exclude tokens, secrets, complete customer contacts and payloads. |

[Existing review SQL](PHASE_4_DATABASE_REVIEW_ONLY.sql) · [Operational rollback](PHASE_11_ROLLBACK_RUNBOOK.md)
