# Requirement traceability • P0

## Local runtime result • supersedes earlier preflight status

WA-01/02/03/06/14/18 and T01–03, T12, T15 now have local synthetic evidence for mapping, rejection, identity separation, duplicate protection, receipts, admin controls and recovery. T17 covered revocation without active business orders only. P1 exercises only mock foundations. Actual order effects, full consent and customer history are outside this run. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

Every row is **open, design only**. Existing keys resolve to file paths and observed behavior in [P0 discovery](P0_DISCOVERY.md). Dependencies reference [decisions](DECISION_REGISTER.md). Acceptance text is from the supplied BRD §6. Require both the entire row condition and linked [tests](TEST_STRATEGY.md). Record execution evidence and status per row after each gate.

|ID|Priority|BRD acceptance condition|Existing|Proposed implementation|Dependencies|Phase and tests|
|---|---|---|---|---|---|---|
| WA-01 | M | Map verified provider phone-number ID and business account to exactly one authorized hotel per environment; unknown or disabled mappings cannot create orders. |A B H|Resolve signed WABA and number once per environment|D02–03|P1 T01 T03 T15|
| WA-02 | M | Admin activates only approved, eligible hotels with current agreements, operational menu, service area and payment/fulfilment readiness. Disconnect revokes access and stops new orders without losing existing obligations. |B C G|Activation checklist and revocation with obligations queue|D03 D06|P1/P4 T17|
| WA-03 | M | Customer-initiated greeting offers menu, repeat order, tracking and human help; language selection supports configured text; unsupported input gets safe recovery. |C K|Localized greeting, four actions and fallback|D05|P2 T04 T11 T18|
| WA-04 | M | Show only that hotel's currently available categories, products, variants, prices, hours and capacity; paginate to provider limits; stale selections revalidate. |B C|Paginate live menu, bind revision and refresh selections|D05 provider limits|P2 T04 T05|
| WA-05 | M | Add, edit, remove and clear items, quantity and notes; enforce limits and variants; one hotel per cart; expired carts require review. |C D J|Versioned expiring single-chef draft and edit commands|D04 D05|P2 T04 T05 T18|
| WA-06 | M | Identify sender using verified inbound identity; do not treat phone alone as authorization to expose existing sensitive account data; use verified account linking or isolated channel identity. |D H|Sender isolation and verified linking challenge|D04|P2 T03 T18|
| WA-07 | M | Collect structured address, pincode, area and location/pin where required; confirm address and validate serviceability through existing engine. Never expose private kitchen coordinates. |D G J|Confirm structured address and coverage privately|D04 D05|P2 T06 T10|
| WA-08 | M | Generate authoritative checkout quote with item totals, discounts, tax, packaging and delivery; show expiry and currency; price changes require explicit reconfirmation. |D L|Issue canonical expiring quote and require rereview|D05 D06|P2 T05 T14|
| WA-09 | M | Explicit final confirmation creates one canonical order or payment-pending intent through existing order service, with channel attribution and immutable pricing snapshot. Duplicate messages cannot duplicate orders. |D E N|Bind one confirmation to immutable attributed order|D02 D04|P3 T02 T05|
| WA-10 | M | Offer COD only when eligible; hosted payment link tied to order/intent, amount and expiry; never collect card data in chat. Verify signed provider events and reconcile amount/currency/reference. |D F|Apply COD gates or expiring hosted session and verified evidence|D06|P3 T07 T08|
| WA-11 | M | Handle failed, expired, late, duplicate and mismatched payments; no automatic fulfilment on screenshot or redirect; reconcile or refund orphaned funds under approved policy. |E F L|Quarantine uncertain funds and reconcile refunds|D06 D08|P3 T08 T09 T16|
| WA-12 | M | Partner receives direct order in existing order queue with channel badge, notes and standard acceptance/rejection; existing push and alarm behavior preserved. |I K|Extend queue DTO and both partner displays, preserve alarms|D03|P4 T09 T14|
| WA-13 | M | Use existing delivery policy and assignment engine; hotel self-delivery only when eligible; rider claims remain atomic; no duplicate dispatch. |G J|Use snapshot enrolment and revision-checked claims|D05|P4 T10|
| WA-14 | M | Send order acknowledgement, acceptance, preparation, dispatch, delivery and cancellation updates through approved messaging rules; failed notifications do not roll back valid orders. |E I K|Queue permitted transition notifications independently|D09|P4 T12 T13 T14|
| WA-15 | M | Customer can track own orders, request cancellation or support; existing cancellation/refund rules apply; disclose pending versus accepted versus paid accurately. |E F H|Own-order projection and canonical cancellation requests|D04 D06|P4 T03 T09 T18|
| WA-16 | M | Human handoff pauses bot; staff can claim/reply/release with audit; bot resumes only explicitly or by approved timeout; no competing bot/staff replies. |H I K|Versioned claim, audited reply and explicit resume|D03 D05|P2/P4 T11|
| WA-17 | M | Repeat order reconstructs cart using current availability and price, never silently places an order. |C D H|Rebuild scoped history at current prices|D04|P2 T05 T18|
| WA-18 | M | Admin views connections, health, failed messages, retry/dead-letter queue, orders and usage; role-scoped controls and emergency disable. |H K M|Scoped admin views, emergency stop and safe replay|D02 D10|P4 T03 T12 T15|
| WA-19 | M | Partner inbox displays only own hotel chats; filter unread/open/assigned/closed; redact sensitive data; staff cannot access other hotels. |H I|Masked inbox with scoped filters and cursor|D03 D04|P4 T03 T11|
| WA-20 | M | Existing invoice, refund, settlement and reporting workflows support direct-channel attribution; missing fiscal functionality blocks live launch, not sandbox development. |E F L|Tag source through fiscal evidence and exports|D06–08|P3/P4 T16|
| WA-21 | M | Record messaging consent/purpose, opt-out, template approval status and service-window eligibility; suppress marketing by default. |K M|Purpose ledger and send-time template checks|D04 D09|P2/P4 T13|
| WA-22 | L | Embedded signup or authorized provider onboarding supports multiple hotel-owned accounts, token rotation, reconnect and eligible coexistence. |B H K|Verify account grants, rotate and reconnect per tenant|D09 D11|P6 L22|
| WA-23 | L | WhatsApp Flows or catalog integration uses canonical menu IDs and current server-side prices; secure endpoint and replay protection. |C D|Signed replay-safe Flow adapter and live price resolution|D09 D11|P6 L23|
| WA-24 | L | Meter usage by hotel, message category and completed order; generate auditable subscription/usage invoices with adjustments and approved rate versions. |E K L|Deduplicated usage and versioned invoice adjustments|D07 D08 D11|P6 L24|
| WA-25 | L | AI extracts intent and item candidates only; deterministic services validate everything; ambiguity requires clarification; explicit customer confirmation remains mandatory. |C D E|Candidate-only extraction behind deterministic validation|D04 D11|P7 L25|

