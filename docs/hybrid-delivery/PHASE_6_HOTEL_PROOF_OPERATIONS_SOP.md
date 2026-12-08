# Phase 6 proposed hotel delivery evidence SOP

Status **pending founder approval**. The existing [managed order sheet](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) records commitment, pickup, dispute and a verified reference. Phase 6 also requires explicit Admin attestation in the [HTTP command](../../server/hybridDeliveryRoutes.ts). The application has no evidence upload, photo, OTP, PIN or location-proof workflow.

## Roles and acceptable evidence

| Role | Permitted responsibility |
| --- | --- |
| Authorized partner staff | Record the current hotel courier commitment and pickup after food is prepared. Submit supporting evidence to an approved restricted support channel and provide a reference linked to the order. |
| Authorized Admin or Manager | Match evidence to the order, recipient acknowledgment and reported handoff. Record a dispute or verify completion through the existing order sheet. Use a reviewer independent of the delivering hotel. |
| Super Admin | Authorize verified payout/refund reconciliation references using the existing Super Admin endpoint. Review disputed, mistaken, duplicated or already-paid cases and approve any financial correction. |
| Support | Register customer disputes and failed delivery reports in the designated restricted channel. Escalate to Admin. |

For the pilot, accept a documented acknowledgment from the customer through an existing authorized support channel, or an existing courier's delivery record with independently corroborated handoff. The record must identify the order, delivery time and evidence custodian and allow a reviewer to verify it without publishing private account details. A courier commitment, pickup reference, self-attestation, or opaque reference alone cannot establish customer receipt. Specify the approved external evidence store and access list before testing. Place a reference only in the application.

## Review sequence

1. Open the managed order. Match the order ID and current kitchen to the saved hotel commitment. Confirm the food readiness and pickup milestones. The confirmation timer and active route are authoritative.
2. Consult the approved evidence source. Match the actual handoff and review any unresolved customer dispute or failed delivery. If evidence is missing, conflicting or inconclusive, use **Dispute hotel evidence** after pickup and record the reason. Leave completion pending.
3. Once evidence is accepted, enter the verified reference, affirm that review occurred, and submit **Verify hotel delivery**. Refresh after any revision conflict and reread the current route. The server requires an authorized operator, active hotel route, confirmed pickup and explicit review attestation.
4. Confirm the existing event and entitlement state. Hotel delivery compensation becomes earned at authorized verified completion and payable according to approved policy and the saved snapshot. A zero-extra-compensation route earns zero delivery compensation. Agreed food obligation is reviewed separately. The confirmation action performs no transfer.
5. For a disputed or failed delivery before pickup, use only the route controls allowed by the current state. For failure after pickup, escalate to Admin for cancellation, refund and compensation review under the approved policy. Do not dispatch a second route for the same active delivery. Preserve the original customer bill and audit events.
6. For a mistaken approval, freeze any new payment against the affected entitlement in the manual review process. Super Admin and Finance inspect the latest revision, original proof and verified financial reference. Use the existing authorized adjustment path only for an eligible documented correction. The state machine exposes no general “undo completion” or stand-alone payout clawback. Escalate unsupported cases before promising recovery or editing a paid record. [Reconciliation controls](../../shared/hybridDeliveryExecution.ts)

## Retention and escalation

Propose retaining supporting evidence in the approved restricted system for 90 days after the case closes, with a hold while a dispute, reversal, audit or provider inquiry remains open. This is a pilot proposal. Founder and Operations must approve the retention period, support channel, evidence custodian and access before pilot execution. The append-only application audit event and saved bill stay under the existing financial retention plan. Limit evidence access and record each review or dispute under the reviewer's account.
