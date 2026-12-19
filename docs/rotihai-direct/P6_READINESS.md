# P6 implementation and non-AI readiness review

Historical checkpoint. Use the [P6 acceptance report](P6_ACCEPTANCE_REPORT.md) for the latest local run and remaining release decisions.

## Decision

P5 was published and fast-forwarded from remote QA 346d828 to 2987dd6059e7dda56c99245ae20dbfa005c7c4fa with owner approval. No divergence. Remote P5 and QA matched. The owner explicitly requested parallel P6 development before P5 Meta evidence. P6 is isolated on codex/rotihai-direct-p6, uncommitted. Production, P7 and commercial activation excluded.

**NO-GO for formal P5/P6 closure, paid pilot and production.** Local backend integration passed within the scope below. Hosted QA health returned HTTP 200 once with X-QA-Revision matching P5 and subsequently returned 502, including readiness request 2442b5bb-a582-4011. The unsigned webhook GET returned 404 during the successful health probe. Both frontend shells returned 200. A shell response is not authenticated functional verification. These were initial probes. Render QA recovered on 2987dd6 after the original readiness timeout on port 10000. The underlying startup delay remains unexplained. A same-revision retry succeeded. After owner-approved generation of DIRECT_MOCK_SIGNING_SECRET, DIRECT_MOCK_VERIFY_TOKEN and DIRECT_SUBJECT_KEY the second deploy succeeded too. Health and readiness returned 200 with the P5 revision. Unauthenticated connections changed from 404 to 401 and webhook GET from 404 to 503. The latter is the Direct intake guard. Check hosted feature eligibility and the WhatsApp business switch before enabling any hotel. No change to those switches, hosted schema or Meta configuration. No authenticated hosted order test. GitHub reported Vercel success.

## Latest local rerun

Order e6d24778-31bb-401c-831f-27a1c8c85297 completed once. Mock hotel statement 2f5f0dcb-7ba5-4358-9744-532713a893cd reconciled ₹160. Rider accrued ₹10 without a payout. Order invoice TD86E/26/000001 produced a 2037-byte test PDF. The separate Direct finance preview returned ₹11.25 in two lines before adjustments. The authorized finance route replayed the snapshot and rejected a conflicting replay and incorrect rule category. Only a test rule was used. All four linked cases rolled back, including cancel, rejection with refund and missing-cost hold. The repeated 20,000 inserts produced 10,000 unique rows in 1458 ms with 26 ms p95 across 20 reads.

Eight concurrent PostgreSQL sessions competed for a dispatch slot. One won and seven deferred without consuming retries. Another hotel proceeded independently. Expired recipient entries are pruned on the next successful reservation. These are database tests. Actual provider throughput remains unverified.

## Earlier local test evidence

From the P6 backend worktree, with port 5002 idle, the existing local A/B fixture contracts and an approved development env file, run

    node --import tsx tests/direct-p4-linked.cjs --rollback <local-env-path> --commerce

Run each of --reject, --cancel and --missing-cost separately after --commerce. This harness expects the pre-11 schema. It verifies the actual cluster, runs on 127.0.0.1:5432/rotihai inside one serializable transaction, rehearses the body of 11 without committing and reads 12. It checks five RLS tables and five triggers. The existing database already had wa_provider_scope, so 09 was not repeated. There is no persistent P6 installation. Avoid competing local sessions during the test as DDL holds locks until rollback.

- Order 66bfae39-d7b6-4192-9b9b-2ed793be7d15. Signed local WhatsApp fixture, language, canonical catalog, cart, pin, OTP, review, retry, one ₹259 receipt, Admin release, Partner acceptance, Rider delivery and customer notice. 13 inbound and 14 outbound events, one cart, one order, one paid and one completed. Repeated update retained one completion.
- Hotel ₹160 simulated paid on statement f789cd85-a279-4ab5-88e7-c38f7143ef9c. Rider ₹10 earned. Test order invoice T2EB0/26/000001 was 2037 bytes. No actual transfer, tax filing or subscription invoice.
- Existing Partner authorization, signed A/B isolation, replayed proof denied, stale profile rejected, blocked Partner pricing writes, reactivation restricted, revoked link refused. A new pending connection persisted under the correct hotel until rollback. Original signed profile excludes new IDs by design. Enrollment was tested after the linked order on the existing fixture, not a live sign-up followed by an order on that new number.
- The DB correctly refused a second Super Admin. Protected operator bootstrap remained intact. The normal admin endpoint rejected a managed actor without access. Positive commercial admin commands used a separate local test-only Express router with a random in-memory test identity. This does not prove a signed-in Super Admin browser journey. No application authorization bypass was installed.
- Simulation only. ₹10 base plus ₹1.25 for one completed order. ₹1.25 credit, ₹10 payment, ₹0.50 refund and corresponding receipt resulted in zero balance. ₹0.25 test cost yielded ₹9.75 illustrative contribution before other costs. No default commercial rate, collection, payout deduction or tax rule.
- Separate runs confirmed one unpaid cancellation, one ₹259 refund after replay and no payout for missing cost. Rollback verified. Two tenants, 20,000 attempted usage inserts with 10,000 unique keys in 1,366 ms. Twenty alternating reads had 28 ms p95. This is sequential local SQL throughput, not worker or provider capacity.
- Tests use mock transports for number verification, grant denial and coexistence gating. No live Meta, SMS or payment requests.

