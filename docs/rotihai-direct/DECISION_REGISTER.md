# Decision register

## Local runtime result • supersedes earlier preflight status

Owner confirmed local installation and authorized local runtime evidence under the P1 request. User performed existing Super Admin login. Synthetic hotel mappings were used under the local fixture convention only. Formal P1 approval, code publication and QA schema reconciliation remain separate decisions. See [runtime evidence](P1_RUNTIME_TEST_EVIDENCE.md) and [acceptance](P1_ACCEPTANCE_REPORT.md).

All proposals below await recorded approval unless marked directed. Capture decision, approver, date, scope and evidence here before changing status.

|ID and gate|Owner|Decision and recommended default|
|---|---|---|
|D01 P0|Product and engineering|Backend main is production and excluded. QA integration directed. The clean sync completed at 305c160. Owner directed P0 documentation to QA only. BRD acceptance and P1 scope still require approval.|
|D02 P1|Platform|Approve official adapter with mock only initially, PostgreSQL leases and transactional outbox, environment boundaries and kill switch.|
|D03 P1|Hotel and operations|Nominate one consenting Kurla West hotel, test identities, accountable staff and incident owner. Confirm readiness and explicit disconnect support.|
|D04 P1–2|Security and privacy|Approve isolated sender, optional verified linking, staff membership model, access audit, encryption, retention periods, export/deletion and legal holds.|
|D05 P2|Operations|Choose languages, hours, capacity, cart expiry, human response target and escalation. Default explicit resume. Keep canonical delivery thresholds and exclusions.|
|D06 P3|Finance and owner|Decide merchant of record, payee, settlement responsibility, COD eligibility, gateway link route, late funds, refunds, chargebacks and maker/checker approvals.|
|D07 Before charging|Commercial and finance|Free pilot is a proposal. Compare INR 5/completed order with INR 999/month only after defining allowance, overage, refund credits, taxes and cycle. Neither price is approved.|
|D08 Before live|Legal and finance|Review agreements, food-business compliance, Indian privacy, GST, e-commerce operator obligations, invoice issuer and evidence requirements. No rate presumed.|
|D09 P5|Platform and hotel|Choose direct provider versus authorized intermediary, account migration/coexistence, templates, recipient lists, limits and token rotation.|
|D10 P5|Operations and owner|Approve load targets, retention, RPO/RTO, monitoring, backup drill, signed UAT, pilot scope and separate production release authority.|
|D11 P6–7|Owner|Review pilot economics and retention before expansion. Separately approve automation, AI and voice data processing.|

## Instruction conflicts and interpretation

The original local AGENTS pricing and Cashfree rules are retained in QA along with deployment instructions. The addendum requires no production connection. The request describes explicit authorization as necessary. Keep the stricter prohibition in this scope and require a separate owner resolution before any exception. Legacy QA switches and Evolution configuration do not authorize Direct sending. The addendum's start-at-P0 and stop rules apply until a recorded phase approval.

The owner separately authorized the initial backend sync and the P0 documentation push to QA. Keep backend-modernization separate for DDD and SOLID work. The general promotion workflow in the deployment guide does not authorize merging future architecture changes into QA or starting P1. QA tracks Render and a push can trigger builds. Never transfer dirty history blindly. Native main permission is limited to the three nonlive app repositories when a change is actually requested. Rider currently uses dev. Preserve local testing constraints, including explicit database authorization. If guidance conflicts, stop the affected action and report it.

## Owner direction and unresolved choices • P1

The attached P1 request approved a QA-based isolated implementation including mock conversation, welcome and Super Admin controls. It supersedes the previous instruction to wait before P1 only. D01 foundation branch resolved at 346d828. D02 implemented with mock-only composition, isolated injected Meta adapter and PostgreSQL transaction/lease design. No Embedded Signup. D03 uses synthetic verified chefs only. D04 uses per-connection pseudonymous subjects, no raw chat storage and temporary synthetic retention described in DATABASE_DESIGN. No approval inferred for real staff identities, consent, provider activation, final retention, account linking or live onboarding. D05–11 remain outstanding. Database execution, commit, merge, push, deployment and P2 require separate explicit decisions.

## Acceptance preparation • migration review

