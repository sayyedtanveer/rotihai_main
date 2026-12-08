# Phase 8 real Rider push closure

**PASS for the authorized Android development build and USB fixture on 4 December 2026.** Six synthetic managed offers each received an Expo ticket and a delayed receipt with status `ok`. Android posted the notifications on the Samsung SM-A276B. The test covered foreground, background, screen off, keyguard showing, process termination and native FCM token rotation. The Rider signed out and the backend removed its only registration.

## What blocked the previous test

The previous run proved permission and local WebSocket delivery. Its Android permission-test mode deliberately skipped Expo token generation and backend registration. It also lacked an authorized provider-enabled backend and synthetic target. The missing receipt worker meant that an immediate Expo ticket could not establish downstream provider acceptance. [Previous Phase 8 report](PHASE_8_PUSH_E2E_REPORT.md)

This run established a separate failure in the first local harness. The real auth middleware returned `503` because the harness did not resolve its dynamically imported profile store. With the isolated profile store wired into that import, the same synthetic JWT reached the real registration handler and an empty registration probe returned `400 Invalid Delivery device`. The signed-in Samsung then registered a genuine Expo token. No production auth changes were required.

The Android diagnostic also identified a Rider defect. Expo's native token getter emits a token callback, and the callback had been invoking the getter again. This repeatedly attempted registration while the backend returned `503`. Rider now passes the native token to the Expo exchange and skips callbacks carrying the same native token. The app also lets Android select the default channel sound. The literal `default` had been interpreted as a custom sound filename by the installed notifications library. [Rider hook](../../../rotihai-delivery/src/claimPush.ts)

## Configuration and environment

| Check | Evidence | Status |
| --- | --- | --- |
| Expo and Firebase | Read-only EAS lookup confirmed `@rotihai-users-team/rotihai-delivery` and project ID `319d96c2-6698-4ecb-93e5-08e3a52ece8d`. EAS Android metadata confirmed the existing FCM V1 association for `com.rotihai.delivery` in `rotihai-6b639`. The local `google-services.json` had exactly one matching Android client. | PASS |
| Native build and profiles | Samsung SM-A276B ran the installed debug build `1.0.0` (code `1`) with `POST_NOTIFICATIONS` granted and the `delivery-claims` channel present. The existing config adds the Expo Notifications plugin. EAS development uses an internal dev client, preview is internal and production uses remote versioning. Metro loaded the fixed app into the same APK. | PASS for tested debug build |
| Expo authentication | The local EAS CLI initially rejected the TLS chain. Its read-only metadata lookups succeeded with Node's Windows system CA support and TLS verification enabled. The synthetic sends and receipt lookups succeeded without a separate Expo push access token in the fixture environment. | PASS for the tested configuration |
| Test identity and backend | The Rider signed in as synthetic `rider-a`. The genuine Expo registration endpoint bound one device to that active rider and the configured project. Expo token fingerprint `50a5c1110436`. The backend used `adb reverse` for `127.0.0.1:5128`, a fresh loopback PostgreSQL cluster and database `rider_push_fixture`. The fixture ignores the repository connection string. | PASS |
| Production origin and APNs | The app still gates Rider sign-in to the existing development fixture origin. No Rider production API session, release build or iOS APNs path was exercised. | BLOCKED for those environments |

[Rider app config](../../../rotihai-delivery/app.config.js) · [EAS profiles](../../../rotihai-delivery/eas.json) · [Origin guard](../../../rotihai-delivery/src/api.ts) · [Isolated fixture](../../tests/mobile/rider-real-push-fixture.cjs)

## Provider and handset evidence

All times are IST on 4 December 2026. The device and ticket values below are truncated SHA-256 fingerprints. The fixture advanced its next poll time for evidence collection and used Expo's genuine `getReceipts` response every time. The server's normal first poll is after 15 minutes.

| Scenario | Approximate send time | Ticket fingerprint | Delayed receipt and handset evidence |
| --- | --- | --- | --- |
| Foreground | 01:17:47 | `870697d6615b` | OK. Rider was the resumed activity. Android showed `New delivery available` on `delivery-claims` and the authenticated Claim request saw one live offer. |
| Background | 01:19:05 | `afb816619039` | OK. The Samsung launcher was resumed and the notification was visible in the shade. The tap was issued, but UI Automator could not settle for a live-order screenshot. The separate expired tap verified navigation and refresh. |
| Screen off | 01:20:20 | `4b4493ab5ec0` | OK. Android was dozing with screen off before send and had a Rider notification record afterward. |
| Keyguard | 01:21:30 | `5c70af5e64ac` | OK. The keyguard was showing and the screen was off both before send and after a distinct Rider FCM post. Android reported `deviceLocked=0`, so this verifies delivery behind the handset's keyguard and leaves credential-secured lock behavior unverified. |
| Terminated process | 01:22:25 | `b3f0f4c78329` | OK. The Rider process was absent and Android still reported `stopped=false` before send. A new Rider FCM record appeared while the launcher remained foregrounded. |
| Native FCM token rotated | 01:24:09 | `d8ed051d6aaa` | OK. The native Firebase token changed on-device. Expo kept the same installation token fingerprint and the handset received a new foreground alert through it. |

