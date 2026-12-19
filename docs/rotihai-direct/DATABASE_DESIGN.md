# Proposed PostgreSQL changes

## Local runtime result • supersedes earlier preflight status

Installed local schema verified by 02 in read-only mode. Seven PK, seven FK, seven RLS-enabled tables, twelve named indexes and no invalid constraints or indexes. Cross-scope FK, duplicate active session and rollback probes passed. Earlier Supabase QA schema remains unverified. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

No SQL delivered or applied. Validate Drizzle declarations, manual billing SQL, gateway and hybrid migrations and the QA bootstrap inventory against an explicitly authorized local catalog. Resolve historical journal gaps first. Existing chef IDs are text, order and quote IDs varchar in shared/schema.ts. Confirm actual FK targets, collations, grants, time zones and nullability before writing scripts.

|Order|Logical relation and fields|Integrity and access|
|---|---|---|
|01 P1|wa_connections — id, environment, provider, chef_id, business_account_id, phone_number_id, masked display, credential_ref, status, approved_at, revoked_at, revision|Unique environment/provider/phone. Verify WABA equality on every callback. FK chefs, unique id/chef scope. Never repoint history to another chef.|
|02 P1|wa_inbox_events — connection, event_key, received_at, sequence, encrypted payload ref, state, attempts, lease_until, next_attempt_at, safe_error|Unique connection/event_key. Distinguish inbound message from each receipt transition. Index due state/time and lease expiry. Unknown mappings get separate minimal audit only.|
|03 P1|wa_conversations — id, connection, sender HMAC and protected destination ref, nullable verified customer link, state, version, last_inbound_at, expiry, assigned_staff, unread marker|One active row per connection/sender via partial unique index. Scoped membership FK or validated membership relation. Index connection/state/activity/id and assignment.|
|04 P1|wa_messages — conversation, connection, direction, provider ID, type, protected body ref, redacted preview, status, timestamps. wa_outbox — conversation, connection, intent_key, template version, payload ref, attempts, lease, next attempt, status, provider ID|Composite conversation/connection FK. Unique connection/provider message ID when known and connection/intent. History cursor by conversation/time/id. Index due and dead rows.|
|05 P1|wa_audit — actor, scope, action, correlation, redacted before/after, occurred_at. Direct enabled flag in existing controls|Append-only audit, scoped time index. Default off. No switches can override deployment denial.|
|06 P2|wa_consents — subject, connection, purpose, evidence ref, grant/revoke times. wa_templates — account, provider template ID, locale, purpose, version, approval, checked_at|Index current subject/purpose and account/locale/version. Missing or stale eligibility denies send.|
|07 P2–3|wa_checkout_links — conversation, connection, cart revision and expiring selection refs, quote ID, reviewed hash, expiry, confirmation key, order ID, payment attempt ref|Bind guest checkoutQuotes to subject and connection. Unique confirmation and non-null order mapping. FK canonical orders and gateway attempts after key verification. Use canonical cart if available. Never persist another financial ledger.|
|08 P3|orders — additive source and nullable connection attribution, policy version in snapshot|Existing reads retain legacy semantics. WHATSAPP requires matching connection and chef. Index chef/source/created time. Reuse billingQuoteId, billingIdempotencyKey and billingRequestHash. Never label legacy rows without evidence.|
|09 P6|wa_usage — connection, event, category, units, cost minor units, currency, rate version, adjustment reference|Unique billable event/category per connection. Index period and hotel. Adjust by compensating events. Feed existing invoicing.|

All child access derives scope through constrained parents. Prevent cross-scope writes with composite keys or transactional checks where existing keys are insufficient. Separate worker, support and finance privileges. Encrypt sensitive references, rotate keys with dual-read transition and index expiry for purge. Retain only approved evidence. No cascade from disconnect to orders or tax records.

For each approved phase supply numbered owner-run SQL, prerequisites, lock and row estimates, duplicate preflight, forward/backward compatibility checks and verification queries. Add nullable columns first, batch justified backfills, build large indexes outside blocking transactions where appropriate, then validate constraints. Rehearse on approved fixtures. On failure disable writers, drain leases, revert application readers, retain evidence and repair forward. Remove empty additions only after dependency checks and separate approval. Never drop referenced or paid history.

