# Phase 5 financial acceptance tests

The managed engine reads the saved customer charge and payable, private agreed food basis, independent route compensation and approved funding from the execution snapshot. It exposes [reconciliation](../../shared/hybridDeliveryExecution.ts) and [role-scoped views](../../server/hybridRiderView.ts). The [Admin review](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) formats those amounts. Partner Mobile and Rider Mobile reuse the authoritative data and render currency. The legacy earnings presentation retains its existing scheduled history behavior.

| Fixture | Saved customer delivery charge | Earned hotel delivery | Earned platform rider | Gross delivery balance | Database-free test |
| --- | ---: | ---: | ---: | ---: | --- |
| A. Hotel below minimum with approved self-delivery compensation | ₹30 | ₹25 | ₹0 | ₹5 | Pass |
| B. Hotel at or above minimum and self-delivers | ₹30 | ₹0 | ₹0 | ₹30 | Pass |
| C. Approved platform rider completes the delivery | ₹30 | ₹0 | ₹22 | ₹8 | Pass |
| D. Approved rider payout above customer delivery charge | ₹30 | ₹0 | ₹35 | −₹5 before funding | Pass |

These are gross delivery balances before costs and taxes. Example D opens an offer only with valid saved authorization, funding sponsor and cap. Internal subsidy does not increase the gross balance. External funding collection remains a separate fact. Food payout stays independent in all four cases. [Execution test fixtures](../../tests/hybrid-delivery-execution.test.cjs)

Mocked coverage includes no earnings before authorized completion, exclusive entitlement across fallback, stale-assignment rejection, exact operation replay, zero-pay settlement protection, paid reference and refund reconciliation behavior, and saved bills through quote and wallet regression checks. A verified adjustment can reduce the earned allocation without editing the original customer charge or creating an extra payout. [Engine adapter fixtures](../../tests/hybrid-delivery-engine.test.cjs) · [Phase 3 compatibility](../../tests/phase3-pricing-compatibility.test.cjs)

No provider transfer, charge, refund, historical repricing, or live financial data change was exercised. PostgreSQL checks for locking, financial references and immutable snapshots are [blocked pending a disposable database](PHASE_5_DB_CONCURRENCY_RESULTS.md).
