# Remaining implementation plan • active through P6

## Controlling scope decision

The owner's later scope update supersedes every conflicting reference below and the previous P0–P7 sequence in AGENTS.md. P3 closure → separately accepted and authorized P3 checkpoint → P4 operations → P5 Meta and pilot → P6 multi-hotel scale, billing and analytics → non-AI production readiness assessment → stop. Retain each intervening acceptance and Git gate. Use [phase status](PHASE_STATUS.md) to resume.

Only deterministic menus, interactive choices, predefined replies and existing business services are in scope. Preserve the existing channel adapter, validated journey inputs and canonical checkout boundaries. WA-25 and all P7 work, including voice, transcription, provider integration, AI toggles, keys, dependencies, infrastructure, evaluation and branch creation, are deferred until separate explicit approval. Retain the BRD. P7 contributes no launch criteria. Assess local, hosted QA, authorized Meta testing, single-hotel pilot, multi-hotel pilot and commercial production separately after P6. No deployment authority.

## Execution tracker

|Gate|Evidence to advance|Current disposition|
|---|---|---|
|P3.1–5|[Closure report](P3_ACCEPTANCE_REPORT.md), runtime matrix, security, regression, owner acceptance and Git authorization|Approved and verified f68a91b|
|P4.1–11|Verified P3 parent, native change approvals, A–L workflows and financial evidence|[Accepted locally with limitations](P4_ACCEPTANCE_REPORT.md)|
|P5.1–7|Accepted P4, provider and pilot permissions, actual test-number evidence|QA mock work published. Live validation pending.|
|P6.1–10|Parallel development authorized while Meta approval is pending|[Development checkpoint](P6_IMPLEMENTATION_REPORT.md) with separate acceptance gate|
|Readiness|Section 12 without AI, plus non-deferred section 13 criteria|[Assessment](P6_ACCEPTANCE_REPORT.md)|

## Original owner brief for traceability

The following historical text preserves requirements, including deferred ones. Apply the controlling scope decision above before interpreting any section.

# ROTIHAI DIRECT — MASTER IMPLEMENTATION PROMPT
# P3 FORMAL CLOSURE THROUGH P7 AND PRODUCTION READINESS

## 1. PRIMARY OBJECTIVE

Continue and complete all remaining development phases of
RotiHai Direct — WhatsApp Commerce.

RotiHai Direct enables customers to order food directly through
their preferred hotel's connected WhatsApp Business number
without requiring installation of the RotiHai Customer App.

Customers must be able to:

- Message the hotel directly.
- Receive an automated welcome message.
- Browse the hotel's actual menu.
- Select products, variants and quantities.
- Manage their cart.
- Provide a delivery address.
- Review authoritative pricing.
- Complete eligible online payment.
- Receive order status updates.
- Track delivery.
- Request human customer support.
- Eventually place orders through natural-language messages
  and supported voice notes.

The existing RotiHai platform remains the authoritative system
for all commerce and operational business logic.

WhatsApp is an additional sales channel.

Do not create a separate commerce platform.

------------------------------------------------------------
2. MANDATORY REPOSITORY INSTRUCTIONS
------------------------------------------------------------

Before implementation, read completely:

- AGENTS.md
- docs/rotihai-direct/ROTIHAI_DIRECT_BRD.md
- P0_DISCOVERY.md
- GAP_ANALYSIS.md
- TECHNICAL_ARCHITECTURE.md
- DATABASE_DESIGN.md
- API_CONTRACTS.md
- BUSINESS_RULES.md
- META_WHATSAPP_SETUP.md
- IMPLEMENTATION_PLAN.md
- TEST_STRATEGY.md
- REQUIREMENT_TRACEABILITY_MATRIX.md
- PHASE_STATUS.md
- DECISION_REGISTER.md

Read all existing P1, P2 and P3 implementation, acceptance,
verification, security and runtime evidence documents.

Follow existing repository architecture and coding standards.

Treat the approved BRD, subsequent approved decisions and
applicable repository instructions as authoritative.

Do not silently override approved business rules.

Identify conflicts, missing requirements and dependencies.

------------------------------------------------------------
3. CURRENT PROJECT BASELINE
------------------------------------------------------------

P0 — Completed.

P1 — Accepted, committed and pushed.

Approved P1 commit:
3d6c71b39b21a19755d62be32fe10b17204d790b

P2 — Accepted, committed and pushed.

Approved P2 commit:
3c559f7ddee85dda2e8c6b5fb50af29479b2be71

Current expected branch:
codex/rotihai-direct-p3

P3 implementation includes:

- WhatsApp-style customer simulator.
- Conversation checkout handoff.
- Authenticated customer verification.
- Authoritative checkout pricing.
- Payment initiation.
- Mock payment success and failure.
- Payment retry.
- Order source identification.
- Existing payment gateway integration.
- Partner web visibility.
- Customer tracking authorization.
- Hybrid delivery integration.

Owner has manually tested the customer simulator.

Reported runtime scenarios:

- Hotel A checkout ₹259.
- Hotel A payment failure and retry.
- Hotel B checkout ₹270.
- Successful mock payment confirmation.
- 92 targeted automated tests passed.

Earlier regression report:

- 311 passed.
- 1 failed.
- 1 skipped.

Do not assume these groups are independent or add their totals.

Verify actual current repository status, database migrations,
test results and acceptance evidence.

------------------------------------------------------------
4. MASTER EXECUTION POLICY
------------------------------------------------------------

This prompt provides implementation scope for all remaining
phases from P3 closure through P7.

Persist the approved master implementation plan inside:

docs/rotihai-direct/MASTER_REMAINING_IMPLEMENTATION_PLAN.md

Add a permanent reference to this document in AGENTS.md
without removing existing instructions.

Maintain a phase-by-phase execution tracker.

For every phase:

1. Read applicable requirements.
2. Inspect existing implementation.
3. Identify reusable components.
4. Perform gap analysis.
5. Establish baseline tests.
6. Implement approved functionality.
7. Prepare database migration scripts.
8. Run available automated tests.
9. Perform authorized runtime testing.
10. Verify backward compatibility.
11. Update documentation.
12. Update requirement traceability.
13. Record outstanding blockers.
14. Produce formal acceptance report.
15. Prepare Git checkpoint.
16. Continue according to the applicable approval gates.

Do not require the owner to repeat the complete requirements
for subsequent phases.

When an approval is required, request only the specific pending
decision or authorization.

Do not mark an incomplete phase as accepted.

Do not start dependent implementation when its mandatory
prerequisites remain unresolved.

Continue independent, authorized preparation where possible.

------------------------------------------------------------
5. NON-NEGOTIABLE ARCHITECTURAL PRINCIPLES
------------------------------------------------------------

Reuse existing RotiHai services for:

- Customer identity.
- Partner management.
- Product management.
- Menu management.
- Product variants.
- Availability.
- Pricing.
- Discounts.
- Checkout quotes.
- Delivery distance.
- Hybrid delivery.
- Order management.
- Payment processing.
- Payment receipts.
- Cancellation.
- Refunds.
- Invoicing.
- GST and taxation.
- Wallet transactions.
- Settlement.
- Notifications.
- Authentication.
- Authorization.
- Audit logging.
- Feature management.

Do not create duplicate business engines.

Do not introduce unnecessary independent databases.

Do not create a separate backend per hotel.

Do not introduce additional environment flags for every
ordinary business setting.

Use centralized feature management wherever supported.

Keep credentials, payment safeguards, provider restrictions
and environment isolation outside ordinary business toggles.

Preserve existing web and mobile API contracts.

All changes must be backward compatible unless an explicitly
approved migration plan states otherwise.

------------------------------------------------------------
6. PERMANENT BUSINESS RULES
------------------------------------------------------------

### 6.1 Automatic hotel identification

Actual WhatsApp customers must never be required to select
a hotel when contacting that hotel's connected number.

Resolve the hotel automatically through:

- Verified WhatsApp phone_number_id.
- Verified business account mapping.
- Active hotel connection.
- Approved environment.
- Hotel eligibility.

Hotel selection is permitted only in the authorized simulator
or a separately approved marketplace discovery workflow.

Never trust customer-supplied hotel identifiers.

### 6.2 Hotel isolation

One customer may interact with multiple hotels independently.

Maintain independent:

- Conversations.
- Carts.
- Checkout references.
- Menu selections.
- Order history authorization.
- Support interactions.
- Commercial configurations.

Hotel A must never access Hotel B's private customer data.

### 6.3 COD

COD remains blocked for RotiHai Direct.

The COD collection, eligibility, amount limits, accounting and
Partner release policies remain pending business approval.

Do not invent COD policies.

Do not modify existing Customer App or website COD behavior.

Document COD as deferred until explicitly approved.

### 6.4 Customer identity

Preserve existing approved authentication policies.

Do not expose saved customer addresses or historical orders
without verified identity linking.

Saved addresses and Repeat Last Order remain deferred until
secure identity requirements are approved and implemented.

Verify checkout link ownership, expiry, claim protection,
consent and privacy.

### 6.5 Financial policies

Do not invent:

- Commission percentages.
- GST rates.
- Merchant-of-record arrangements.
- Payment collection responsibilities.
- Subscription prices.
- Settlement cycles.
- Cancellation penalties.
- Refund liabilities.
- Hotel delivery payouts.
- Customer delivery fees.

Reuse approved existing business policies.

Introduce configurable, versioned commercial rules only when
their business meaning is approved.

### 6.6 Hybrid delivery

Preserve the existing approved hybrid delivery engine.

Home chefs must follow existing category restrictions and
cannot independently self-deliver where prohibited.

Eligible hotels and restaurants may self-deliver based on
their configured policies.

Preserve:

- Vendor-specific minimum menu value.
- Customer delivery charge.
- Hotel self-delivery payout.
- Rider payout.
- Delivery distance.
- Road-distance adjustment.
- Delivery slabs.
- Serviceability.
- Assignment eligibility.

Customer delivery charges and hotel delivery compensation
must remain independently configurable.