## P1 actual migration inventory • unexecuted

The preceding table is the target design. The P1 subset is in [01_foundation.sql](../../migrations/rotihai-direct/01_foundation.sql) and [02_verify.sql](../../migrations/rotihai-direct/02_verify.sql). Static review covered the existing chefs.id text FK, partner_users membership join, scoped uniqueness, additive objects, no domain rewrites, privileges and transaction boundary. Independent DBA approval and execution are pending.

- One wa_settings environment row starts disabled. wa_connections accepts mock identifiers only. wa_inbox_events deduplicates each incoming message or status by connection. Conversation and message linkage uses composite scope. Outbox links the exact message and conversation. Audit records actor, command fingerprint and sanitized transitions. No new customer, partner, order, invoice or cart. No real credential or destination field in P1.
- Inbound work uses short row locks with rollback on crash. Outbound work uses persistent leases. Message history is redacted metadata only. The welcome configuration is shared test copy and must contain no private material. Synthetic events older than seven days are rejected. Sweep removes resolved message and event metadata after eight days and expired empty sessions after eight more days from expiry. Uncertain intents, connections and audit evidence remain for review. Final retention, deletion/export policy and key rotation require owner approval before expanding scope.
- Only after approval, verify the exact server, database, schema, owner role, backup and absence of preexisting wa_ objects. Confirm gen_random_uuid(), public.chefs, public.partner_users, existing indexes, privileges and ability of the backend owner to use RLS-protected tables. No anonymous grants. Verify runtime role is not an untrusted browser role. Inspect lock impact on chefs and run in a maintenance window. No existing-row backfill expected.
- Run 01 once as a single script on local development or Supabase QA, then run 02 read-only. No session parameter is needed. The initial disabled setting uses the database name to label rotihai as local and postgres as qa. This cannot distinguish Supabase projects sharing the same database name. Select the QA project in the dashboard before running. Expect seven RLS-enabled tables, one disabled setting matching the environment, valid constraints, no duplicate sessions and no queued messages. Verify all grants and tenant-denial tests before activation. No automatic runner.
- Rollback before commit with ROLLBACK. After commit keep the switch off, stop workers and revert application wiring. Preserve evidence. Only after a separate empty-install check and approval remove wa_audit, wa_outbox, wa_messages, wa_conversations, wa_inbox_events, wa_connections and wa_settings in that dependency order without CASCADE. For used installations retain records and repair forward.

## Acceptance preparation • migration review

The reviewed 01 is for a fresh local installation. The earlier QA install is separate and must not be overwritten. No target parameter required. Select 127.0.0.1 port 5432 and database rotihai in the local SQL client, use the trusted application owner and an idle session. Back up first. Run 01 as one complete batch once. A duplicate relation deliberately aborts the transaction without overwriting rows. On error roll back the failed transaction and inspect the existing objects. Do not drop or recreate them. Run 02 separately as a complete read-only batch. Inspect the summary SELECT before ROLLBACK. A fresh local install has local, false, revision 0, seven tables with RLS, seven PK and FK constraints each, twelve named indexes and zero invalid objects, policies, public/client table grants, duplicates, connections or queued work. Review non-owner grants and actual runtime access separately. Changes from the older script are recorded in P1_ACCEPTANCE_REPORT.

## P2 additive migration

[03_journey.sql](../../migrations/rotihai-direct/03_journey.sql) extends the four P1 tables. wa_connections holds optional per-hotel configuration and its revision. wa_inbox_events carries authenticated ciphertext until successful processing. wa_conversations is the cart header under the existing unique live connection and sender pair. The encrypted session holds lines, notes, address, choices, language and review. Projections expose state, units, revision, expiry, error, configuration version, optional partner and unique quote reference. wa_outbox binds encrypted replies to conversation and configuration revisions. Deadlines, assignees and hotel activity are indexed.