## Scope by master requirement

|Scope|Available locally|Open verification or work|
|---|---|---|
|P6.1–2|Partner Dashboard → WhatsApp Commerce → Request connection. A local demo or gated Embedded Signup captures code and WABA/phone, validates membership and granted permissions against configured QA assets. Five-minute single-use challenge. Pause, recheck and revoke local link.|No arbitrary hotel enablement. Test the real app, grants, provider subscription, number registration and authorized rotation/revocation. OAuth proof is discarded. Outbound still uses P5 secret references. No automatic renewal. Existing Business App numbers require explicit approval and recovery.|
|P6.3|Welcome, languages, menu controls, support times and notification preference. India-time schedules restrict existing availability. Online-only payments and existing delivery policy.|Brand assets, granular privileges, UI acceptance and handover timing UAT.|
|P6.4|Active verified number only. Click-to-chat plus downloadable table, counter and packaging QR PNGs. No live URL for mock registrations.|Print, scan and prove routing on authorized phones.|
|P6.5|Existing deterministic interactive menu, variant, quantity, cart, address and canonical checkout. No stale external catalog prices.|Meta-hosted Flows and external catalog sync are not enabled. Require provider selection, approval and device validation.|
|P6.6–8|Monthly/annual plan history and usage statements in paise. Preview entries are separate from order finance. Order financial path tested end to end.|Owner-approved rates, prorating, tax classification, plan entitlement enforcement, invoice posting, commercial reconciliation, suspension policy and finance sign-off pending.|
|P6.9|Partner and Super Admin monthly dashboards cover chat, cart, order, collection, refund, handover and simulated fees.|No cross-channel net profit, authorized repeat-customer metric or provider cost import. No live financial claims.|
|P6.10|Scoped SQL, uniqueness, row locks, existing retries and dead letters, 20-row pagination and measured load.|Cross-worker reservation and the expiry warning are implemented. Sustained fairness, provider outage recovery, observability and sustained load still pending.|

## Release and recovery

1. Monitor hosted QA readiness after recovery. Inspect Render service events, memory and redacted startup failures for the exact revision. Check the approved QA project and schema privately. Keep production credentials absent. See [P5 guide](P5_PILOT.md). For non-Meta QA, review server-only DIRECT_MOCK_SIGNING_SECRET, DIRECT_MOCK_VERIFY_TOKEN, DIRECT_SUBJECT_KEY and JWT_SECRET. They must be distinct and at least 32 characters. Never use the real Meta secret for mock traffic. A configured mock listener is different from the local-only customer simulator.
2. To rehearse P6 outside the rollback harness, first review and back up the authorized database. Confirm constraints with 10. Only after publication approval and migration authorization apply 11 once and verify 12. Require five RLS-enabled tables, five enabled triggers, zero invalid rows and an application role with authorized access. Monitor trigger costs on shared finance tables. Restart after installation.
3. For a future approved QA test use the [Embedded Signup implementation](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation), domain allowlist and valid OAuth redirect URIs. Configure DIRECT_META_APP_ID, DIRECT_META_CONFIG_ID and DIRECT_EMBEDDED_SIGNUP separately from P5. Keep DIRECT_META_COEXISTENCE off without written authorization. Only approved synthetic hotel routes are accepted. Never collect a hotel's token via chat or a form. Check the correct WABA, consent and permissions before activation.
4. Pause affected connections, retain existing fulfillment and refund operations and shut down new intake if the rollout fails. Restore the last approved app release. Reverting code alone does not remove triggers. Review the separate rollback script with the DBA. Preserve the usage history and reconcile the interruption before resuming. No automatic rollback, deployment or billing.

P7 remains deferred and is not a dependency for non-AI launch.

Direct, hosted QA policy, finance and settlement regression suite passed 166, failed 0, skipped 1 (opt-in P1 writes). TypeScript no-emit, Vite client and esbuild server passed. The existing large web bundle warning remains.
