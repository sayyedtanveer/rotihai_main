# Hybrid Delivery final gap analysis

**Disposition · NO-GO for live Hybrid activation.** The isolated tests prove most routing and financial mechanics. They also show that an unsigned restaurant can enter the self-delivery lane and that an in-flight hotel commitment can be added after general kitchen suspension.

| Founder’s question | Finding |
|---|---|
| Is everything implemented? | No. Admin policy configuration, per-order Partner choices, rider fallback, and frozen ledgers exist. Consent, effective-policy visibility, and some operational controls are missing. |
| Can Admin fully configure it from existing UI? | Partially. Admin can configure restaurant eligibility, minimum, below-minimum compensation, fallback, and independent customer/rider slabs. Above-minimum compensation is fixed to ₹0. Admin cannot verify a signed effective Hybrid arrangement, independently approve delivery readiness, or see every active blocker for a vendor. |
| Can the Partner see and accept the delivery arrangement? | No. Both clients show per-order amounts and actions. Invited Web O1 onboarding supports its own agreement. Mobile Profile shows generic readiness. Neither binds consent to the effective Hybrid vendor revision. |
| Can the Partner choose self-delivery or a RotiHai Rider? | Yes, for a managed restaurant order where each choice is authorized. The acceptance action selects an initial lane, with a later separate hotel commitment. Home Chef orders follow platform delivery. Food acceptance does not guarantee rider availability. |
| Is the customer delivery fee always correctly applied? | No guarantee today. V2 charged the configured fee in the tested Home Chef/Hotel pricing paths, including at ₹200/₹300/₹500. V2 defaults off in the inspected configuration. V1 can waive delivery by subtotal. Subscription covered drops remain separate. Web and Mobile consume the same authoritative quote contract. |
| Does payout match the agreement? | It matches the frozen Admin configuration in the tested fixtures. The app cannot establish what the Partner signed. Examples were ₹25 hotel below minimum, ₹0 hotel above minimum, and ₹22 Rider for completed fallback. No external payment was sent. |

## P0 · Release blockers

- **PARTNER CONSENT MISSING.** Require acceptance of immutable restaurant terms before new Hybrid enrollment. Reuse O1 identity, authenticated acceptance and audit mechanisms where appropriate. Bind the acceptance and independent readiness approval to the exact eligible vendor terms and material dependencies, including payout, fallback and settlement. Require renewed acceptance for a material change. Preserve frozen old orders and record the transition.
- **CONFIGURATION MISSING.** V2 must have positive matching slabs and an explicit controlled rollout before ordinary orders can reliably avoid V1 automatic waivers. The current resolver additionally requires `NODE_ENV` of `development` or `test`, an explicit prerequisites flag, and working schema/guards. A production environment cannot enroll managed orders by toggling flags alone in the current implementation. Keep activation off pending an approved release change.
- **IMPLEMENTATION GAP.** Current general suspension prevents new food acceptance. Decide and enforce how a suspended hotel may finish previously accepted orders, with a deliberate, auditable reassignment or completion path. The tested engine allowed a new hotel commitment after suspension. If already picked up, preserve evidence and reach the agreed completion or support state.

## P1 · Operations and UX

- **CODE EXISTS BUT NOT VISIBLE IN UI.** Effective revision and rate selection exist in the resolver. Expose the selected vendor revision, time, dependencies and specific blockers to Admin and the Partner’s permitted commercial view.
- **IMPLEMENTATION GAP.** Per-order payout and actions are present. Add a Partner terms view displaying minimum, above/below earnings, fallback, settlement, version, consent and current approval. Determine whether a neutral **Accept food** step is needed before choosing delivery.
- **IMPLEMENTATION GAP.** Consider a scoped pause for self-delivery and define what happens to in-flight assignments. Current Hotel availability and kitchen operations are separate. Confirm whether negotiated nonzero above-minimum compensation is needed before adding a field.
- **RUNTIME TEST BLOCKED.** Current audit verified browser fixtures and native tests. An authenticated release build on approved Partner, Customer and Rider devices with the isolated backend remains to be verified. Seven stale backend engine fixtures need repair and a rerun. No real FCM was attempted in this audit.
- **DATABASE MIGRATION STATUS UNVERIFIED.** The consolidated SQL installed on a disposable PostgreSQL 17.5 cluster. The existing local and production databases were outside authorized inspection. Check the target with the read-only package and confirm O1 and payout evidence schema separately before requesting any migration approval.

## SQL and configuration

- Hybrid package [Hybrid migration execution guide](../../database/manual-migrations/hybrid-delivery/08_MIGRATION_EXECUTION_GUIDE.md) with 01 preflight, 02 consolidated schema and 05 postflight. It includes policy revisions, protected quote and order snapshot columns, execution/events, Rider service coverage, offer outbox, push device/job/receipt storage and subscription Rider agreement/ledger. Use the repository’s package instructions to identify any skip/review step. No existing DB was changed.
- O1 and settlement evidence live in the separate Business Operations pack, including `01_SECURITY_AND_PRIVACY_SCHEMA.sql` and `02_PARTNER_ONBOARDING.sql`, or the Admin Setup Business Operations installer for applicable existing installations. An installation does not create the missing acceptance-to-Hybrid runtime relationship. Any additional link or constraint should be reviewed after that design is approved.
- The inspected backend `.env` and ambient shell had no values for `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED`, `ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED`, `ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED` or `ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED`. V2 and both Hybrid gates therefore default off for that configuration. The already running server’s process environment and production configuration were not inspected. Test-only process flags permitted the disposable run. The drain switch is also unset and cannot run the worker on its own.
- Before a pilot, verify release API origin for Rider, approved test devices and accounts, curated restaurants, matching customer/rider slabs and recorded consent. Keep historical proof and sandbox evidence distinct. No flags, application code, agreements or existing databases were modified for this audit.

## P2 · Audit improvements

Render the current version and effective coverage in the hotel screen and make an unclaimed rider offer and its escalation visible in Admin and Partner history. Add documented device and role coverage for each A–O scenario with the synthetic backend.

Sources [runtime flags and PostgreSQL prerequisites](../../server/hybridDeliveryPolicyResolver.ts#L64) · [pricing version](../../shared/deliveryUtils.ts#L56) · [legacy waiver](../../shared/deliveryUtils.ts#L191) · [Web checkout quote](../../client/src/components/CheckoutDialog.tsx#L1115) · [Mobile checkout quote](../../../rotihai-user/src/presentation/user/screens/CheckoutScreen.tsx#L86) · [payout evidence](../../server/payoutEvidence.ts#L28) · [scenario and test results](HYBRID_DELIVERY_RIDER_FALLBACK_E2E.md).