The P1 worker orders events by sender, serializes with advisory and row locks and saves session and outgoing intent together. The existing billing service writes a quote separately. A worker rollback may leave an unused expiring quote. No stock or payment reservation. Keep the subject key stable. Rotation, ciphertext retention, old quote cleanup and deletion of referenced accounts need lifecycle review before rollout. The partner FK ensures existence. Hotel membership is enforced by the authenticated SQL join.

Apply once manually following [the runbook](P2_IMPLEMENTATION_REPORT.md). On timeout roll back the failed transaction and investigate locks. For application rollback disable Direct, drain workers and leave additive columns in place. Do not drop session data or revert a worker while P2 intents remain queued.

## P3 manual runbook

No automatic migration. Keep Direct and both checkout flags off. After separate approval, back up the existing local rotihai database on 127.0.0.1 port 5432. Confirm the P2 tables, checkout_quotes, orders, users, order_gateway_attempts, order_gateway_refunds and payment_receipts exist. Stop if a dependency is absent. Never point this procedure at a hosted system.

1. Inspect [05_checkout.sql](../../migrations/rotihai-direct/05_checkout.sql). Run once as the authorized local schema owner. Four existing authorities remain unchanged. The only new table is wa_checkouts with five FKs, including a composite connection and conversation FK. An order requires a customer, reviewed quote and updates consent. Unique keys protect capability hash, cart revision within a conversation, review and order. Indexes cover owner, expiry and event scanning. RLS enabled with no public policies. Verify backend role access separately.
2. Run [06_verify_checkout.sql](../../migrations/rotihai-direct/06_verify_checkout.sql) against the same target. Expect local disabled, RLS true, validated constraints, valid indexes, all three payment dependencies present and zero initial or mismatched rows. Check the backend role can actually read and write through RLS. The verification transaction ends in ROLLBACK.
3. Confirm results before enabling any P3 runtime test. On lock timeout roll back and investigate. For code rollback disable Direct, drain workers, retain mappings and evidence, and ensure the old sweeper does not delete referenced conversations. Do not drop funded order records. Unsubmitted mappings expire and are removed after a day. Submitted mappings retain conversation keys for reconciliation. Define final retention before rollout.

## P3 reviewed installation · supersedes the earlier runbook

Review scope is static. Compare 01_foundation.sql, 03_journey.sql and shared/schema.ts. P1 provides UUID connections, UUID conversation IDs, the composite unique (connection_id,id) and version starting at 1. P2 adds the cart revision, sealed session, deadlines, quote and configuration. Existing users, orders and checkout_quotes have varchar keys. No additional order, gateway, wallet or delivery table is introduced.

### Manual pgAdmin steps

1. Leave Direct disabled and P3 workers stopped. Back up the authorized local database. Use pgAdmin Query Tool on **127.0.0.1 port 5432 database rotihai**. Do not select a hosted connection. Use separate editor executions without an outer transaction.
2. In [06_verify_checkout.sql](../../migrations/rotihai-direct/06_verify_checkout.sql) select **section A only**, through its first ROLLBACK. Expect one local disabled row, the correct server address, database and port, all ten prerequisite relations, the listed twenty columns and the unique composite conversation key plus both billing unique indexes. For a new install checkout_table must be null. If anything differs, stop. If already installed, do not run 05. Use 06 to inspect the actual definitions and request a reviewed delta for any drift.
3. After installation approval run the entire [05_checkout.sql](../../migrations/rotihai-direct/05_checkout.sql) once as the authorized local schema owner. All DDL is in one transaction. Expect COMMIT. If it fails issue ROLLBACK if needed and inspect the first error. A rerun intentionally fails on the existing table before any persistent change. IF NOT EXISTS could silently accept an incompatible definition. No session variables or target-confirmation block are required.
4. Reopen the same local target using the application role and run **all of 06**. It is read-only and repeatable. Require RLS enabled, no effective RLS filter for the authorized backend owner under the P1 policy pattern, all four DML privileges true, zero client grants and policies, five validated FKs, four unique constraints plus PK, six explicit checks and eight valid ready indexes. Expect zero initial, expired and invalid rows on fresh installation. A filtered role returning zero rows is not evidence of an empty table. Stop on privilege problems. Do not grant bypass rights or disable RLS.
5. Confirm both outcomes and any discrepancies using only redacted results. No activation until the profile is approved, implemented and tested.