Do not assume that the hotel receives the full customer
delivery fee.

Do not introduce automatic free delivery rules.

------------------------------------------------------------
PHASE P3 — FORMAL CLOSURE
------------------------------------------------------------

Complete all remaining P3 verification before proceeding
to operational implementation.

### P3.1 Regression reconciliation

Run all applicable existing and newly introduced tests.

Reconcile:

- Earlier 311 passed tests.
- Existing failed alarm duration test.
- Existing skipped gateway integration test.
- Latest 92 targeted tests.
- P1 and P2 regression suites.

Identify overlapping test coverage.

Classify failures as:

- Existing baseline regression.
- New P3 regression.
- Environment blocker.
- Missing dependency.
- Intentionally deferred requirement.

Do not weaken assertions or hide failures.

Investigate the existing Partner alarm asset duration issue.

Do not modify native repositories without appropriate approval.

### P3.2 Actual database verification

Verify execution and integrity of:

- 05_checkout.sql
- 06_verify_checkout.sql

Check:

- Checkout bindings.
- Cart revision.
- Payment correlation.
- Order idempotency.
- Foreign keys.
- Unique constraints.
- Transaction boundaries.
- Concurrent processing.
- Recovery behavior.

### P3.3 Actual runtime verification

Verify:

- Successful online mock checkout.
- Payment failure and retry.
- Duplicate order prevention.
- Duplicate payment events.
- Payment timeout.
- Expired checkout.
- Invalid customer ownership.
- Cross-hotel access rejection.
- Late payment handling.
- Cancellation.
- Refund recovery.
- Unpaid order restrictions.
- Paid order release.
- Order visibility in Admin and Partner.

Use actual PostgreSQL persistence and authenticated
application sessions.

Do not manually update payment records to fake success.

### P3.4 Simulator protection

Verify the local customer simulator cannot be accessed in
production.

Ensure mock gateway controls cannot authorize real payments.

Verify simulator-only functionality remains isolated from
actual customer routes and live providers.

### P3.5 Acceptance

Complete:

- P3_ACCEPTANCE_REPORT.md
- P3_RUNTIME_TEST_EVIDENCE.md
- P3_SECURITY_REVIEW.md
- P3_VERIFICATION_REPORT.md

Record native mobile verification and identity-binding
limitations accurately.

Prepare the verified P3 Git checkpoint.

Proceed to P4 only after required acceptance and Git
authorizations are satisfied.

------------------------------------------------------------
PHASE P4 — PARTNER, RIDER AND BUSINESS OPERATIONS
------------------------------------------------------------

Target branch:

codex/rotihai-direct-p4

Create from the verified P3 checkpoint after authorization.

### P4.1 Cross-repository audit

Inspect the existing:

- RotiHai backend.
- Admin Portal.
- Customer website.
- Customer Mobile App.
- Partner Mobile App.
- Partner Web Portal.
- Rider Mobile App.
- Notification infrastructure.

Identify actual repository paths and active branches.

Prepare a cross-repository implementation matrix.

Preserve unrelated local changes.

Obtain approval for required native repository modifications.

### P4.2 Partner order management

Integrate eligible paid WhatsApp orders into the existing
Partner order lifecycle.

Implement or verify:

- New order visibility.
- WhatsApp source badge.
- New order push notification.
- Kitchen alarm.
- Order details.
- Product quantities.
- Variants.
- Special instructions.
- Payment confirmation.
- Order acceptance.
- Order rejection.
- Preparation start.
- Preparation time updates.
- Ready for pickup.
- Hotel self-delivery.
- Cancellation handling.

Do not release unpaid online orders to the kitchen.

Do not duplicate existing Partner queues.

### P4.3 Partner WhatsApp inbox

Provide an authorized hotel-specific conversation inbox.

Features:

- Active conversations.
- Unread messages.
- Customer support requests.
- Assigned conversations.
- Conversation search.
- Conversation history.
- Human handover.
- Agent assignment.
- Authorized manual replies.
- Bot pause.
- Bot resume.
- Conversation closure.
- Associated order reference.
- Conversation audit history.

Prevent simultaneous conflicting bot and human responses.

Respect messaging restrictions and customer privacy.

### P4.4 Partner notifications and alarms

Reuse existing push infrastructure.

Verify:

- New paid order notification.
- Correct partner recipient.
- Correct hotel ownership.
- Alarm playback.
- Duplicate notification prevention.
- Foreground application.
- Background application.
- Terminated application where supported.
- Notification permission handling.
- Order already accepted on another device.
- Notification dismissal and recovery.

Do not claim physical-device success without actual testing.

### P4.5 Rider integration

Reuse existing rider dispatch and delivery services.

Implement or verify:

- WhatsApp order eligibility.
- Delivery offer generation.
- Rider availability.
- Push notification.
- Rider alarm.
- Claim protection.
- Atomic assignment.
- Pickup location authorization.
- Food pickup confirmation.
- Customer delivery navigation.
- Delivery confirmation.
- Failed delivery handling.
- Delivery cancellation.
- Reassignment where supported.
- Rider earnings.
- Payout compatibility.