## Cross-cutting coverage

|BRD section|Existing evidence|Proposed change and dependency|Acceptance|
|---|---|---|---|
|1, 3 scope|D–G I J|One channel, staged releases and exclusions per BUSINESS_RULES, D01|T14 parity and no parallel financial tables or engines.|
|2 objectives|K L|Pilot funnel and cost measures, D03 D10|P5 metrics below and signed one-to-five expansion decision.|
|4 roles|B G H I L|Customer, staff, rider, admin, support, operator and finance boundaries, D03–04|T03 T10 T11 T16 plus separate finance approvals.|
|5 commercial|D F L|Versioned terms and cost attribution, D06–08|T16 L24 and written fiscal clearance before charging.|
|7 workflow|C–K|State transitions and recovery in BUSINESS_RULES, D04–06|T02 T04–12 T17–18 and every recovery branch exercised.|
|8 delivery|D G L|Preserve independent thresholds and financial snapshot, D05–06|T05 T10 T14 T16 including exact boundary.|
|9 architecture|A E K|Transactional processing per TECHNICAL_ARCHITECTURE, D02|T01–03 T12 and load drill.|
|10 data|N D F|DATABASE_DESIGN 01–09, D02 D04|FK, uniqueness, scoped queries, recovery and compatibility verified by phase.|
|11 API|A H I M|API_CONTRACTS, D02–04|Contract, role denial, safe error and idempotency tests across all routes.|
|12 providers|F K|META_WHATSAPP_SETUP, D06 D09|Approval records and allowlisted sandbox evidence.|
|13 security and performance|A H K M|Retention, access controls and drills, D04 D10|T01 T03 T12 T13 T15 and nonfunctional gates.|
|14 QA|Existing offline subset only|TEST_STRATEGY, D10|All T01–18 executed with evidence.|
|15 phases|QA publication record|IMPLEMENTATION_PLAN and PHASE_STATUS, D01|Owner decision recorded at every gate.|
|16 release|B L M|DECISION_REGISTER, D01–11|No unresolved release blocker or implicit production approval.|

