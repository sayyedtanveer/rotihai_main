# Phase 6 proposed pilot and rollback

**Decision: hold the pilot.** Current evidence supports a controlled verification rehearsal using synthetic accounts. PostgreSQL locking, live handset push with approved test credentials, production Rider sign-in, complete hotel food settlement and subscription rider compensation remain open. The existing enrollment guard continues to permit managed order enrollment only in an approved nonproduction configuration. A later customer-facing pilot requires a separate founder authorization and a reviewed release design.

## Proposed pilot after prerequisites

- Select one eligible restaurant, one approved pincode, two trained test rider accounts and a designated Admin reviewer. Use confirmed product and selected-variant agreed values, a saved hotel minimum, a separately approved hotel delivery compensation and a fixed ceiling for rider shortfall funding.
- Rehearse ten synthetic drops across approved hotel and platform routes, including one conflict, one timeout and one dispute. Run Home Chef and prepaid subscription controls separately to verify their existing behavior. Compare the original customer bill and entitlements line by line after every action.
- Start a subsequent limited customer pilot only after all critical readiness rows pass, the product/Finance and Operations owners sign off, and the founder approves the cohort, timeframe and maximum order count. Proposed scope for that later approval is one hotel, one pincode and up to ten accepted managed orders in a supervised service window.
- Before any pilot, name the incident operator, Finance reviewer, hotel escalation contact, Android/iOS test owners and rollback authority. Have an approved test-only notification identity, an agreed retention SOP and a separate isolated sandbox payment configuration. [Evidence SOP](PHASE_6_HOTEL_PROOF_OPERATIONS_SOP.md) · [Native verification](PHASE_6_NATIVE_DEVICE_PUSH_RESULTS.md)

## Controls and stop criteria

Track enrollment and rollback versions, accepted and expired offers, timeouts, 409 rate, assignment revisions, pending or anomalous entitlements, duplicate payment references, undelivered notices and reconciliation mismatches. Keep raw household details, bearer tokens, signing secrets and provider credentials out of operational logs. For held cases capture the order reference, enabled flags, immutable quote ID, audit revision and responsible role.

Stop on a second active assignment or earning, a changed saved customer payable, a missing audit event, a payout reference conflict, unauthorized access to private data, unresolved delivery proof, or consecutive offers missing their required notification. Preserve and review the affected records before resuming.

## Rollback sequence

1. Pause new managed enrollment with the independent runtime flag. Keep the pricing V2 decision independent. Any change to the fee flag affects future quote decisions and requires customer review for incompatible unplaced quotes.
2. Record current managed orders, execution revisions and entitlement states. Keep the compatible code and database guards available while draining them. An existing marked order retains its saved pricing and managed settlement path. A restarted worker with the runtime flag off stops automatically processing managed deadlines and queued offers, so an authorized Admin uses the existing timeout, expiry, retry and review actions as needed. [Database scenario J](PHASE_6_DATABASE_CONCURRENCY_RESULTS.md)
3. Restrict dispatch activity during the incident, preserve event history, and resolve each pending assignment and entitlement through its existing authorized route. Never recreate a managed order as a legacy order or rerun original payments.
4. Review delivery and financial differences against original quote IDs and verified references. Take an approved backup and verify restore on isolated infrastructure before any migration reversal. An active execution or linked billing quote must remain available. Migrations and snapshot guards require a reviewed rollback plan.
5. Reopen only after the failure is reproduced in an isolated test, the fix passes the readiness checklist, and the responsible owners and founder approve. [Phase 6 assessment](PHASE_6_READINESS_REPORT.md)
