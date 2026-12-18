# P3 verification • 18 December 2026

## Current result after the authorized sound change

|Executed case group|Pass|Fail|Skip|
|---|---:|---:|---:|
|Consolidated P3 regression including Admin and checkout recovery|368|0|1|
|Siblings resolved from the main backend directory, P3 order-alarm.test.cjs|6|0|0|
|P3 total|374|0|1|
|Partner npm test in RotiHaiMobileApp|48|0|0|
|Partner delivery-partner, order-instructions and order-milestones additional files|19|0|0|

Partner and backend TypeScript checks passed. The server and client builds passed. The one opt-in Web/Mobile gateway test still needs its dedicated seeded DB. pg_isready reported no response from loopback 55497. Keep the application DB at 5432 separate. The supplemental rollback script is reported outside the suite counts. No ADB device appeared.

## Historical reconciliation before the alarm correction

|Comparable set|Pass|Fail|Skip|
|---|---:|---:|---:|
|Historical regression|311|1|1|
|First closure rerun with local profile suite|329|1|1|
|Same run list with three new isolation tests|332|1|1|
|Additional distinct Direct Admin guard file|10|0|0|
|Admin security, RBAC, password and checkout recovery|31|0|0|
|Combined distinct cases|373|1|1|

The 92-case subset comprised foundation, journey, checkout and 18 local profile checks. Its first three files already belonged to the earlier regression. Only the 18 new profile cases explain the first delta. The three additions assert worker subject scope, production and hosted denial, and cross-run rejection. Repeated executions and P2's 180-case subset add no counts. These totals describe the listed suites, not every test in every repository.

## Failures and execution boundaries

* Resolved baseline failure → tests/order-alarm.test.cjs:70. Five of six alarm cases pass. Partner PCM duration 0.82 s fails the existing 1 ≤ seconds < 2 assertion. The untracked native blob hash is unchanged. See [investigation](P3_RUNTIME_TEST_EVIDENCE.md). No threshold changes or native edits.
* Environment dependency → tests/order-gateway.test.ts includes one opt-in guest/verified mobile DB case requiring its own seeded fixture at loopback 55497. pg_isready returned no response. The shared rotihai DB cannot substitute. No migration or test flag override.
* The opt-in tests/direct-postgres.test.ts needs workers stopped and empty queues on its own approved mapping. Its earlier P2 evidence is separate. Current PostgreSQL tests used signed HTTP and authenticated sessions on the real local application, documented in [runtime evidence](P3_RUNTIME_TEST_EVIDENCE.md).
* No failing new offline P3 test. A real unpaid-order status mismatch exposed an Admin lifecycle gap. Added guards and verified rejection. Preserve the exception and distinguish a kitchen hold from a confirmed payment.

## Reproduction

Run node --import tsx --test with files under tests. Use hosted-qa-policy, direct-foundation, direct-journey, order-gateway and direct-local-profile with .test.ts suffix. Use direct-checkout, billing-sync, hybrid-delivery-engine, billing-payment, billing-wallet, billing-web, phase3-pricing-compatibility, address-location, hybrid-delivery-policy-resolver, hotel-menu-pricing, phase7-settlement, order-lifecycle-contract, order-milestones and order-presentation with .test.cjs suffix. Point ROTIHAI_TEST_MOBILE_ROOT and ROTIHAI_TEST_CHEF_ROOT to the Customer and Partner sources. Run the P3 order-alarm file from the backend directory adjacent to the native repositories. Run node --test tests/direct-admin-release.test.cjs separately. Additional passing suites are admin-security, admin-rbac, admin-password-recovery and checkout-recovery with .test.cjs suffix using node --import tsx --test.

The closure run passed TypeScript noEmit with incremental disabled, server esbuild and client Vite builds in isolated output directories. Vite bundle size, browsers data and PostCSS warnings remain. The tests are supplementary to the application evidence. No deployment or native UI sign-off.