Pilot metrics in TEST_STRATEGY are required at P5. Later requirements remain open after MVP.

## P1 evidence overlay • partial, no final acceptance

This overlay updates the P0 rows without changing acceptance criteria. Source is server/direct unless stated. Verification uses tests/direct-foundation.test.ts. PostgreSQL case remains skipped.

|IDs|Actual scope|Remaining evidence|
|---|---|---|
|WA-01, WA-02|routes.ts registration, status and audit, store.ts account and chef gate, migration 01 uniqueness. T01/T03/T15 offline checks.|DB constraints and sessions, hotel authority, terms, readiness and disconnect obligations.|
|WA-03, WA-06|protocol.ts synthetic identities, store.ts conversation reuse and configurable welcome. T02 and scoped-key fixtures.|P2 navigation and real linking authorization.|
|WA-09, WA-14|Inbox dedup, outbox, mock welcome receipt correlation and status monotonicity only. T02/T12 simulated.|Real concurrency, order confirmation and order notifications deferred.|
|WA-18, WA-19|DirectSettings.tsx, combined admin dashboard, scoped partner status and safe outbound replay. T03/T12 negative fixtures.|Browser, real role verification, operator drills and P4 partner inbox.|
|WA-21, WA-22|Service window, synthetic manual mapping, MetaCloud transport contract only.|Consent and template registry, account ownership, approved signup and coexistence.|
|Other WA rows|No implementation in P1.|Original phase and acceptance criteria unchanged.|

Sections 9–14 have P1 artifacts in P1_IMPLEMENTATION_REPORT and P1_VERIFICATION_REPORT. SQL, load, browser and real integration gates are open.

## Acceptance preparation • migration review

WA-01, WA-02, WA-06, WA-18 and T01–03, T12, T15 remain partial. Static migration review recorded in P1_ACCEPTANCE_REPORT. No new runtime pass.

## Owner acceptance after runtime verification

P1 mock foundation accepted with documented limits. Owner authorized its Git checkpoint and separate P2 work after push verification. No QA merge or production activity. Remaining BRD requirements stay open.

## P2 progress against the supplied phase prompt

|Sections|Implementation and dependency|Evidence and outstanding acceptance|
|---|---|---|
|1–3|Approved P1, isolated branch|Published hash in PHASE_STATUS|
|4–7|journey and words, connection configuration|Three locales and navigation offline. Verify actual restart and hours. Repeat orders blocked by identity linking.|
|8–10|catalog, provider, session and worker|Menu, cart, stale and encrypted round trips offline. Verify two real menus and concurrent writers.|
|11|Scoped mock sender, structured address, shared pin validation|Session reuse and invalid pin tested. Account saved addresses require verified linking. No automatic geocoding.|
|12–13|Shared billing and delivery policy|Guest parity fixtures pass. Verify both real policy paths and web totals.|
|14–15|operations and DirectJourneys|Owner checks offline. Verify browser roles, redaction, pause and resume.|
|16–19|03, 04 and local runtime plan|Syntax and offline suites pass. Manual installation, PostgreSQL and browser acceptance pending.|
|20–23|Preview only and phase reports|No downstream execution. Acceptance report gated on runtime.|

## P2 local acceptance result

[Acceptance](P2_ACCEPTANCE_REPORT.md) and [runtime evidence](P2_RUNTIME_TEST_EVIDENCE.md) supersede installation and runtime items above for P2 sections 4–19. Guest preview passed for both hotels, 180 offline and one PostgreSQL regression passed. Account address book and history remain deferred.

## P3 current evidence