**Duplicate and expiry.** A replay of the first live offer made zero additional Expo requests. Tapping the real alert after expiry opened the existing Claim screen and showed `No orders to claim right now.` The fixture only publishes synthetic offer state and never claims work. The production managed claim, competing rider, stale revision and eligibility rules are covered by backend and Rider regressions. This physical run used managed platform offers. Legacy Home Chef targeting is covered by the separate PostgreSQL regression.

**Sign-out.** Normal sign-out returned the Samsung to `Delivery partner sign-in`. The disposable database showed zero registrations, and the fixture refused a subsequent synthetic send before making a provider request.

## Code and migration

- [Rider sender and receipt worker](../../server/deliveryClaimPush.ts) stores a receipt row per project, offer and device hash. Legacy and managed sends share the existing Expo transport. Workers only poll due tickets, take SQL leases and stop after eight attempts. They persist a safe status or error code. `DeviceNotRegistered` removes the matching current registration atomically with the receipt decision. Completed entries are eligible for deletion after one day. Expo may accept a send before its response or local write is lost, so this does not imply exactly-once provider delivery.
- [Reviewed migration](../../migrations/20261204_delivery_claim_push_receipts.sql) adds the receipt table and indexes. It was exercised in disposable PostgreSQL only. It stores neither full device tokens nor raw revocation secrets.
- [Rider app](../../../rotihai-delivery/src/claimPush.ts) prevents repeated registration from the native token getter's own callback and uses the platform channel sound. [Rider notification regression](../../../rotihai-delivery/tests/push-permission.test.cjs) reproduces the callback and covers rotation, foreground presentation, duplicate tap and logout.
- [PostgreSQL notification regression](../../tests/mobile/delivery-claim-push.test.cjs) exercises deferred receipts, two-worker leasing, partial managed send retry, stale and current registration invalidation, and terminal timeout. [Managed rider contract](../../tests/hybrid-delivery-rider.test.cjs) verifies offer payload and targeting. The [lifecycle fixture](../../tests/order-milestones.test.cjs) now uses the actual WebSocket Rider authorization function name.
- [USB test harness](../../tests/mobile/rider-real-push-fixture.cjs) reuses the existing Rider fixture and backend JWT, registration, managed sender and receipt worker. It registers at most the synthetic Rider identity, only sends after the operator's `offer` command and requires exactly one registered target. It publishes no fixture WebSocket offer during these provider tests.

## Regression results and remaining actions

| Check | Result |
| --- | --- |
| Backend Node regression suite | **392 passed**, including disposable PostgreSQL and Rider/Partner/Customer regressions. The first broad run failed in an older lifecycle fixture with `ws.close is not a function` because the fixture stubbed a superseded Rider auth function. The targeted rerun and full rerun passed after the fixture correction. |
| Rider Node regression suite | **27 passed**. The first sandboxed run interrupted the loopback test sockets. The full rerun with local networking passed. |
| TypeScript | Backend and Rider checks passed. |
| Application database and release rollout | No existing PostgreSQL database, checkout, payment or Hybrid Delivery flags were changed. Apply the reviewed SQL before deploying or enabling the revised Rider push worker in an approved environment. |
| Remaining environment verification | Repeat the device checks with an approved release build after its API origin is provisioned. A credential-secured lock state needs an approved handset configured for it. Verify iOS separately with approved APNs credentials and a device. |

To reproduce locally, set `NODE_ENV=test` and `ROTIHAI_REAL_RIDER_PUSH_FIXTURE=authorized-usb-device` in an isolated shell, then run `node tests/mobile/rider-real-push-fixture.cjs` from the backend repository. The fixture uses PostgreSQL 17's Windows binaries or `ROTIHAI_TEST_PG_BIN` when provided. Reverse ports 5128 and the chosen Metro port over the approved USB connection. Start the existing Rider development client with `EXPO_PUBLIC_DELIVERY_FIXTURE_ORIGIN=http://127.0.0.1:5128` and `EXPO_PUBLIC_DELIVERY_PUSH_ENABLED=true`. Leave `EXPO_PUBLIC_DELIVERY_NOTIFICATION_PERMISSION_TEST` disabled for the real run. Sign in with the existing synthetic fixture account, confirm one target with `status`, then use `offer`, `receipt`, and `quit`. The fixture creates and disposes of its own cluster. If the Windows enterprise trust chain blocks the EAS or Expo request, start Node with `--use-system-ca` and keep TLS verification enabled.