Never create duplicate delivery jobs.

Never expose customer addresses to unassigned riders.

### P4.6 Hotel self-delivery

Verify complete hotel self-delivery lifecycle.

- Eligibility validation.
- Delivery method selection.
- Delivery responsibility.
- Preparation completion.
- Out for delivery.
- Delivery confirmation.
- Failed delivery.
- Customer notification.
- Delivery payout calculation.
- Financial reconciliation.

Prevent a rider from claiming an order already assigned to
hotel self-delivery.

Preserve concurrency and assignment integrity.

### P4.7 Customer order tracking

Implement secure customer tracking through WhatsApp.

Support:

- Order received.
- Payment confirmed.
- Hotel accepted.
- Preparing.
- Ready for pickup.
- Delivery assigned.
- Picked up.
- Out for delivery.
- Delivered.
- Cancelled.
- Refund initiated.
- Refund completed.

Use committed authoritative order states.

Do not invent delivery estimates.

Use existing tracking mechanisms wherever possible.

Tracking links must have appropriate ownership protection
and expiration.

Customer App order history must only display orders linked
to the authorized customer.

### P4.8 WhatsApp notification orchestration

Use existing P1 inbox and outbox infrastructure.

Map authoritative order events to customer messages.

Support:

- Message deduplication.
- Retry handling.
- Delivery status.
- Failed delivery reporting.
- Approved message templates.
- Language-specific messages.
- Customer service window enforcement.
- Opt-out enforcement.
- Human handover coordination.

A failed WhatsApp notification must not reverse a valid
order or payment transaction.

### P4.9 Super Admin business dashboard

Extend the existing RotiHai Direct module.

Provide:

- Connected hotels.
- Active conversations.
- Customer support requests.
- WhatsApp orders.
- Pending payments.
- Confirmed payments.
- Cancelled orders.
- Refund status.
- Delivery status.
- Failed messages.
- Retry management.
- Integration health.
- Hotel-level configuration.
- Usage overview.
- Audit history.

Support filtering by:

- Hotel.
- Date.
- Order status.
- Payment status.
- Delivery method.
- Order source.

Enforce existing RBAC.

### P4.10 Financial integration

Verify existing:

- Billing snapshots.
- Payment receipts.
- Refund records.
- Hotel settlement.
- Rider payout.
- Hotel self-delivery payout.
- Wallet adjustments.
- Invoice compatibility.
- Tax classification.
- Settlement reports.

Preserve WhatsApp order attribution throughout the lifecycle.

Do not introduce an independent financial ledger.

Block live fiscal operations where required decisions or
existing capabilities remain incomplete.

### P4.11 End-to-end acceptance

Execute actual application workflows for:

A. Hotel self-delivery.

B. RotiHai rider delivery.

C. Hotel rejection after payment.

D. Customer cancellation.

E. Failed payment and retry.

F. Concurrent rider claims.

G. Failed delivery and recovery.

H. Human customer support handover.

I. Notification retry.

J. Two-hotel isolation.

K. Existing website and Customer App regression.

L. Financial reconciliation.

Produce actual database evidence, browser screenshots and
authorized mobile-device evidence.

Complete P4 acceptance before P5 activation.

------------------------------------------------------------
PHASE P5 — META WHATSAPP INTEGRATION AND PILOT
------------------------------------------------------------

Target branch:

codex/rotihai-direct-p5

### P5.1 Meta platform readiness

Review current official Meta documentation before implementing
provider-specific behavior.

Verify current requirements for:

- Meta Business Portfolio.
- Developer application.
- WhatsApp Business Platform.
- WhatsApp Business Account.
- Test phone number.
- Business verification.
- App review.
- Required permissions.
- Access tokens.
- Phone number ID.
- Webhook subscription.
- Message templates.
- Customer service window.
- Rate limits.
- India messaging pricing.
- Business App coexistence.
- Embedded Signup.

Do not assume previously documented Meta requirements remain
unchanged.

Prepare step-by-step instructions for the owner.

### P5.2 Real provider adapter

Complete the existing Meta Cloud API adapter.

Support:

- Incoming text messages.
- Interactive buttons.
- Interactive lists.
- Location messages.
- Supported media.
- Delivery receipts.
- Read receipts.
- Failed messages.
- Approved templates.
- Provider errors.
- Rate limiting.
- Retry classification.

Use supported API versions.

Implement secure:

- Raw webhook signature verification.
- Credential references.
- Token rotation.
- Connection revocation.
- Provider health checks.
- Environment isolation.

Never log access tokens or message secrets.

### P5.3 Automatic hotel routing

Verify actual WhatsApp message routing.

Customer sends Hi to Hotel A:

- Resolve Hotel A.
- Display Hotel A's branding.
- Display Hotel A's menu.
- Create Hotel A's conversation and cart.

Customer sends Hi to Hotel B:

- Resolve Hotel B independently.
- Display Hotel B's menu.
- Preserve isolation.

Customer must not select a hotel manually.

### P5.4 Real WhatsApp test integration

