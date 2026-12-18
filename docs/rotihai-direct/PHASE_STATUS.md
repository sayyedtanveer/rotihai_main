# Direct phase status

|Phase|Current checkpoint|
|---|---|
|P0|Delivered on QA at 346d828.|
|P1|Local mock runtime verified on isolated codex/rotihai-direct-p1. 58 tests passed across two runs. Both builds and TypeScript passed. Owner accepted the mock foundation and authorized a P1 checkpoint push.|
|P2|Authorized on a separate branch after remote P1 checkpoint verification.|
|P3–P7|Not started.|

See [acceptance](P1_ACCEPTANCE_REPORT.md) and [evidence](P1_RUNTIME_TEST_EVIDENCE.md) for exact limits. Direct is off locally. No QA merge, deployment, P2 migration execution or P3 authorized.

## P2 development checkpoint

P1 approved and published at 3d6c71b39b21a19755d62be32fe10b17204d790b. Local codex/rotihai-direct-p2 starts there. [P2 implementation](P2_IMPLEMENTATION_REPORT.md) is under verification. Manual local 03 and 04 confirmation, real two-hotel tests, browser regression and owner acceptance remain open. No P2 publication or QA merge. P3 blocked.

## P2 local acceptance result

[Acceptance](P2_ACCEPTANCE_REPORT.md) and [runtime evidence](P2_RUNTIME_TEST_EVIDENCE.md) supersede installation and runtime items above for P2 sections 4–19. Guest preview passed for both hotels, 180 offline and one PostgreSQL regression passed. Account address book and history remain deferred.

## Current gate · P3

P2 formally approved and published at 3c559f7ddee85dda2e8c6b5fb50af29479b2be71. Local codex/rotihai-direct-p3 is based on that verified SHA. [P3 changes](P3_IMPLEMENTATION_REPORT.md) remain uncommitted. [Verification](P3_VERIFICATION_REPORT.md) records mock evidence only. Owner directed COD blocked. Pending manual schema approval, compatible mock payment profile, existing alarm regression, native UI and actual end-to-end acceptance. No P4, deployment or QA merge.

## P3 remediation · approval required

P3 remains unaccepted. Profile is a proposal only. Reviewed SQL has not been executed. Rerun 311 passed, one existing Partner alarm failure and one isolated gateway integration skipped. No P3 runtime acceptance. [Decision and blockers](P3_ACCEPTANCE_REPORT.md). COD deferred, P4 NO-GO.

## Current P3 closure • supersedes earlier approval requests

The local schema upgrade and synthetic payment profile are approved and verified in the local run. Read [acceptance](P3_ACCEPTANCE_REPORT.md), [runtime](P3_RUNTIME_TEST_EVIDENCE.md) and [the remaining plan](MASTER_REMAINING_IMPLEMENTATION_PLAN.md). No automatic Git or phase promotion. P4 blocked until P3 acceptance and authorization. P5 awaits P4, P6 awaits P5. After P6 assess non-AI readiness and stop. P7 remains deferred.

## End of closure run

Local app and synthetic test runner stopped. Direct switch OFF. Verified release to A only, successful B refund, cancellation, expired checkout, payment timeout and late payment hold. Read [P3 acceptance](P3_ACCEPTANCE_REPORT.md) before further work. Gate pending, no P3 publication and no P4 branch.

## Partner sound follow-up

The approved 1.20 s notification asset passes the unchanged contract. P3 rerun 374 pass, zero failure, one unavailable gateway fixture. Partner suites 67 pass. Supplementary temporary-table rollback and replay passed. No attached Android device. See [final acceptance](P3_ACCEPTANCE_REPORT.md) for remaining limitations. Owner acceptance pending. P4 remains blocked.

## P3 owner decision

Owner accepted P3 with the recorded verification limitations and authorized checkpoint publication followed by P4 on a separate branch after remote SHA verification. This supersedes prior pending gate decisions. Outstanding device and provider checks remain open. COD stays blocked. P7 remains on hold.