### Transaction and recovery review

An offer uses an HMAC lookup unique across rows. Reissue rotates the capability only on an unsubmitted cart. One conversation and cart revision share one row. The transaction locks checkout and session, checks environment, version, owner, live menu, time, quote and amount, then inserts through the billing service and writes the mapping in the same transaction. A new review quote can persist separately and expire after rollback. The DB enforces claim pairing, consent before expiry, finite deadlines, positive session version and nonnegative cart revision. The application still must recheck the real clock because PostgreSQL now() is transaction start. Ownership and matching chef across other tables require server joins. Unique review, order, billing quote and billing request keys are complementary. Exercise actual deadlock, conflict and restart recovery before sign-off.

Owner, partial expiry and ordered polling indexes support known queries. UUID and unique constraints also build indexes. Plans and lock waits remain unmeasured. Polling already restricts recent consenting rows but long-term history could require a different scan strategy. Review EXPLAIN on representative synthetic data after approval.

On failure before commit roll back. After commit disable the feature, retain the table and stop old workers before reverting binaries. Restrictive FKs can prevent deletion of referenced quotes, orders, users or conversations. Do not cascade or drop evidence. An older P2 sweeper cannot see retained P3 references. Rehearse an owner-reviewed recovery or backup restore before removing schema.

## Verified local state

The existing 05 plus earlier additive 05a schema passed [read-only 06 inspection](P3_RUNTIME_TEST_EVIDENCE.md). No new migration is needed for the A/B filters, Admin release guards or refund webhook. Do not replay installation scripts. Existing canonical gateway and receipt tables remain authoritative.

## P4 local evidence

Existing hybrid-delivery 09 script was authorized and applied only to local rotihai. It extends agreement versions, adds hybrid_delivery_partner_events and protects append-only events. No new ordering, delivery or finance tables were introduced. Support activity uses wa_audit.before_state for the conversation UUID and the existing action and after_state fields. Notification preferences store the sender digest in request_hash. Latest question read state stays in the encrypted session. Locale is included in the saved order snapshot. Review indexes and data retention before scale.

## Partner device alarm preference

07_partner_alarm.sql adds chef_push_devices.alarm_channel_version with default 1. 08_verify_partner_alarm.sql verifies type, default, constraint and aggregate counts. Both were approved and executed on disposable and local instances only. Rollback uses the previous application and leaves the additive column unused. See [verification](P4_ANDROID_FOLLOWUP.md).

## P5 · Meta QA adapter

Manual 09_meta_qa.sql permits QA synthetic Meta bindings and preserves mock uniqueness. Multiple phone IDs may share one WABA. 10_verify_meta_qa.sql inspects constraints and counts. No new recipient table. Resolve a connection-scoped sender HMAC against the protected test allowlist after restart. No new plaintext recipient or token columns.

[Verification and open gates](P5_VERIFICATION.md)

## P6 local integration

11_commerce.sql adds wa_commerce_profiles, wa_plan_versions, wa_usage and wa_preview_entries. Usage is unique on connection, event kind and source. Only identifiers, event categories and amounts are metered. No message text or customer phone is copied. Verified hotel number supports approved click-to-chat. No historical backfill. Read-only 12 verifies structure. Rollback stops triggers and leaves historical tables intact. Manual review and approval required.

[Evidence and remaining gates](P6_READINESS.md)

11 now includes wa_invoice_previews alongside four other RLS tables. Verify all five and five triggers with 12. Profile dispatch_after and recipient_slots coordinate the pilot workers with a 250 ms connection interval and six seconds per recipient. Verify the revised schema before restart.

## P6 follow-up

No additional SQL is needed for the fallback setting. qa_business.switches stores customerSms with enabled=false and revision zero on first edit inside the existing authorized transaction. qa_business.history remains append-only. Missing row reads as disabled. No missing original switch is tolerated. No phone or code is stored here. The queue and review summaries read existing Direct tables. The manual 11/12 gate still applies to the commerce module.
