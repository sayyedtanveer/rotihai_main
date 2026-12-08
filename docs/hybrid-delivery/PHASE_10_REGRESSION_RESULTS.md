# Phase 10 executed regression

Current Windows verification used local synthetic HTTP, intercepted Chromium, Expo offline export and temporary builds.

| Check | Passed | Failed | Evidence |
| --- | ---: | ---: | --- |
| Backend CJS discovery, including billing, payout, subscription, routes and notification contracts | 368 | 0 | Command below. PostgreSQL cases were excluded before execution. |
| Cashfree provider/signature unit tests | 4 | 0 | `tsx --test --test-skip-pattern 'Web guest and verified Mobile share order, receipt and refund gates' tests/order-gateway.test.ts` |
| Customer Mobile | 2,053 | 0 | `npm run typecheck` and `npm test` |
| Partner Mobile | 66 | 0 | `npm run typecheck` and `node --test tests/*.test.cjs tests/reassignment-proposal.cjs` |
| Rider Expo | 27 | 0 | `npm run typecheck`, `npm test`, and offline `npm run export -- --output-dir <temp>` for Android and iOS |
| Customer Chromium | 3 paths | 0 on rerun | `node tests/customer-otp-browser.cjs <temporary same-origin build>`. Initial run timed out on a legacy inline guest checkout OTP selector. Test fixture correction restored coverage of the actual guest checkout and preserved invalid/valid OTP checks on sign-in. |
| Partner and Admin Chromium | 2 | 0 | `PHASE5_PARTNER_WEB_BUILD=<temp>` and `node --test tests/phase5-partner-web-browser.cjs` |
| Rider Chromium | 1 | 0 | `node tests/hybrid-rider-browser.cjs <temporary-build>` |
| Primary TypeScript and build | PASS | — | `tsc --noEmit`, temporary Vite production bundles and existing esbuild server entry |
| Real PostgreSQL, checkout persisted integration, payment sandbox, device push and production canary | BLOCKED | — | No approved shared environment or provider target |

The general backend run selected top-level CJS test files and `tests/mobile/push.test.cjs`. `--test-skip-pattern 'persisted delivery lifecycle across concurrent role connections and cold reads'` was placed before file paths. The PostgreSQL test binary environment path was set to a nonexistent temporary directory for defense in depth. See [database protocol](PHASE_8_POSTGRES_CONCURRENCY_REPORT.md) for targets deliberately excluded.

Managed foreground notification presentation and cumulative refund fixtures passed. The native export covers JavaScript compilation and assets. It does not establish release installability. Existing nonblocking Vite chunk-size warnings occurred.

Customer browser requests were intercepted on its temporary loopback origin. Other browser config used intercepted synthetic origins `https://partner-phase5.test` and `https://rider-fixture.test` per respective harness. See [Phase 6 browser reproduction](PHASE_6_PARTNER_RIDER_E2E_RESULTS.md). No real claim, refund, bank transfer, provider notification, deployment, or database mutation was performed.
