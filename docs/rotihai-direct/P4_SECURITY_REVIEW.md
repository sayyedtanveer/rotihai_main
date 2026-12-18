# P4 initial security review

The optional order lookup runs for Partner requests when checkout schema is installed. The existing environment, active hotel, partner membership and local fixture restrictions remain. Connection, conversation, hotel, customer, WhatsApp billing source and confirmed payment must match. Highest matching cart revision wins. Only the order ID is added.

Search excludes question text. Query errors hide cached sessions. No new permissions or message dispatch. Verify cross-hotel denial, session expiry, account switching, revoked assignment and refund behavior at runtime before acceptance.

## Handoff update

Local verification scopes Partner reads and mutations to the matching Partner, hotel and connection tuple. Read requires the assigned owner, current version, open messaging window and active handover. It uses the existing transactional audit. Confirm the same controls under real authenticated SQL transactions before acceptance.

## Gate review

* The order list checks the existing Super Admin guard and returns a narrow projection. Filtering and counts cover only the latest 500. The Partner endpoint uses server membership, active hotel and connection checks. Latest order reference requires matching conversation, user, kitchen, WhatsApp source and confirmed payment.
* Support actions use a locked row, current version, owner, enabled configuration, no pending send and an open window. Only the owning agent receives the current question. Activity history exposes timestamps, status and action metadata. No permanent transcript was added.
* STOP expires the current conversation. START allows new inbound events. Preference lookup uses a keyed sender digest scoped to the connection. Dispatch checks session policy. Already transmitted or in-flight provider calls cannot be recalled. No external template or provider approval is implied.
* The 24-hour tracking reference requires the verified owner. Outbox projection polls snapshots, so fast intermediate transitions can coalesce. There is no new ETA. A notification failure cannot roll back payment.
* COD, saved addresses, Repeat Last Order and live fiscal decisions stay blocked. Never publish environment files, raw tokens or unreviewed test artifacts. Physical app proof, the complete single-order chain and live delivery assurance remain open.

## 18 December · WA-12, WA-13, WA-15 and WA-16

[Android and settlement evidence](P4_ANDROID_FOLLOWUP.md) supersedes the earlier device and migration status. Customer reached native ₹91 review and removed the test item. Owner confirmed the custom Partner alarm on a synthetic v2 background push. The isolated device and server tests remain separate. Partner npm test passed 49/49, chef push messages 6/6 and cross-app alarm checks 6/6. Both typechecks passed. Hybrid reconciliation and rollback passed. Approved SQL 07 and 08 completed locally only, after disposable validation. The owner selected latest support question and event metadata only. No full transcript. Outstanding checks include one linked Direct journey through settlement, integrated native registration and paid-order foreground handling, cross-device resolution and customer cancellation. P4 is open and remains uncommitted. P5 NO-GO.

## P4 final local result · 18 December 2026

[Final acceptance report and evidence](P4_ACCEPTANCE_REPORT.md) supersedes prior linked-flow gaps. WA-09 and WA-11–15 passed the local checkout, payment retry, release, Rider, notice and tracking path. WA-20 reached mock paid reconciliation and invoice on the same order. Rejected, cancelled and missing-cost cases generated no hotel payout. Direct reporting now requires confirmed delivery and payment. Partner foreground resolution passed on one phone with an independent API session. Full three-app UI verification remains separate. WA-16 and WA-19 retain latest question and event metadata only. COD blocked. Owner acceptance pending. P5 NO-GO.
