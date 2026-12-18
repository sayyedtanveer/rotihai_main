# P3 security update • controlling findings

The current local verification profile requires a signed mock sender paired with the exact verified OTP customer, phone, hotel and run. The profile rejects production and hosted markers, nonlocal DB overrides, proxy ambiguity, external credentials, mismatched schema and expiry. Only this context installs the simulator and local payment routes. Incoming signatures, receipt matching and run identity remain mandatory. This is a source and test finding, never a production probe.

Verified in the [runtime record](P3_RUNTIME_TEST_EVIDENCE.md): swapped identities, invalid payment signature, inaccurate totals, repeat confirms, replayed payment, disabled operator and hotel isolation. The pre-fix general Admin status path could produce a confirmed order status without payment. New guards reject status progression, delivery assignment, manual merchant evidence, legacy approval and cross-hotel reassignment. Tests do not prove absence of every race between admin release, refund and cancellation. Anomalous historical rows require operator reconciliation.

Local profile only: shared housekeeping is skipped. Admin queue counts are bounded to fixture connections. Underlying general Admin APIs retain their established privileges. A/B share an environment enable switch. The independent connection's own record and activity counts were preserved.

Outside this attested profile, secure sender-to-account linkage remains unresolved. Do not activate hosted checkout, saved addresses, repeat ordering or live payments. No customer credentials, private links or payment signatures belong in Git. Recheck TTL, retention, key rotation, review outcomes and role revocation before launch.

## Earlier security assessment • historical only

# P3 security and identity review

**Production identity binding remains incomplete.** Findings are from source inspection and fixture regression. No account, address, order or live checkout was queried.

|Control|Current evidence and gap|
|---|---|
|Capability generation|server/direct/checkout.ts offer uses randomBytes(32), 256 random bits encoded as 64 hex characters. Lookup uses a secret HMAC over a checkout-specific prefix. The raw link also exists inside the encrypted outgoing payload and in the receiving client.|
|Expiry|Minimum of session and quote deadline at issue. Server checks window, expiry, version, config and active context before submission and checks expiry again before insertion. Completed submissions return the same owner reference on replay before expiry checks. Treat this as recovery, not blanket token invalidation.|
|Claim and races|A verified account's review locks conversation and checkout and sets customer_id and review_id. Competing different owners should be denied. Same-account reviews can repeat and replace review proof. A new offer on the same unsubmitted revision rotates the capability and clears the customer binding. It is not a strict one-use login token. Validate real competing claims after manual installation.|
|Customer authentication|server/userAuth.ts requireUser and verifyToken check signed verified-phone access. storage.getUser must return the same phone. This proves the logged-in account phone only. The synthetic sender is a test identifier behind a signed mock webhook. No authenticated comparison establishes that the WhatsApp sender controls that account phone.|
|Transfer before claim|A forwarded token could let a different authenticated holder claim first and see this conversation's address and cart. The owner check protects already claimed rows only. Do not enable with real customer data. Require sender-to-account proof before returning a precise address.|
|Session fixation|A fresh capability, connection and session version, cart revision and account-specific HMAC proof reduce stale use. Require fresh OTP or explicit step-up bound to a challenge delivered to the same sender, expiry, connection, account and checkout. Atomically consume it, reject a second account, rotate after any account change and invalidate old claims on revocation. Do not infer linkage from an inbound phone or bearer link.|
|Exposure|The initial token is a URL fragment so it is absent from the HTTP request target. client/src/pages/DirectCheckout.tsx keeps it in the fragment until successful submission, then replaces it with a tracking reference. History, copied links, extensions, analytics and request-body logging remain risks. The token enters POST JSON. No claim of end-to-end log redaction. Before rollout scrub the fragment immediately, exclude third-party scripts and telemetry, require no-referrer and no-store on the page, redact bodies, and test browser history, error reports and network logs.|
|Consent and tracking|Confirmation requires addressConfirmed and updates true and records consent_at. It does not record consent copy version, independent opt-out or withdrawal. Tracking checks customer, order, chef and channel. The opaque UUID is an identifier, never authorization. Review authenticated SDK return and all legacy history, notification and payment routes before production.|
|Retention|Encrypted session and outbox are subject to P1/P2 sweeps. Unsubmitted mappings are removed after expiry plus a day. Submitted mappings and canonical address, quote and order data persist. No final retention, legal hold or deletion approval. Test expired ciphertext, old failed intents and key rotation.|
|Concurrency and notifications|Unique order, review and cart mappings, row locks and billing keys provide layered duplicate protection. Gateway receipt verification remains authoritative. Current notice worker polls the latest state. Short-lived changes can coalesce, queued notices can become stale and last_notice alone is not an immutable event ledger. Test crash and duplicate delivery before acceptance.|

## Required before synthetic acceptance

Prebind the exact test sender and mock OTP account in an owner-approved run manifest. Check the pair before exposing review fields. Ensure the credentials and isolation controls in [payment profile review](P3_PAYMENT_PROFILE_REVIEW.md) fail closed. Verify two customers and two hotels, including forwarded and reissued tokens. No saved address retrieval, automatic account linking or repeat orders. Native UI and production security remain unverified.
