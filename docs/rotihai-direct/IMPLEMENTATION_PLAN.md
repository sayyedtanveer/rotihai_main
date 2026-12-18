# Delivery plan

Proposed sequence from BRD §15. Each row ends in an owner decision. A pass does not start the next phase automatically.

|Phase|Scope and dependency|Exit evidence|
|---|---|---|
|P0|Repository audit, BRD, rules, decisions, traceability and design|Owner accepts baseline, exceptions, open decisions and next scope.|
|P1|After approval, mock adapter, raw webhook, tenant mapping, locks, inbox/outbox, default-off controls and audit. Review SQL 01–05.|T01–03, T12, T15 plus lease restart and disabled transport proof.|
|P2|After P1, deterministic session, catalog, identity, address, cart, quote, handoff and consent. Review 06–07.|T04–06, T11, T18 and quote parity with canonical checkout.|
|P3|After P2 and finance sandbox decisions, shared order command, COD, hosted sandbox, reconciliation, refund and attribution. Complete 07–08.|T02, T07–09, T16 with ledger and race evidence.|
|P4|After P3, partner web and native queue, scoped inbox, rider parity, admin controls, audit and lifecycle messages.|T10–14, T17 plus role and legacy-client regression.|
|P5|Approved local app journeys, then isolated hosted QA, provider approvals, load, recovery, pilot UAT and cost baseline.|All T01–18, nonfunctional gates, hotel consent, legal, finance, security and release sign-off. Separate live decision.|
|P6|After pilot review, controlled expansion toward five hotels, Embedded Signup, eligible coexistence, Flows, usage billing and analytics. Review 09.|L22–24 and cross-hotel load, rotation and invoice replay.|
|P7|Optional multilingual candidate extraction, voice transcription and consent-based retention after deterministic stability.|L25, privacy review, ambiguity and adversarial tests. No autonomous money actions.|

At every gate list requirement IDs, changed files, tests actually run and baseline differences, isolation checks, reviewed ordered SQL with rollback or explicit none, manual work, residual risks and GO/NO-GO. Update status and traceability then stop. The BRD's 4–7 engineering weeks is an unvalidated planning range. Account review, data reconciliation and team availability can change it.

## Active sequence

Follow [the remaining plan](MASTER_REMAINING_IMPLEMENTATION_PLAN.md) from P3 closure through P6 and then stop after the non-AI assessment. Each phase requires its verified predecessor, acceptance and separate Git approval.
