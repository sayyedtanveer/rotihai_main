# O5 Settlement management

**Status: partially implemented and release BLOCKED.**

The settlement workspace freezes Partner/Rider payee and period statements from existing legacy payout rows, Phase 7 managed food/delivery liabilities and subscription Rider earning events. Unique source links prevent two statements claiming the same liability. Existing reversals and paid components are read from the authoritative source. Statement approval requires a second Finance operator and rereads source balances. Held and failed decisions append history. A paid decision requires the existing ledger amounts and independently checked bank evidence to reconcile. This workflow never creates a bank transfer or duplicates accrual.

Finance can group independently approved statements into an immutable payout run. The reference is idempotent for the same maker and membership, and each statement belongs to at most one run. The run status is calculated from its statement decisions. Bank posting and verified payment evidence still come through the existing payout paths. Additional approved deductions, legacy Rider earnings outside the covered ledgers, and superseding frozen statements after a source change remain open. Bank matching and the Finance operating procedure require sign-off.

The legacy Chef payout report excludes orders with incomplete saved supplier prices from displayed food earnings and price difference totals. It flags them for review and skips creating any new payout from incomplete evidence. Saved payouts, managed delivery ledger entries, and independently verified financial evidence retain their existing meaning. No commercial agreement or statutory deduction rule was revised.