Prepare the hosted QA webhook and approved test configuration.

Do not activate live provider calls without explicit
authorization.

After owner approval:

- Use authorized Meta test number.
- Use approved synthetic test recipients.
- Send controlled test messages.
- Verify actual incoming messages.
- Verify outgoing interactive messages.
- Verify customer replies.
- Verify payment handoff.
- Verify notification delivery.
- Verify conversation recovery.

Do not use real customer data.

Do not enable production payments.

### P5.5 WhatsApp message templates

Prepare configurable templates for:

- Order confirmation.
- Payment pending.
- Payment successful.
- Hotel acceptance.
- Order preparation.
- Delivery assignment.
- Out for delivery.
- Delivered.
- Cancellation.
- Refund initiation.
- Refund completion.

Support appropriate language variants.

Track template approval status and provider identifiers.

Do not send unapproved templates.

Do not submit templates externally without authorization.

### P5.6 Pilot hotel readiness

Prepare pilot onboarding for one authorized hotel in Kurla West.

Verify:

- Commercial agreement.
- Hotel authorization.
- Number ownership.
- Menu accuracy.
- Operating hours.
- Delivery policy.
- Payment readiness.
- Partner training.
- Rider availability.
- Customer support.
- Refund process.
- Incident response.

Real hotel onboarding and customer transactions require
separate owner approval.

### P5.7 Pilot acceptance

Produce:

- Meta setup guide.
- QA configuration checklist.
- Webhook verification report.
- Actual test-number evidence.
- Message template inventory.
- Provider cost assessment.
- Pilot hotel onboarding checklist.
- Support escalation runbook.
- Rollback procedure.

Do not claim live pilot completion without actual evidence.

------------------------------------------------------------
PHASE P6 — MULTI-HOTEL SCALE, BILLING AND ANALYTICS
------------------------------------------------------------

Target branch:

codex/rotihai-direct-p6

### P6.1 Hotel self-onboarding

Provide Partner Portal functionality:

Settings → WhatsApp Commerce → Connect WhatsApp Business.

Implement the approved onboarding model using Meta Embedded
Signup or an approved authorized provider.

Support:

- Business authorization.
- Number ownership verification.
- Business account mapping.
- Permission validation.
- Connection status.
- Reconnect.
- Token refresh.
- Revocation.
- Disconnect.
- Suspension.
- Reactivation.

Never request that hotels manually share permanent access
tokens through ordinary forms or chat messages.

### P6.2 Existing WhatsApp Business numbers

Evaluate eligible WhatsApp Business App coexistence.

Support existing hotel numbers only when permitted by
current provider requirements.

Preserve existing business communications where supported.

Do not migrate, disconnect or deregister a hotel's active
number without explicit hotel authorization and recovery plan.

### P6.3 Hotel branding and configuration

Provide configurable:

- Hotel display name.
- Welcome messages.
- Supported languages.
- Operating hours.
- Menu availability.
- Ordering availability.
- Support timings.
- Human handover preferences.
- Customer notifications.
- Payment methods.
- Delivery preferences.
- Branding assets.

Validate changes against existing eligibility and business
policies.

### P6.4 WhatsApp QR codes and ordering links

Provide:

- Hotel-specific QR code.
- Official WhatsApp click-to-chat link.
- Prefilled greeting.
- Downloadable print-friendly QR.
- Table tent QR.
- Counter QR.
- Packaging QR.
- Social media ordering link.

Each QR or link must resolve to the correct authorized hotel
number.

Do not expose private account credentials or internal tokens.

### P6.5 WhatsApp Flows and catalog

Evaluate and implement approved structured WhatsApp experiences.

Support where available:

- Interactive menu browsing.
- Product selection.
- Quantity selection.
- Cart review.
- Address collection.
- Delivery confirmation.
- Final checkout review.

Use canonical RotiHai menu and pricing services.

If Meta catalog synchronization is implemented, maintain
synchronization status and failure recovery.

Never treat stale catalog prices as authoritative.

### P6.6 Subscription and commercial plans

Build configurable commercial plan management.

Support potential business models:

- Free trial.
- Fixed monthly subscription.
- Per completed order technology fee.
- Monthly order allowance.
- Usage-based charges.
- Hybrid subscription and transaction fees.
- Custom enterprise plan.

Do not activate proposed pricing without owner approval.

Super Admin must be able to configure:

- Plan name.
- Billing frequency.
- Trial duration.
- Order allowance.
- Overage policy.
- Technology fee.
- Feature entitlements.
- Effective date.
- Plan status.

Maintain versioned pricing history.

Do not retrospectively reprice completed transactions.

### P6.7 Usage metering

Track:

- Incoming messages.
- Outgoing messages.
- Message category.
- Provider cost where available.
- Active conversations.
- Completed orders.
- Cancelled orders.
- Refund adjustments.
- Subscription consumption.
- Billable usage.

Ensure idempotent usage recording.

Do not double-charge retried or duplicate events.

### P6.8 Billing and financial operations

Integrate approved WhatsApp commercial charges with existing
billing, invoicing and settlement infrastructure.

