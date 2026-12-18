# P3 payment lifecycle

```mermaid
flowchart TD
  A[Pending canonical order] --> B[Reconcile existing attempt]
  B --> C{Retry allowed?}
  C -->|Yes| D[Start or reuse gateway session]
  C -->|No| E[Show saved outcome or review]
  D --> F[Mock or hosted sandbox checkout]
  F --> G[Signed webhook or provider reconciliation]
  G --> H{Reference, INR, amount and identity valid?}
  H -->|No| I[Reject or hold for investigation]
  H -->|Yes| J[Durable receipt]
  J --> K{Expired, cancelled or duplicate?}
  K -->|Duplicate| E
  K -->|Late or closed| I
  K -->|Valid| L[Apply payment once]
  L --> M[Existing release for preparation]
  L --> N[Approved refund request]
  N --> O[Pending, partial or refunded]
```

The order starts pending with the ordinary 30-minute deadline. The existing gateway has one merchant attempt per order and a stable request key. A provider session is distinct from verified payment. A customer screenshot, redirect, text or manual checkbox is insufficient. The existing webhook checks raw bytes and timestamp. Provider/transaction identity and receipt outcome handle duplicate success. A delayed failed attempt cannot demote a settled order. Unknown and authorization-pending results should be reconciled before retry.

COD is unavailable. An unpaid COD order would require a distinct approved kitchen release and collection responsibility. The existing orders API cannot infer this from the UI option. No fake paid state or native WhatsApp payment is used.

## Observed release sequence

The gateway exposed confirmed while the saved payment was paid. Only the normal Confirm to Chef transition made the order visible in the authenticated Partner list. A held refund prevents a subsequent release through the verified receipt route. Operator confirmation is not payment evidence.
