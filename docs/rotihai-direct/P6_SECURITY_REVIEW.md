# P6 security review

## Identity and transport

The Customer App requests an explicit channel after reading uncached options. Only a missing route on an older server selects compatibility behavior on error. A deployment with WhatsApp enabled but a stale or invalid managed switch snapshot pauses sign-in. The existing customer code switch remains the master control. The fallback control governs explicit SMS fallback in the Customer App. It does not disable phone-only callers on the legacy SMS contract.

The WhatsApp path requires the verified test environment, allowlisted recipient, approved sender configuration and account-specific template. The code is random, six digits and checked against a keyed digest of the customer phone, session and code. The template carries only the login code. Never record this payload or place it in the order outbox. Five-minute expiry, five attempts, single use, per-device/IP limits and a shared per-phone cooldown apply. SMS requires the current WhatsApp challenge or a short-lived failed-delivery ticket. The ticket cannot verify an identity. Requests in flight exclude verification. Successful replacement invalidates earlier codes.

Review before wider rollout: shared rate limits and challenge persistence across instances, approved provider assets, SMS eligibility and real handset evidence. Require a fresh session after changing the rollout flag. No authentication token, OTP or business identifier is part of the public options response.

## Hotels and finance

Commerce dashboard access uses the existing Admin or Partner guard and connection scope. The queue query gets only IDs from the scoped page. Adjustment history omits actor identifiers. Reconciliation reports aggregate counts without disclosing customer or order details. Authorization rejection, stale edits, cross-hotel access and replay cases are in the linked test. Revocation disables the platform link locally. Do not deregister the phone or import chats during recovery.

The commercial preview is non-posting. It cannot set customer prices, release an order, alter an invoice, transfer funds or suspend an existing obligation. A full independent security review, recovery rehearsal, real credential lifecycle and authenticated staff UAT remain release prerequisites.