Owner approved local runtime testing after local migration confirmation. Only the previous Supabase QA installation was confirmed. No hosted access, automatic migration or P2 authorization.

## Owner acceptance after runtime verification

P1 mock foundation accepted with documented limits. Owner authorized its Git checkpoint and separate P2 work after push verification. No QA merge or production activity. Remaining BRD requirements stay open.

## P2 decisions pending acceptance

Use a scoped synthetic guest until verified account linking exists. Defer saved account addresses, repeat orders and customer benefits. Require a shared location and explicit review instead of guessing coordinates. Use one encrypted cart per live conversation because the browser cart cannot carry durable server authority. Confirm ten-line cap, idle timeout, support text retention, key rotation and eligibility for scheduled menus before broader use. Keep live transport disabled.

## P3 decisions

* Owner explicitly directed COD blocked pending policy during P3. Do not offer it until hotel/customer eligibility, amount caps, collection, release, cancellation and settlement are approved.
* D06 and D07 remain open for merchant of record, payee, settlement, commission, technology fee, gateway fees, GST classification, refund liability, late funds and delivery payout. No live functionality is authorized.
* Current local profile and gateway test database requirements conflict. Preserve both protections and require approval of a compatible test profile before actual online acceptance. No credential or hosted environment changes.
* P2 native Customer App UI remains pending despite successful pricing contract verification. Account saved addresses and repeat orders remain deferred. The P3 checkout claim conveys no persistent identity linking.

## P3 remediation gate

Owner reconfirmed COD deferred. No policy, limit or receivable introduced. Pending decisions are approval to implement the proposed same-DB synthetic-only profile with sender/account binding, owner migration confirmation and a separate Partner sound decision. No fallback instance, audio change or policy relaxation approved.

## Scope amendment

The owner approved a local-only synthetic payment profile and authorized the earlier local 05a/06 checks. The current decision defers WA-25 and every P7 deliverable. No AI acceptance or availability dependency applies to P6 launch assessment. COD, saved addresses and repeat orders remain separately blocked.

## Local isolation and operator decision

Owner approved leaving an additional local mapping untouched while exercising only A/B. Selection uses connection and run-specific sender before claiming queue work. The owner authorized a temporary test Super Admin, but the existing singleton trigger rejected creation. A narrower temporary Manager performed permitted release checks through normal login, then was disabled. Only the existing Super Admin initiated the synthetic refund. No database protection was removed.

## P3 owner decision

Owner accepted P3 with the recorded verification limitations and authorized checkpoint publication followed by P4 on a separate branch after remote SHA verification. This supersedes prior pending gate decisions. Outstanding device and provider checks remain open. COD stays blocked. P7 remains on hold.

## P4 local scope

Owner approved local native changes, device verification, synthetic A/B workflows and specifically hybrid consent migration 09 on local rotihai. No P4 publication, hosted migration or P5. Tracking references expire after 24 hours from order consent as a conservative implementation choice. Support history is metadata-only pending a decision on retention of conversation content.

## 18 December 2026 · P4 scope confirmation

The owner chose to retain only the latest support question and event metadata. Full message history is out of scope. The owner allowed controlled notification testing on the USB-connected synthetic Partner device only. This does not authorize production dispatch or real customer messaging.

## P6 local integration

Owner requested real onboarding UX with dummy authorization until Meta is ready. Embedded Signup is the implementation path. Only pre-authorized assets qualify for hosted verification. Local price examples are non-posting simulations. Real commercial rates, finance and tax treatment require approval. Owner requested local PostgreSQL testing. Schema changes were rehearsed in a rolled-back transaction only.

[Evidence and remaining gates](P6_READINESS.md)

P6 uses a non-posting finance preview pending approved commercial and GST terms. QA mock credentials authorize route registration only. Activation across hotels is a separate operational decision.

## P6 follow-up · 19 December 2026

The owner selected WhatsApp first for the Customer App and a future SMS option controlled by Admin. SMS fallback starts off. Existing unversioned sign-in contracts remain supported. The approved branch publication is separate from QA promotion. Meta approval, a physical handset sign-in, D06–D10 and commercial enforcement are still outstanding. P7 remains on hold and is excluded from release readiness.