Support:

- Subscription invoices.
- Usage statements.
- Credit adjustments.
- Refund adjustments.
- Payment status.
- Outstanding balances.
- Reconciliation.
- Approved suspension policy.
- Plan changes.
- Billing history.

Do not independently determine GST or statutory treatment.

Do not automatically suspend existing active orders or
outstanding refunds because a subscription expires.

### P6.9 Business analytics

Provide dashboards for Super Admin and eligible hotels.

KPIs:

- Connected hotels.
- Active hotels.
- Incoming conversations.
- Menu views.
- Cart creation.
- Cart abandonment.
- Checkout conversion.
- Successful payments.
- Completed orders.
- Average order value.
- Cancellation rate.
- Refund rate.
- Delivery success.
- Repeat customers where authorized.
- Human handover rate.
- Messaging cost.
- Revenue by hotel.
- Revenue by channel.
- Subscription revenue.
- Technology fee revenue.
- Estimated contribution after recorded costs.

Clearly distinguish gross merchandise value, revenue,
collections, payouts and profit.

Define each metric and calculation.

### P6.10 Scale and reliability

Implement or verify:

- Multi-instance worker safety.
- Queue concurrency.
- Connection-level rate limits.
- Fair processing across hotels.
- Retry backoff.
- Dead-letter handling.
- Provider outage recovery.
- Token expiry alerts.
- Usage reconciliation.
- Database query performance.
- Pagination.
- Cache consistency.
- Observability.

Execute representative load testing using synthetic traffic.

Record actual measured performance and bottlenecks.

Do not claim unsupported scale capacity.

------------------------------------------------------------
PHASE P7 — AI CONVERSATIONAL ORDERING ASSISTANT
------------------------------------------------------------

Target branch:

codex/rotihai-direct-p7

### P7.1 AI architecture

Introduce a provider-independent AI interface.

Support configurable approved AI providers.

Allow AI functionality to be disabled globally or per hotel.

The deterministic P2 conversation flow must remain available
when AI is disabled, unavailable or uncertain.

Do not make AI mandatory for normal ordering.

### P7.2 Natural-language intent recognition

Support customer requests such as:

"Bhai 2 chicken biryani aur 4 roti bhej do."

"Ek paneer masala aur 3 butter naan."

"Chicken mein kya available hai?"

"Last order repeat karna hai."

"Order cancel karna hai."

"Delivery kitne time mein aayegi?"

Recognize:

- Browse menu.
- Product search.
- Add item.
- Remove item.
- Change quantity.
- View cart.
- Address update.
- Checkout.
- Track order.
- Cancellation request.
- Customer support.
- Repeat order when securely authorized.

AI must return structured intents that are validated by
deterministic application services.

### P7.3 Multilingual support

Support:

- English.
- Hindi.
- Hinglish.
- Marathi.

Handle:

- Common spelling mistakes.
- Roman Hindi.
- Mixed-language sentences.
- Local food terminology.
- Alternative product names.
- Quantity expressions.
- Customer corrections.

Do not automatically translate or modify customer delivery
addresses in a way that changes their meaning.

### P7.4 Menu-grounded product matching

AI must only recommend products available from the verified
hotel's authorized menu.

Support:

- Product aliases.
- Similar product matching.
- Variant clarification.
- Portion clarification.
- Availability checks.
- Dietary preferences.
- Allergen information where verified.

Never invent ingredients, allergen safety, prices,
availability or discounts.

If multiple products match, ask the customer to clarify.

### P7.5 AI cart operations

AI may propose structured cart changes.

The backend must validate:

- Hotel identity.
- Product ownership.
- Availability.
- Variant.
- Quantity.
- Price.
- Customer session.
- Current cart version.

All cart changes must use the existing authoritative cart service.

Provide a readable cart summary after updates.

AI must never directly create a financial transaction.

### P7.6 Voice note ordering

Evaluate WhatsApp-supported voice message handling.

Implement approved:

- Media retrieval.
- File validation.
- Temporary secure storage.
- Speech-to-text abstraction.
- Language detection.
- Transcript review.
- Intent extraction.
- Customer confirmation.
- Retention and deletion controls.

Example:

Customer voice note:
"Bhai do plate biryani aur ek cold drink bhej dena."

System:

- Transcribe.
- Extract item candidates.
- Match actual hotel products.
- Clarify variants.
- Confirm quantities.
- Update cart through existing services.

Do not place an order solely from unconfirmed voice input.

External transcription providers require approval before
sending customer content.

### P7.7 AI customer support

Support grounded answers for:

- Hotel opening hours.
- Menu questions.
- Product availability.
- Existing order status.
- Delivery status.
- Payment status.
- Cancellation policy.
- Refund status.

Retrieve authoritative data using scoped application services.

Do not invent operational information.

Escalate unresolved or sensitive complaints to human staff.

### P7.8 AI safety and privacy

Enforce:

- Strict hotel isolation.
- Structured output validation.
- Tool allowlists.
- Minimum necessary data access.
- Prompt injection resistance.
- Sensitive data redaction.
- Customer consent.
- Conversation retention controls.
- Provider timeout handling.
- Cost and usage limits.
- Audit history.

