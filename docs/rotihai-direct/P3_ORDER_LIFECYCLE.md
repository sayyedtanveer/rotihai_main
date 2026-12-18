# P3 order lifecycle

```mermaid
flowchart TD
  A[READY_FOR_CHECKOUT] --> B[Private expiring URL in mock reply]
  B --> C[Verified customer and matching phone on account]
  C --> D[Lock conversation and claim checkout]
  D --> E[Read current menu and issue account quote]
  E --> F{Eligible method available?}
  F -->|No| G[Do not create order]
  F -->|Online| H[Confirm bill, address and updates]
  H --> I{Review still valid?}
  I -->|No| E
  I -->|Yes| J[Canonical order and mapping commit together]
  J --> K[Payment pending]
  K --> L[Verified receipt]
  L --> M[Existing confirmation and Partner broadcast]
  M --> N[Kitchen accepts or rejects]
  N --> O[Existing fulfillment or refund review]
```

The checkout token is 32 random bytes encoded as hex. Its HMAC lookup, conversation version, connection configuration version, cart revision, live kitchen membership, authenticated user and expiry are checked on the server. Opening the page alone cannot create an order. Any basket or quote conflict needs another review. The same owner can recover a submitted reference after a lost response. A new cart must obtain its own review.

A unique checkout reference determines the billing idempotency key. The transaction locks checkout and conversation rows. insertBilledOrder serializes quote consumption, reprices and enrolls the existing delivery policy. Order ID, quote, paid status and item values are never accepted from the chat. The mapped order owns the immutable billing snapshot. The consumed session is cleared. The order remains pending until authoritative payment and normal release.

The kitchen projection removes personal contact, delivery location and payment proof. Partner order reads and actions gate Direct on confirmed payment. Tracking requires customer ownership. The normal unpaid cancellation route checks the Direct owner. A paid cancellation or rejection stays subject to existing policy and reconciliation. No automatic refund or duplicate delivery job.

## Admin guard regression

An unpaid status anomaly was preserved in the synthetic run. The regular Admin Orders page now blocks manual progression before payment release and links to the scoped Direct list. Use [regression tests](../../tests/direct-admin-release.test.cjs) to check manual status, legacy approval, reassignments and missing evidence.
