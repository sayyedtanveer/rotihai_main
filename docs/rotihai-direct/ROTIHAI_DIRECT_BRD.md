# RotiHai Direct — WhatsApp Commerce
## Business Requirements Document | v1.0 | 17 December 2026
Status: Proposed baseline for owner approval. Repository and provider capabilities not yet audited.

## 1. Executive summary
RotiHai Direct enables restaurants to accept orders from their existing customers through their own eligible WhatsApp Business numbers. Customers browse menus, confirm a cart, provide an address, select payment, and receive order updates without installing RotiHai. The existing marketplace remains a separate acquisition channel. Both channels share the authoritative RotiHai order, pricing, payment and delivery services.

## 2. Objectives and success measures
- Reduce manual order entry, missed chats and payment reconciliation effort.
- Preserve hotel branding and direct customer relationships; do not automatically enroll customers into marketplace marketing.
- Monetize technology and optional delivery independently of marketplace commission.
- Pilot with one hotel in Kurla West, then expand to five after acceptance.
- Measure chat-to-order conversion, completed orders, median time to confirmation, human handoff rate, duplicate orders, payment reconciliation exceptions, delivery success, cost per completed order and hotel retention. Establish baseline in pilot; proposed targets: zero duplicate paid orders, zero cross-hotel leaks, 100% reconciled pilot payments, at least 95% successful scripted checkout scenarios.

## 3. Scope and releases
MVP: one authorized test hotel, inbound chat, interactive menu, variants, cart, address, quote, COD and hosted online payment, partner acceptance, eligible self-delivery or rider assignment, tracking messages, human handoff, admin controls and audit. Release 2: embedded signup, eligible Business App coexistence, multi-hotel operations, Flows, usage billing and reporting. Release 3: optional multilingual AI, voice transcription and consent-based retention. Excluded initially: native WhatsApp payments, cross-hotel carts, bulk marketing, new payment gateway, replacement of existing marketplace, autonomous AI refunds or pricing.

## 4. Stakeholders and responsibilities
Customer: selects food, confirms address and amount, pays, requests help. Hotel owner: authorizes number, manages menu, hours, capacity, staff, fulfilment and cancellations. Hotel staff: scoped inbox and order operations. Rider: accepts eligible delivery offers and receives only assignment-required address data. RotiHai Admin: onboarding, configuration, incidents and reporting. Finance: reconciliation, refunds, settlements and billing with maker/checker where required. Support: scoped escalation and customer assistance. Platform operator: secrets, monitoring, releases and recovery. Meta/payment provider: external messaging/payment processing subject to approval.

## 5. Commercial and policy decisions
Proposed pilot: free trial, then test INR 5 per completed direct order or INR 999 monthly with a defined allowance. These are hypotheses, not approved prices. Direct orders must have their own fee policy; do not automatically apply marketplace commission. Customer delivery fee and hotel/rider payout are independently configured under existing hybrid delivery rules. Track messaging, payment, delivery, support and infrastructure cost separately. Define subscription limits, overage, refunds, tax and billing cycle before charging. Decide merchant of record, payment recipient, settlement responsibility, GST treatment and contract terms before live payments. Obtain qualified Indian tax/legal review including applicable e-commerce operator obligations and food business compliance. No assumed GST rates or payment-provider entitlement.

## 6. Functional requirements
Priority M = MVP; L = later release. Each requirement must have implementation and test traceability.