AI must never independently:

- Change product prices.
- Create discounts.
- Confirm payments.
- Mark orders delivered.
- Approve refunds.
- Authorize settlements.
- Reveal private customer data.
- Bypass hotel eligibility.
- Override delivery policies.
- Execute unrestricted database queries.

### P7.9 AI quality evaluation

Create a versioned synthetic evaluation dataset covering:

- English orders.
- Hindi orders.
- Hinglish orders.
- Marathi orders.
- Ambiguous products.
- Wrong quantities.
- Invalid menu items.
- Unavailable products.
- Customer corrections.
- Voice transcription errors.
- Cross-hotel requests.
- Unauthorized order tracking.
- Malicious instructions.
- Unsupported financial requests.

Measure:

- Intent recognition accuracy.
- Product matching accuracy.
- Quantity extraction accuracy.
- Clarification rate.
- Successful cart completion.
- Incorrect action rate.
- Human handover rate.
- AI cost per conversation.
- Response latency.

Use measured evidence before recommending AI activation.

------------------------------------------------------------
7. DATABASE DEVELOPMENT POLICY
------------------------------------------------------------

For every phase:

Inspect existing PostgreSQL schema and migration history.

Before creating any table or column:

- Verify existing equivalents.
- Evaluate reuse.
- Verify relationships.
- Define foreign keys.
- Define uniqueness constraints.
- Define indexes.
- Define transaction boundaries.
- Define concurrency controls.
- Define retention requirements.

Provide clearly ordered migration scripts covering:

1. New tables.
2. Existing table alterations.
3. Indexes and constraints.
4. Required seed data.
5. Verification queries.
6. Rollback or forward recovery instructions.

Continue the existing migration numbering convention.

Never run migrations automatically.

Wait for owner confirmation of manual execution.

Do not introduce destructive changes without explicit approval.

Never delete existing customer, partner, order, payment or
settlement records.

------------------------------------------------------------
8. TESTING AND ENVIRONMENT POLICY
------------------------------------------------------------

Use the same authorized local PostgreSQL development database
used by the actual RotiHai applications.

Verify environment and database identity before access.

Use disposable databases only for supplementary testing
where required by existing test infrastructure.

Do not substitute fixtures for actual runtime acceptance.

Testing requirements:

- Unit tests.
- Integration tests.
- PostgreSQL concurrency tests.
- API contract tests.
- Authenticated browser tests.
- Cross-hotel isolation tests.
- Security tests.
- Failure recovery tests.
- Existing regression tests.
- Mobile application verification where available.
- Actual application end-to-end workflows.

Use synthetic records with clearly identifiable prefixes.

Preserve test records for owner inspection.

Never contact real customers.

Never use live payment credentials during development.

Hosted QA access requires separate authorization.

Preserve production isolation.

------------------------------------------------------------
9. ENVIRONMENT AND FEATURE MANAGEMENT
------------------------------------------------------------

Follow the centralized RotiHai environment and feature
management architecture.

Avoid unnecessary Render environment variables.

Infrastructure and provider credentials remain protected.

Ordinary business settings should be managed through
Super Admin where supported.

Support effective feature decisions for:

- WhatsApp Commerce.
- Hotel connection.
- Automated ordering.
- Human support.
- Online payment.
- Customer notifications.
- WhatsApp Flows.
- Subscription billing.
- AI ordering.
- Voice ordering.

Do not bypass mandatory security or financial requirements
through an Admin toggle.

Local:

- Mock providers.
- Synthetic customers.
- Authorized local PostgreSQL.

Hosted QA:

- Approved QA database.
- Approved test credentials.
- Approved recipients.
- No real financial transactions.

Production:

- Disabled until separately authorized.
- No QA credentials.
- No simulator.
- No mock payment controls.
- No synthetic customer access.

------------------------------------------------------------
10. DOCUMENTATION REQUIREMENTS
------------------------------------------------------------

Maintain the following documents throughout implementation:

- ROTIHAI_DIRECT_BRD.md
- MASTER_REMAINING_IMPLEMENTATION_PLAN.md
- IMPLEMENTATION_PLAN.md
- REQUIREMENT_TRACEABILITY_MATRIX.md
- TECHNICAL_ARCHITECTURE.md
- DATABASE_DESIGN.md
- API_CONTRACTS.md
- BUSINESS_RULES.md
- TEST_STRATEGY.md
- META_WHATSAPP_SETUP.md
- DECISION_REGISTER.md
- PHASE_STATUS.md

For every phase create:

- P{N}_IMPLEMENTATION_REPORT.md
- P{N}_VERIFICATION_REPORT.md
- P{N}_ACCEPTANCE_REPORT.md
- P{N}_RUNTIME_TEST_EVIDENCE.md
- P{N}_SECURITY_REVIEW.md

Also maintain:

