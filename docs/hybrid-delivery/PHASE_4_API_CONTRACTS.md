# Phase 4 backend API contracts

The existing authentication headers and role middleware remain authoritative. A marked order has `billingSnapshot.hybridDeliveryVersion=1`. For managed changes, use the current `expectedRevision` and a stable `operationId` of 8–160 allowed characters. Rider requests can alternatively use the existing `Idempotency-Key` header. A repeated identical action returns the current saved result. Another action using the same operation ID or a stale revision returns 409. Refresh the order on conflict and obtain a new operation ID for a new intent. Unmarked orders retain their current request bodies and workflow.

## Partner

| Request | Managed behavior |
| --- | --- |
| `GET /api/partner/orders/:orderId/hybrid-delivery` | Owning kitchen receives current revision, preparation and route state, authorized options, deadlines, agreed subtotal and minimum, and its own hotel entitlement. |
| `POST /api/partner/orders/:orderId/accept` | Confirmed payment only. Body includes operation metadata and optional `deliveryRoute` of `hotel` or `platform`. Acceptance starts preparation and starts the hotel clock or routes to approved fallback. |
| `PATCH /api/partner/orders/:orderId/status` | Submit `status: "prepared"` with operation metadata. Keeps the assigned rider and preparation facts intact. |
| `POST /api/partner/orders/:orderId/reject` | Submit a reason with operation metadata before accepting preparation. Closes the order and keeps payment handling on the existing verified refund path. |
| `POST /api/partner/orders/:orderId/hybrid-delivery` | Supports `confirm_hotel`, `request_platform`, and `hotel_pickup`. Pickup requires the same saved commitment reference and prepared food. |

```json
{
  "expectedRevision": 1,
  "operationId": "hotel-confirm-01",
  "command": {
    "type": "confirm_hotel",
    "commitmentReference": "restaurant-dispatch-472"
  }
}
```

The result includes `route: "hotel_confirmed"`, `expectedRevision: 2` and a pending hotel entitlement if applicable. A hotel commitment requires an authenticated owner, the current revision and an open window. Completion requires separate authorized evidence from Admin after pickup.

## RotiHai rider

Current rider GET endpoints list only the managed offers and assignments the rider can access. Existing claim, accept, reject, pickup and deliver POST paths remain the entry points. Managed requests include `expectedRevision`, `operationId`, and `assignmentRevision` for everything after claim. Claim places the order in the current rider's assignment. Accept, pickup and delivery require this same current assignee and token. The rider earnings view uses the earned managed entitlement and its reversals. Available-order and notification payloads omit household details and commercial terms.

```json
{
  "expectedRevision": 5,
  "assignmentRevision": 3,
  "operationId": "rider-pickup-001"
}
```

An attempted claim with an expired offer, unavailable rider, rider outside configured coverage, or a competing winner returns a conflict. A stale token cannot earn a payout.

## Admin and reconciliation

| Request | Authorization and managed result |
| --- | --- |
| `GET /api/admin/orders/:orderId/hybrid-delivery` | Admin or manager. Returns saved policy and rate snapshot, assignment and preparation state, customer payment status and reconciliation. |
| `POST /api/admin/orders/:orderId/assign` | Admin or manager. Supply `deliveryPersonId`, `reason` and operation metadata. Supports authorized assignment or replacement before pickup. |
| `POST /api/admin/orders/:orderId/hybrid-delivery` | Admin or manager. Supports `ready`, `request_platform`, `retry_platform`, `timeout`, `expire_offer`, `cancel` and `complete_hotel`. Timeout commands require that the relevant deadline is due. |
| `POST /api/admin/orders/:orderId/hybrid-delivery/reconciliation` | Super Admin. Records an externally verified payment, delivery refund or entitlement adjustment. No transfer is initiated by this endpoint. |

```json
{
  "expectedRevision": 4,
  "operationId": "managed-completion-472",
  "command": {
    "type": "complete_hotel",
    "evidenceReference": "signed-delivery-proof-472"
  }
}
```

For `record_paid`, supply `reference: "bank:<verified-reference>"`. For `record_refund`, supply `reference`, `amountPaise`, `reverseEntitlementPaise`, and `reason`. A `gateway:<refund UUID>` must refer to a successful same-order gateway refund covering that delivery portion. A `merchant:<verified-reference>` is a Super Admin attestation for external verification. Mixed gateway and merchant refund sources need separate review. A zero delivery refund with an entitlement reversal uses `adjustment:<authorized-reference>`. The original customer total remains the payment record. The managed customer cancellation path requires the authenticated owner for an unpaid order. Guest or paid cancellations require operator review.

## Phase 5 clients

- Partner Web/Mobile need authorized delivery options, explicit preparation and delivery actions, the server deadline, commitment/pickup reference entry, and exception/conflict handling.
- Rider clients need revision-aware claim and assignment requests, refresh on conflict, and offer-expiry handling. Existing browser/WebSocket offer transport can be reused. Native managed offer delivery needs revision-aware push support before rollout.
- Admin needs access to verified hotel proof review, manually verified reconciliation and support actions. Implementation stores evidence references. Operators still need an approved evidence and dispute procedure.

[Partner actions](../../server/partnerRoutes.ts) · [Admin actions](../../server/adminRoutes.ts) · [Managed endpoints](../../server/hybridDeliveryRoutes.ts) · [Rider endpoints](../../server/deliveryRoutes.ts) · [Transactions and reference validation](../../server/hybridDeliveryEngine.ts) · [Assignment details](./PHASE_4_ASSIGNMENT_STATE_MACHINE.md) · [Finance](./PHASE_4_FINANCIAL_RECONCILIATION.md)
