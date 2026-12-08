# Phase 4 hybrid delivery financial reconciliation

A managed order keeps the reviewed customer bill from Phase 3. Its private execution snapshot stores the approved policy versions, selected customer rate, agreed product and variant basis, restaurant minimum, hotel compensation option and authorized platform fallback terms. The snapshot and linked quote ID are recorded with the order. The original line prices, payable and customer tender remain billing records. [Order insertion](../../server/billing.ts), [policy and price snapshot](../../server/hybridDeliveryPolicyResolver.ts), [durability constraints](../../migrations/20261203_hybrid_delivery_runtime.sql).

## Amounts and calculations

All amounts below use integer paise in the implementation. Hotel threshold evaluation compares agreed item and selected variant values multiplied by quantities, using the snapshot retained from the Phase 3 private quote. Customer selling markups, discounts, wallet credits and retail subtotal stay on the reviewed customer pricing path. An absent or ambiguous selected variant price makes the hotel basis unavailable to self-delivery. This phase adds no parent-price approximation or new tax amount. [Phase 3 pricing basis](./PHASE_3_PRICING_IMPLEMENTATION.md), [resolver](../../server/hybridDeliveryPolicyResolver.ts).

| Delivery outcome | Customer fee billed | Hotel delivery amount | Platform rider amount | Gross balance before any collected funding |
| --- | ---: | ---: | ---: | ---: |
| Below minimum and hotel fulfills, independently approved payout | ₹30 | ₹25 | ₹0 | ₹5 |
| Minimum met and hotel fulfills | ₹30 | ₹0 | ₹0 | ₹30 |
| Authorized platform rider fulfills at saved rider rate | ₹30 | ₹0 | ₹22 | ₹8 |
| Authorized platform fallback fulfills at ₹35, with a sufficient verified funding policy | ₹30 | ₹0 | ₹35 | −₹5 |

The gross balance calculation uses the originally billed delivery component, minus recorded delivery refunds, minus the currently effective earned hotel or rider entitlement. A positive funding shortfall is permitted only under the pinned funding sponsor, payout ceiling and shortfall cap. Internal platform sponsorship records authorized exposure and cannot increase recognized revenue. Any authorized external support is shown separately from the gross balance and is conditional on collection. Actual customer collections, gateway fees, tax, partner food payout and independently settled funding require their own supporting records. [Exact reconciliation function](../../shared/hybridDeliveryExecution.ts).

## Entitlement and payment controls

1. Hotel confirmation, or platform assignment to the current rider, creates one pending delivery entitlement. An eligible fallback or replacement removes the former pending route from the current execution and records the resulting state in audit history. Before completion, there is no earned delivery amount.
2. Hotel delivery earns the pinned hotel amount after the owning partner records pickup and an authorized Admin or Manager records verified delivery evidence. Platform delivery earns only for the current rider after authorized acceptance, pickup and completion. Zero compensation above a restaurant minimum is an earned zero obligation and cannot be recorded as a payout. Admin controls are operation-specific and enforce the existing authentication.
3. The Super Admin reconciliation endpoint records an already verified payout reference against the computed earned amount. It records the payable net of any prior reversals. It does not create a bank transfer, debit a wallet, or post a customer charge. The operator must verify the external payment evidence before attestation.
4. A delivery-component refund is a separate event. A `gateway:<refund-id>` reference must identify a successful refund for the same order with sufficient amount. A `merchant:<reference>` identifies external evidence verified by the Super Admin. The endpoint records only the amount attributable to delivery and any authorized entitlement reversal. It does not initiate a refund or change original bill columns. Total delivery refunds cannot exceed the billed delivery fee. Reversals cannot exceed the remaining earned amount. An entitlement already paid keeps its paid amount visible while the reversal is separately recorded for recovery or accounting.
5. Exact retries share the order and operation ID. Reference uniqueness prevents recording one external payout or refund reference twice in its operation category. Status, assignment, and entitlement are updated under the same order transaction, with recorded command and actor. Legacy partner payout and rider settlement behavior for orders outside the managed rollout remains separate.

[Financial API and Super Admin gate](../../server/hybridDeliveryRoutes.ts), [financial reference validation](../../server/hybridDeliveryEngine.ts), [snapshot and event constraints](../../migrations/20261203_hybrid_delivery_runtime.sql).

## Verification and remaining controls

The 11 database-free reducer checks cover the ₹25/₹22/₹35 earning examples, exclusive entitlements, capped funding, cancellation before and after pickup, partial and full delivery adjustments, and preserving the original billed fee and payable. PostgreSQL integration and real provider reconciliation were unexecuted. No funds were transferred and no external payment reference was submitted. The runtime stays off by default, and the separately approved pricing and migration prerequisites are required for a managed test rollout.

Before financial activation, verify settlement evidence procedures, merchant-versus-gateway reference separation, recovery of paid reversals, and support treatment after pickup. Authorize accountant reconciliation of externally funded shortfalls without treating internal allocations as new revenue. The current Admin endpoint provides a protected accounting record and is not a substitute for a reviewed payments ledger or real settlement workflow. [Database-free tests](../../tests/hybrid-delivery-execution.test.cjs).
