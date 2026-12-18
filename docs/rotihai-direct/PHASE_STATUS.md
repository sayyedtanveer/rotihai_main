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
