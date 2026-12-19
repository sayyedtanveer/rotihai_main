# P6 development checkpoint · 19 December 2026

The owner authorized parallel work during Meta recovery and a feature branch push after local verification. The backend changes extend 9a3fa2f. The companion Customer App starts from the published c7e6fed. The local Customer main checkout contains an additional commit and unrelated staged and unstaged work. Reconcile that checkout separately before integration. QA-only mock overrides on 491ce3e are outside this checkpoint.

## Implementation by requirement

|Scope|Delivered for local review|Boundary|
|---|---|---|
|P6.1–2 · WA-01,02,22|Embedded Signup or local demo, tenant-bound permission and number checks, single-use authorization, renewal through reconnect, pause and revocation. Expired proof rejected. Revoke clears nonce, verification and expiry.|No hotel token entry. The access token from proof is discarded. The existing pilot reads a server secret reference on use. Real grant renewal, provider-side revocation and coexistence require authorized Meta assets.|
|P6.3–5 · WA-03–08,16,23|Admin and Partner configuration, hours and support preferences, printable QR colour presets, copyable ordering link only for active verified numbers. Existing interactive ordering and checkout remain authoritative.|No public mock number. External catalog sync, hosted Flows and custom logo uploads are outside the approved deterministic path.|
|P6.6–8 · WA-20,24|Versioned fixed, usage and blended simulations. Select plan status and feature list, inspect trial and allowance consumption, adjustment history and order-event reconciliation. Draft history cannot mask an older effective version. No commercial collection, deduction or tax rule was introduced.|No entitlement denial, automated suspension, live invoice posting or prorating without owner and finance decisions.|
|P6.9 · WA-18,24|Count distinct converting cart conversations in the period. Report missing provider costs separately. Check metered order references against tenant, customer, amount, channel and delivery evidence.|Does not infer net profit, repeat customer identity, unmetered orders or missing receipts.|
|P6.10 · WA-01,14,18|Round-robin inbound claim per worker for commerce, earlier sender work protected by the existing query, database locks and scoped queue status. Reuse bounded retries, ambiguous-delivery hold and lease logic.|No cluster-wide fairness guarantee. Review the measured limits before a pilot.|
|Customer sign-in · WA-06|Customer App now uses an explicit verification challenge instead of retired phone-only login endpoints. Guest access stays unauthenticated. A server-controlled SMS option defaults off. Existing web, Partner, Rider and local simulator contracts remain available.|Separate from WhatsApp order identity. No saved account addresses, repeat orders or COD.|

## Data and rollback

No new database schema. The original Direct 09–12 installation remains a manual release prerequisite. Local verification rehearses 11 and reads 12 in an outer transaction that rolls back. The QA business switch table already accepts text identifiers. A missing customerSms row reads as OFF, and the first authorized change inserts the row with enabled=false in the same transaction as the revision check, update and immutable audit. Existing installations keep all thirteen original choices.

Disable the SMS option, stop new WhatsApp login challenges using the server gate, and revert both releases to compatible revisions if necessary. Keep the inactive switch and history. Pause the affected hotel connections before any worker rollback, reconcile payments and pending messages, and keep existing orders and refunds accessible. Never automatically retry uncertain deliveries. No deployment, hosted SQL, app distribution or provider changes accompany this checkpoint.

Companion Customer App commit d4b3ed30e188a4a410703b98dc2ec9eb7d3b1cb8 includes the OTP client, device header, API error handling, navigator, sign-in screens and focused tests. No unrelated native work or generated assets are part of this change.