| ID | Priority | Requirement and acceptance condition |
|---|---|---|
| WA-01 | M | Map verified provider phone-number ID and business account to exactly one authorized hotel per environment; unknown or disabled mappings cannot create orders. |
| WA-02 | M | Admin activates only approved, eligible hotels with current agreements, operational menu, service area and payment/fulfilment readiness. Disconnect revokes access and stops new orders without losing existing obligations. |
| WA-03 | M | Customer-initiated greeting offers menu, repeat order, tracking and human help; language selection supports configured text; unsupported input gets safe recovery. |
| WA-04 | M | Show only that hotel's currently available categories, products, variants, prices, hours and capacity; paginate to provider limits; stale selections revalidate. |
| WA-05 | M | Add, edit, remove and clear items, quantity and notes; enforce limits and variants; one hotel per cart; expired carts require review. |
| WA-06 | M | Identify sender using verified inbound identity; do not treat phone alone as authorization to expose existing sensitive account data; use verified account linking or isolated channel identity. |
| WA-07 | M | Collect structured address, pincode, area and location/pin where required; confirm address and validate serviceability through existing engine. Never expose private kitchen coordinates. |
| WA-08 | M | Generate authoritative checkout quote with item totals, discounts, tax, packaging and delivery; show expiry and currency; price changes require explicit reconfirmation. |
| WA-09 | M | Explicit final confirmation creates one canonical order or payment-pending intent through existing order service, with channel attribution and immutable pricing snapshot. Duplicate messages cannot duplicate orders. |
| WA-10 | M | Offer COD only when eligible; hosted payment link tied to order/intent, amount and expiry; never collect card data in chat. Verify signed provider events and reconcile amount/currency/reference. |
| WA-11 | M | Handle failed, expired, late, duplicate and mismatched payments; no automatic fulfilment on screenshot or redirect; reconcile or refund orphaned funds under approved policy. |
| WA-12 | M | Partner receives direct order in existing order queue with channel badge, notes and standard acceptance/rejection; existing push and alarm behavior preserved. |
| WA-13 | M | Use existing delivery policy and assignment engine; hotel self-delivery only when eligible; rider claims remain atomic; no duplicate dispatch. |
| WA-14 | M | Send order acknowledgement, acceptance, preparation, dispatch, delivery and cancellation updates through approved messaging rules; failed notifications do not roll back valid orders. |
| WA-15 | M | Customer can track own orders, request cancellation or support; existing cancellation/refund rules apply; disclose pending versus accepted versus paid accurately. |
| WA-16 | M | Human handoff pauses bot; staff can claim/reply/release with audit; bot resumes only explicitly or by approved timeout; no competing bot/staff replies. |
| WA-17 | M | Repeat order reconstructs cart using current availability and price, never silently places an order. |
| WA-18 | M | Admin views connections, health, failed messages, retry/dead-letter queue, orders and usage; role-scoped controls and emergency disable. |
| WA-19 | M | Partner inbox displays only own hotel chats; filter unread/open/assigned/closed; redact sensitive data; staff cannot access other hotels. |
| WA-20 | M | Existing invoice, refund, settlement and reporting workflows support direct-channel attribution; missing fiscal functionality blocks live launch, not sandbox development. |
| WA-21 | M | Record messaging consent/purpose, opt-out, template approval status and service-window eligibility; suppress marketing by default. |
| WA-22 | L | Embedded signup or authorized provider onboarding supports multiple hotel-owned accounts, token rotation, reconnect and eligible coexistence. |
| WA-23 | L | WhatsApp Flows or catalog integration uses canonical menu IDs and current server-side prices; secure endpoint and replay protection. |
| WA-24 | L | Meter usage by hotel, message category and completed order; generate auditable subscription/usage invoices with adjustments and approved rate versions. |
| WA-25 | L | AI extracts intent and item candidates only; deterministic services validate everything; ambiguity requires clarification; explicit customer confirmation remains mandatory. |

## 7. Business workflow and state model
Inbound message -> verify signature -> persist/deduplicate -> resolve hotel and sender -> queue -> conversation state -> canonical menu/cart/quote -> explicit confirmation -> payment pending or COD -> canonical order -> partner acceptance -> existing delivery -> completion -> settlement/reporting.
Conversation states: NEW, MENU, CART, ADDRESS, QUOTE_REVIEW, PAYMENT_SELECTION, PAYMENT_PENDING, ORDER_LINKED, HUMAN_HANDOFF, CLOSED, EXPIRED. Store version, last activity and expiry; serialize updates per conversation. Back/edit invalidates affected quotes. Payment state and order state remain independent and use existing domain transitions. A payment-pending order is not a kitchen acceptance. If hotel rejects after payment, follow approved refund workflow. Closed hotel, unavailable item, outside delivery zone, expired quote, invalid location, duplicate webhook, network failure and cancellation must each have explicit customer recovery paths.

## 8. Delivery and pricing rules
Use current shared checkout and delivery policy, not a WhatsApp copy. Eligible restaurant self-delivery may receive configured payout below its agreed menu subtotal threshold; at/above threshold normally no extra payout, subject to existing approved policy. Customer delivery charge remains independent of hotel payout. Home-chef category cannot self-deliver under current policy. Do not introduce free delivery or new thresholds by default. Preserve immutable quote and financial evidence. If direct channel needs different fees, require approved versioned configuration and tests. All money stored using existing precise monetary conventions, not floating-point calculations.

