# P6 verification · 19 December 2026

Counts below overlap. The run used local application code, synthetic identities and simulated external providers.

|Check|Evidence|
|---|---|
|Customer App|Baseline 201 passed. Final 205 passed. TypeScript passed before and after. Offline Android Expo export produced a Hermes bundle. No EAS or OTA submission.|
|Customer OTP|Baseline 22 and final 23 Jest tests passed across customerOtp, customerOtpRoutes and whatsappOtp. HTTP coverage includes disabled fallback, stale snapshot, wrong phone, cooldown, rejected ticket, one-use replacement and failed delivery. A separate local contract run invoked the actual mobile request helpers against Express with simulated storage and providers.|
|Backend|TypeScript no-emit, Vite client and esbuild server passed. Existing large-bundle warning remains. Direct baseline 125 passed and one opt-in test skipped. Expanded Direct, policy, finance, settlement, gateway, hybrid delivery and Rider authorization group passed 220 with two opt-in skips.|
|Additional checks|Three bundled QA startup tests passed in isolation, two business switch tests passed including disposable PostgreSQL audit and conflict checks, six cross-app alarm checks passed.|
|Payment supplement|The skipped gateway case was exercised separately using the disposable fixture in P4_PAYMENT_VERIFICATION. All six passed, including Chrome refresh, signed mock settlement and verified Mobile API. The persistent P1 write fixture remains skipped because it requires enabling the shared environment. The rollback harness exercises deduplication separately.|
|Browser and device|Isolated Chrome render of actual Admin components at 390px and 1280px used fixture responses. SMS cancel, enable, disable, queue status, preview controls and horizontal bounds passed. This is separate from authenticated hosted Super Admin acceptance. ADB reported zero connected devices. Physical Android sign-in and three-app release UAT remain open.|

## Regression diagnostics

The initial Jest path pattern accidentally matched the worktree name and selected unrelated suites. Four required an unconfigured database URL, one uses an obsolete pickup method signature and one is a Node suite without Jest tests. Scoped OTP tests use explicit paths. No environment secrets were loaded to satisfy unrelated suites. The baseline does not establish repository-wide green status.

The first bundled QA attempt raced the build. After building first, three test processes retained background timers. Isolating these with the Node test runner's exit option passed. Applying that option across every suite caused a Windows libuv shutdown assertion after P5 assertions completed. Core tests were rerun without the option. The alarm tests resolve sibling repositories from the working directory and passed from the repository root. A combined OTP test reached the existing per-IP maximum. Independent time windows fixed test setup without changing the limiter.

See [database evidence](P6_RUNTIME_TEST_EVIDENCE.md) and [remaining gates](P6_ACCEPTANCE_REPORT.md).

## UI and version compatibility

A supplementary local run rendered the actual Customer App navigator, phone and OTP screens using React Native Web in Chrome against the Express routes. The UI used simulated storage, delivery-area state, customer lookup, Graph and SMS. At 360px the user could enter an incorrect WhatsApp code, retry and reach authenticated home. At 390px SMS stayed hidden during the cooldown, became available after a simulated 61 seconds and reached authenticated home with a replacement challenge. An older 13-row Admin response kept all previous controls visible with the additional fallback unavailable. These checks supplement the app export and API suites. They do not establish physical handset or real message delivery.

The eight environment-report assertions passed with the correct Node runner. Two deterministic payout tests passed on an isolated database. The three older payout and receipt HTTP suites have a separate setup issue. Their fixture inserts a Super Admin directly and current RBAC requires verified bootstrap. The original setup was refused on fresh disposable PostgreSQL databases. No trigger or account restriction was removed. See the runtime report for the independently verified payout path.

Additional diagnostic runs on disposable 127.0.0.1:55491 clusters used the repository's operator provisioning procedure with a synthetic test reference and a temporary adapter selecting that one provisioned account. Both payout suites passed (30 and 1). The old receipt fixture also omitted the required order ID. Supplying a synthetic UUID in a temporary copy made its single receipt case pass. Application code, existing tests and assertions were left unchanged. These are supplemental results with adapted fixture setup, not passes of the unchanged legacy fixtures.