|BRD and prompt|Implementation|Remaining acceptance|
|---|---|---|
|WA-07/08 · §§1–4|P2 pin, verified web handoff, catalog and billing recheck|Validate address, pricing and changed bill in real clients. P2 customer contract coverage does not constitute native UI acceptance.|
|WA-09 · §§2–4,15|Checkout mapping, transaction, canonical order, unique reference and cart key|Race two real confirmations and rollback an interrupted insert after manual migration.|
|WA-10 · §§5–6|Existing hosted sandbox session and authenticated reference. COD denied by owner.|Approved compatible provider profile, actual provider round trip and Partner release. COD excluded pending new direction.|
|WA-11 · §§7–9,14|Verified events, receipt, retry and refund fixtures|Reconcile actual attempts, cancellation and late outcomes. Commercial D06/D07 remain open.|
|WA-12/13 · §§10–11|Partner web badge and confirmed queue, existing billing enrollment|Native Partner UI, accept/reject, alarm, payout policy and one dispatch in runtime.|
|WA-14/15/16 · §§12–14|State polling to P1 outbox, window and ownership guards, existing support and cancellation|Verify actual notifications, service window, tracking and cancellation. Polling may coalesce transitions.|
|§§16–21|[Tests](P3_VERIFICATION_REPORT.md), schema plan and recovery|Manual installation, approval and acceptance report pending.|

## P3 remediation status

|Requirement|Review result|Remaining gate|
|---|---|---|
|WA-07–09|Expiring HMAC and owner binding reviewed. Pre-claim transfer risk open.|Synthetic sender pair proof, competing PostgreSQL claims and revised migration verification.|
|WA-10/11|COD deferred by owner. Online gateway unchanged. Test-only profile proposed.|Security approval, signed event, retry, late payment and refund evidence.|
|WA-12–16|Static native API review and alarm threshold failure recorded.|Device sign-off, authorized browser checks, two-hotel isolation and notification recovery.|
|P3 acceptance|[Not accepted](P3_ACCEPTANCE_REPORT.md)|Run remediation A–E after approvals. P4 blocked.|

## Controlling closure evidence • P3

All rows below use the existing 05/05a mapping verified by 06, plus existing P1/P2 and canonical commerce tables. [Runtime cases](P3_RUNTIME_TEST_EVIDENCE.md) distinguish actual sessions from [offline tests](P3_VERIFICATION_REPORT.md).

|BRD|Implementation and route|Verification and dependencies|
|---|---|---|
|WA-01–05,07|server/direct/store.ts, session.ts, journey.ts, simulator.ts · POST /api/webhooks/whatsapp and /api/admin/whatsapp/simulator|Signed A/B chat to pin, cart and bill. Tests direct-foundation and direct-journey. Actual Meta routing waits for P5.|
|WA-06,17,21|localProfile.ts, localVerification.ts and checkout.ts · POST /api/direct/checkout, users and wa_checkouts.consent_at|Owner and foreign OTP cases. Only synthetic proof. Recall/history blocked.|
|WA-08–09|checkout.ts, checkoutPolicy.ts, server/billing.ts · review/confirm, checkout_quotes and orders|Two concurrent requests per pair, four distinct submissions. Fault-injected rollback remains open.|
|WA-10–11,20|orderGateway.ts, paymentReceipts.ts, localVerification.ts · /api/direct/local-payments/webhook and /refund, attempts, receipts and refunds|A retry/replay and B cancellation, late success and refund. COD excluded. No live authorization or statutory evidence.|
|WA-12–13,18–19|adminRoutes.ts, partnerRoutes.ts, partnerOrderView.ts · PATCH /api/admin/orders/:orderId/payment and GET /api/partner/orders|A release, B denial, direct-admin-release regression. Device, dispatch and fulfillment evidence outstanding.|
|WA-14–16|checkout.ts projectNotice, operations.ts · track, /api/orders/:id/cancel, wa_outbox|Cancellation, owned tracking, signed mock worker output. P4 requires full handover, delivery and notifications.|
|WA-22–24|[Master P5/P6 gates](MASTER_REMAINING_IMPLEMENTATION_PLAN.md)|Future provider onboarding, structured flows and approved metering. No activation.|
|WA-25|Original BRD retained|Deferred by owner. No P7 branch, dependency or launch gate.|

## WA-09 and WA-12 follow-up

WA-09 supplementary transaction fault checks passed in tests/direct-rollback.cjs, outside the regression count. WA-12 Partner assets/rotihai_kitchen_order.wav duration now passes tests/order-alarm.test.cjs. Foreground sound and push logic unchanged. Physical alert delivery and native UI remain unverified. See [verification](P3_VERIFICATION_REPORT.md).

## P3 owner decision

Owner accepted P3 with the recorded verification limitations and authorized checkpoint publication followed by P4 on a separate branch after remote SHA verification. This supersedes prior pending gate decisions. Outstanding device and provider checks remain open. COD stays blocked. P7 remains on hold.