## 9. Technical architecture
Assumed current Node/Express TypeScript backend, PostgreSQL/Supabase, Render QA and existing customer/partner/rider/admin surfaces; verify repository first. Implement a bounded WhatsApp module with provider adapter, inbound webhook, durable inbox, conversation orchestration, existing commerce service adapters, outbound queue and admin/partner UI. Use existing queue/worker conventions where available. Webhook validates raw-body signature before parsing, acknowledges only after durable acceptance, and processes asynchronously. Unique event keys and transactionally recorded outbox prevent repeated side effects. Retry transient errors with bounded backoff; dead-letter permanent failures; respect rate limits. Never use unofficial WhatsApp Web automation.

## 10. Proposed logical data model
Reuse existing entities where suitable; these are logical names, not approved migrations.
- wa_connections: hotel_id, environment, provider, business_account_id, phone_number_id, display_number, credential_ref, status, approved_at; unique environment/provider/phone_number_id.
- wa_conversations: connection_id, sender_identity, customer_link_id nullable, state, version, assigned_staff_id, last_inbound_at, expires_at; scoped active-session uniqueness.
- wa_messages: conversation_id, direction, provider_message_id, type, redacted payload/reference, delivery_status, timestamps; unique provider message key within connection.
- wa_inbox_events: provider event key, connection_id, received_at, status, attempts, payload reference, error; dedup and retention.
- wa_outbox: message intent key, conversation_id, template/version, payload reference, next_attempt_at, attempts, status, provider_message_id; unique intent key.
- wa_checkout_links: conversation_id, canonical cart/quote/order/payment references, confirmation key, expiry; unique confirmation key and order mapping.
- wa_templates: provider template ID, locale, purpose, version, approval status; wa_consents: subject, purpose, evidence, granted/revoked timestamps.
- wa_usage: connection_id, event reference, category, units, rate version, cost/currency; wa_audit: actor, scope, action, before/after redacted values, timestamp.
- Existing orders: reuse/add channel source WHATSAPP and connection attribution, with backward-compatible defaults and indexes. No duplicate permanent cart, payment, invoice or settlement tables if canonical equivalents exist.
All tenant/partner references require integrity constraints, scoped queries, indexes for inbox/outbox and retention, and reviewed additive SQL with rollback/forward recovery plan.

## 11. Proposed API contracts
GET /api/webhooks/whatsapp: verify challenge using secret verification token. POST same path: verify provider signature, validate envelope, durable dedup, acknowledge. POST /api/partner/whatsapp/connect: authorized onboarding initiation; callback validates state and provider ownership. GET /api/partner/whatsapp/conversations: scoped pagination; GET /:id/messages: scoped history; POST /:id/reply and /:id/handoff: scoped commands with idempotency. PATCH /api/partner/whatsapp/settings: approved configuration. POST /api/partner/whatsapp/disconnect: revoke/disable. GET /api/admin/whatsapp/connections, /usage, /failures: scoped operational views; POST /api/admin/whatsapp/failures/:id/retry: audited safe retry. Existing checkout/order/payment endpoints or internal services remain authoritative. Final paths, DTOs and error conventions must match repository standards. Return appropriate 400/401/403/404/409/429/503; no secret or private payload in errors.

## 12. External prerequisites
Meta Business portfolio, developer application, WhatsApp Business Platform test number, approved test recipients, HTTPS webhook, verification token, app secret, scoped access token and phone-number ID. For third-party hotels, verify current Tech Provider/Embedded Signup requirements or choose an authorized solution provider; obtain required permissions, app review and business verification. Confirm existing-number coexistence eligibility before migration; never disconnect a hotel's live number without consent and rollback plan. Verify current service-window rules, approved templates, messaging limits and India pricing. Cashfree or existing payment provider must support the chosen merchant model and hosted links; verify sandbox credentials and signed webhooks. Reference starting points: https://developers.facebook.com/ ; https://business.whatsapp.com/products/platform-pricing ; https://www.cashfree.com/docs/ . Current provider policies have not been independently verified for this BRD.