- KNOWN_LIMITATIONS.md
- DEFERRED_REQUIREMENTS.md
- RELEASE_CHECKLIST.md
- ROLLBACK_RUNBOOK.md
- BUSINESS_OPERATIONS_GUIDE.md
- HOTEL_ONBOARDING_GUIDE.md
- ADMIN_USER_GUIDE.md
- INCIDENT_RESPONSE_RUNBOOK.md

Each requirement must be traceable to:

- BRD requirement ID.
- Implementation phase.
- Source files.
- Database changes.
- API endpoints.
- Test cases.
- Execution evidence.
- Acceptance status.
- Outstanding dependencies.

Do not generate repetitive placeholder documentation.

Documents must reflect actual verified implementation.

------------------------------------------------------------
11. GIT AND BRANCH MANAGEMENT
------------------------------------------------------------

Maintain dedicated branches:

- codex/rotihai-direct-p3
- codex/rotihai-direct-p4
- codex/rotihai-direct-p5
- codex/rotihai-direct-p6
- codex/rotihai-direct-p7

Each subsequent branch must originate from the verified
preceding checkpoint.

Preserve:

- main
- qa
- backend-modernization
- Existing unrelated worktrees.
- Existing uncommitted changes.

Before any Git checkpoint:

- Review complete diff.
- Detect accidental unrelated files.
- Scan for credentials.
- Exclude local screenshots and private evidence.
- Exclude environment files.
- Verify build results.
- Verify test results.
- Record known limitations.

Do not automatically commit or push.

Request explicit owner authorization where required.

Do not merge into QA or main without separate approval.

Do not deploy automatically.

Do not submit EAS builds or OTA updates automatically.

------------------------------------------------------------
12. FINAL PRODUCTION READINESS ASSESSMENT
------------------------------------------------------------

After P7 implementation, conduct a complete independent
release-readiness assessment.

Review:

- All BRD requirements.
- All deferred business decisions.
- Full customer ordering lifecycle.
- Hotel onboarding.
- WhatsApp ownership verification.
- Provider permissions.
- Authentication and authorization.
- Customer privacy.
- Order idempotency.
- Payment verification.
- Delivery execution.
- Refund recovery.
- Financial reconciliation.
- GST and invoice readiness.
- Partner isolation.
- Notification reliability.
- AI safety.
- Database performance.
- Load testing.
- Backup and recovery.
- Monitoring.
- Failure alerts.
- Rollback capability.
- Business continuity.
- Existing application regression.
- Operational support readiness.

Provide separate readiness decisions for:

1. Local development.
2. Hosted QA.
3. Authorized Meta testing.
4. Single-hotel pilot.
5. Multi-hotel pilot.
6. Commercial production.
7. AI activation.

Do not treat completion of development as automatic
production authorization.

------------------------------------------------------------
13. FINAL ACCEPTANCE CRITERIA
------------------------------------------------------------

The complete RotiHai Direct platform must demonstrate:

- Correct automatic hotel identification.
- Independent multi-hotel conversations.
- Dynamic menu integration.
- Persistent cart and session recovery.
- Authoritative checkout pricing.
- Secure customer identification.
- Verified online payment.
- Exactly one canonical order per confirmed checkout.
- Existing Partner order processing.
- Existing Rider delivery integration.
- Eligible hotel self-delivery.
- Customer order notifications.
- Human support.
- Correct financial reconciliation.
- Secure multi-hotel onboarding.
- Configurable commercial plans.
- Accurate usage reporting.
- AI-assisted ordering with deterministic validation.
- No cross-hotel customer data leakage.
- No duplicate charges.
- No duplicate delivery jobs.
- No production exposure during development.
- No regression in existing marketplace workflows.

Explicitly deferred requirements must remain visible in
the final report.

Do not claim 100% completion while mandatory requirements
remain unverified.

------------------------------------------------------------
14. FINAL EXECUTION INSTRUCTION
------------------------------------------------------------

Begin immediately with P3 formal closure.

Then follow the approved sequence:

P3 Acceptance
→ P4 Business Operations
→ P5 Meta Integration and Pilot
→ P6 Multi-hotel Scale and Billing
→ P7 AI Ordering
→ Final Production Readiness Assessment

This master prompt defines all remaining implementation
requirements.

Do not ask me to provide the next phase prompt again.

At each phase boundary, provide:

1. Completed requirements.
2. Actual implementation evidence.
3. Files modified.
4. Database scripts.
5. Test results.
6. Regression results.
7. Security findings.
8. Deferred requirements.
9. Remaining blockers.
10. Required owner approvals.
11. Git checkpoint readiness.
12. Next phase GO/NO-GO.

Request only genuine pending approvals for migrations,
Git operations, external providers, credentials, commercial
decisions, native repository modifications and deployments.

After the required approval is received, resume from the
recorded phase status using this master implementation plan.

Never skip acceptance gates or silently invent missing
business policies.

Start with P3 formal closure now.

## P3 owner decision

Owner accepted P3 with the recorded verification limitations and authorized checkpoint publication followed by P4 on a separate branch after remote SHA verification. This supersedes prior pending gate decisions. Outstanding device and provider checks remain open. COD stays blocked. P7 remains on hold.
