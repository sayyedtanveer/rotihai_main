# Phase 8 Rider push evidence

**Provider E2E · BLOCKED.** No authorized push-enabled backend, real token registration for a synthetic rider, or approved fixture offer was supplied. The prior localhost WebSocket delivery established fixture workflow behavior. A fresh read-only USB check found the Samsung SM-A276B with Rider version 1.0.0, build 1, and the notification permission still granted.

| Check | Current evidence | Status |
| --- | --- | --- |
| EAS, Firebase and native package | `@rotihai-users-team/rotihai-delivery`, `319d96c2-6698-4ecb-93e5-08e3a52ece8d`, one `com.rotihai.delivery` client for `rotihai-6b639`; local config includes `POST_NOTIFICATIONS` and `delivery-claims`. The development, preview and production profiles are present. | PASS for local config |
| Provider credentials and native build | The Rider FCM association was reported in Phase 7. The debug APK and the permission grant were verified there. No remote credentials, Play build or APNs result was verified here. | BLOCKED for release |
| Rider registration | Authenticated active rider and matching project required. Server stores rider binding and expiry and hashes the rotating revoke secret. Device uses SecureStore and attempts cleanup on sign-out. | PASS in mocked routes and native contracts |
| Device targeting | Legacy queue filters active available unassigned work. Managed committed outbox additionally requires live offer, approved pincode and no active ordinary assignment. Only an offer identity and safe data leave this path. | PASS in fixture assertions |
| Foreground | Existing receipt listener refreshes Claim. Phase 8 now installs a foreground Expo handler for the current rider session, presents a live delivery offer once and suppresses expired or duplicate presentation. Cleanup removes the handler. | PASS in mock test |
| Background, locked, terminated, tap and delivery receipts | Require actual Expo/FCM and observed notification on a test phone. Fixture tap opens Claim and refreshes authoritative state. | BLOCKED for provider/device E2E |
| Expired or cancelled offer, duplicate and reassignment | UI presentation dedup uses stable managed offer ID. A tap can only open the queue, while the backend controls validity, ownership and current revision. Native operating system tray dedup, delivery after cancellation and background/terminated behavior remain open. | PASS for fixtures, BLOCKED with real push |
| Logout and device token rotation | Authenticated registration rebinds token; matching revoke secret removes it. Provider immediate invalidation requires the same registration hash. | PASS in mocks, BLOCKED for real provider |

The [existing send service](../../server/deliveryClaimPush.ts) checks immediate Expo tickets. It does not persist or reconcile delayed Rider receipts today. A ticket marked OK indicates Expo acceptance. It cannot establish device delivery, and delayed `DeviceNotRegistered` handling remains an operational gap. The approved test operator must record the returned ticket and obtain its receipt in the isolated test environment, correlate it with a handset observation, and validate that stale registrations are removed. Keep tokens and credentials out of the report. Provider receipt tracking in production is a release prerequisite.

## Authorized fixture run

1. Use a permission-enabled development build with the approved test backend. The Rider release currently gates sign-in and the debug client only accepts loopback fixture origins, so use an approved loopback test backend with USB reverse rather than weakening the release guard. [Rider origin gate](../../../rotihai-delivery/src/api.ts)
2. Use the linked project, explicit registration opt-in and the approved one-rider account. Confirm the association through the authenticated registration path. Do not seed live devices.
3. Trigger exactly one synthetic legacy Home Chef offer, then a separate managed fallback offer. Record redacted offer identity, provider ticket and receipt status, and handset time. Establish each app state by direct observation.
4. Tap the offer, refresh Claim and confirm server ownership. Repeat with an expired, cancelled or already claimed offer. Compare duplicate provider delivery with the client display identity.
5. Check signed-out and unavailable users, revoke and rotate the test token, then remove the synthetic test registration using the existing cleanup. End after the authorized cohort is verified.

[Phase 7 handset evidence](PHASE_7_RIDER_NOTIFICATION_VERIFICATION.md) · [Expo hook](../../../rotihai-delivery/src/claimPush.ts) · [Rider fixture](../../../rotihai-delivery/tests/push-permission.test.cjs) · [API/offers mocks](../../tests/hybrid-delivery-rider.test.cjs)