## 13. Security, privacy and nonfunctional requirements
Least-privilege roles, verified connection ownership, encrypted secrets or secret-manager references, rotation/revocation, TLS, signature verification and replay/dedup controls. No credentials in Git, logs or public environment variables. Separate QA/prod accounts, recipients, tokens and database. Default QA outbound disabled except approved test recipients. Minimize chat retention; owner approves retention schedule and deletion/export process under applicable Indian privacy law; preserve legally required fiscal evidence. Never send marketing without required consent. Restrict customer and kitchen address access. Audit sensitive actions and redact PII. Proposed pilot targets: webhook durable acknowledgement p95 <= 2 seconds under agreed test load; bot processing p95 <= 5 seconds excluding provider latency; load test 10 inbound events/sec sustained for 10 minutes; zero lost accepted events or duplicate orders. Define production SLA, RPO/RTO and retention after load/cost review. Monitor queue lag, failure rate, signature failures, token expiry, payment mismatch, handoff backlog and provider outages. Provide kill switch, replay runbook, backup/recovery and reconciliation procedure.

## 14. QA acceptance matrix
| Test | Expected result |
|---|---|
| T01 Invalid signature / unknown number | No order or unauthorized message; audit safe rejection |
| T02 Duplicate/concurrent inbound events | One state transition and one order/payment intent |
| T03 Hotel A attempts Hotel B access | Denied across API, UI and worker paths |
| T04 Closed hotel / unavailable variant | No invalid checkout; clear recovery |
| T05 Changed price / expired quote | Requote and explicit confirmation |
| T06 Invalid address / outside zone | No order until valid serviceable address |
| T07 COD eligible/ineligible | Existing rules enforced |
| T08 Payment success / duplicate / mismatch / late | Correct reconciliation; no double fulfilment |
| T09 Partner rejection after payment | Approved refund workflow and status |
| T10 Self-delivery vs rider claim | Existing policy and atomic assignment preserved |
| T11 Bot handoff / staff reply / resume | No competing replies; audit complete |
| T12 Provider outage / retry / dead letter | Durable recovery; no duplicated side effects |
| T13 Service window / opt-out | Only permitted messages sent |
| T14 Existing web/mobile checkout | No regression in price, payment, delivery or push |
| T15 QA environment safety | No production DB, recipients, credentials or live payments |
| T16 Invoice and settlement reconciliation | Direct order attribution and financial totals correct |
| T17 Disconnect hotel with active orders | New orders blocked; existing obligations preserved |
| T18 Repeat order / identity link | Current prices, no unauthorized history disclosure |

## 15. Delivery phases and gates
P0 Discovery: read AGENTS.md, audit schema, routes, workers, existing payment and checkout, feature controls, test baseline and branch; produce gap report, decisions, traceability and proposed migration inventory. No feature code until owner approves.
P1 Foundation: provider interface, mock adapter, verified webhook, durable inbox/outbox, connection mapping and QA kill switch; tests T01–03, T12, T15.
P2 Conversation: menu, cart, identity, address, quote and handoff; tests T04–06, T11, T18.
P3 Orders and payment: canonical order integration, COD, sandbox hosted payment, refunds and reconciliation; tests T02, T07–09, T16.
P4 Operations: partner inbox/orders, rider integration, admin dashboard, status messages and audit; tests T10–14, T17.
P5 Pilot: authorized local end-to-end testing, hosted QA with test recipients, approved provider setup, UAT and release runbook. No live rollout without separate approval.
P6 Scale: embedded signup, multi-hotel onboarding, Flows, billing and analytics after pilot review.
P7 AI: optional constrained natural-language ordering after deterministic workflow is stable.
Each phase ends with reviewed changes, tests, migration scripts, traceability, blockers and explicit GO/NO-GO. Planning estimate for MVP: 4–7 engineering weeks, subject to audit, team capacity and external approvals; not a commitment.

## 16. Open decisions and release approval
Owner: approve pilot hotel, channel fee and rollout scope. Finance/legal: merchant model, tax, settlement, refunds, agreements and data responsibilities. Technical lead: provider route, existing schema reuse, worker design, identity linking and retention. Operations: human support hours, delivery policy and incident owner. Production release requires verified Meta permissions, provider credentials, fiscal readiness, security review, successful sandbox/local/QA tests, backup and rollback, monitoring, named approvers and hotel consent. Existing test failures must be baselined and assessed; do not claim clean regression if failures remain. This BRD authorizes planning only until owner approves implementation phases.
