# Proposed architecture • subject to approval

Keep one Express deployment and one commerce domain. Introduce a bounded Direct module with an official provider adapter, durable event handlers and scoped read models. P1 uses an in-memory fake transport for deterministic provider responses and a durable store for application events. No live transport enabled.

```mermaid
flowchart LR
  In[Signed callback] --> Verify[Raw verification and routing]
  Verify --> DB[(PostgreSQL inbox)]
  DB --> Worker[Session worker]
  Worker --> Catalog[Catalog and serviceability]
  Worker --> Checkout[Shared quote and order command]
  Checkout --> Pay[Existing gateway and refunds]
  Checkout --> Ops[Partner queue and hybrid delivery]
  Ops --> Finance[Invoices and settlements]
  Pay --> Events[Canonical state events]
  Ops --> Events
  Events --> Out[(Transactional outbox)]
  Worker --> Out
  Staff[Scoped partner inbox] --> Worker
  Out --> Policy[Consent, window and environment checks]
  Policy --> Adapter[Official transport]
```

1. Select environment and signing secret by deployment configuration. Limit body size, verify exact bytes before JSON, validate object and each change. Match signed business account and phone ID to enabled connection. Unknown numbers generate only redacted rejection evidence. Persist every accepted child and dedup key atomically. Return success only after commit. A repeated child is a successful no-op.
2. Reuse the preparation outbox locking pattern. Workers lease due rows using SKIP LOCKED, serialize per connection and sender with a transaction lock and check expected state version. Process inbound actions in persisted sequence. Ignore stale interactive tokens and regressing receipts. Keep external calls outside database locks. Recover abandoned leases and bound attempts.
3. Resolve authenticated staff scope on every command and stream. Treat inbound sender as an isolated subject. Persist cart selections as expiring references. Ask canonical services for current availability, coverage, price, tax and fulfilment. Save quote hash and version. Never trust callback amount or hotel.
4. Extract ordinary checkout orchestration from routes.ts behind a typed caller context shared with web/mobile. Preserve validation, discount reservation, wallet restrictions, idempotency, hybrid enrolment and notifications. A transaction checks active connection, confirmation version, quote ownership and expiry, calls the transaction-aware billed command and writes the link plus outbound intent. If existing helpers commit internally, refactor and prove atomicity before enabling. On conflict load the original result only for an identical subject and request hash.
5. Online payment begins with the existing pending order and a stable gateway attempt key. Schedule hosted session creation after commit. Verify via gateway routes and reconcile against canonical amounts. A confirmed payment releases eligibility for the normal queue once. Rejection starts the approved refund path. COD proceeds under normal eligibility without a paid claim.
6. Project canonical transitions to immutable message intents. Check current handoff, consent, template, sender mapping, environment, pause and recipient at execution. Use bounded exponential backoff with jitter and provider retry guidance. Dead-letter permanent failures. On uncertain send outcome reconcile provider IDs or require manual resolution before resending. Transactional storage alone cannot guarantee exactly-once external messages.

## Isolation and recovery

Local uses mock transport and explicitly authorized local PostgreSQL only after approval. QA requires verified project, TLS, separate app, keys, recipients, test devices and sandbox gateway even if NODE_ENV is production. Production access is excluded. Rollout requires environment allow, central switch, eligible connection and purpose permission together. Maintain an independent inbound ordering pause and outbound stop. Keep payment reconciliation running during incidents.

Monitor acknowledgement and processing percentiles, oldest lease, queue age, failed signatures, token expiry, throttle rates, provider outages, failed delivery, mismatched funds and handoff backlog. Alert operations on leaks or duplicate orders immediately. Use opaque correlation IDs only. During outage pause affected scope, preserve inbox, compare links to orders and provider attempts, quarantine uncertain sends and reconcile finance. Restore a reviewed backup in isolation, verify counts and unique keys, replay a single audited safe intent then drain gradually. Record incident owner and recovery evidence before opening traffic. SLA, alert thresholds, RPO and RTO await load and cost review.

## Deterministic scope

Keep channel decoding, validated interactive action tokens, the deterministic journey, shared catalog, billing quotes and gateway services separate. A future approved input adapter would still require the same authorization and deterministic validation. No AI runtime or provider abstraction is introduced. The local simulator sends signed events through the existing webhook. See [P3 security](P3_SECURITY_REVIEW.md).
