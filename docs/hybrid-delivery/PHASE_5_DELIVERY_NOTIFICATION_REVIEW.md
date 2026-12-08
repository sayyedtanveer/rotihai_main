# Phase 5 delivery notification review

## Existing infrastructure

[WebSocket publication](../../server/websocket.ts) and the Phase 4 [offer outbox](../../server/hybridDeliveryEngine.ts) publish managed offers after commit. Existing pending broadcasts and browser push target eligible riders without a connected socket. The [native Delivery push service](../../server/deliveryClaimPush.ts) reuses rider device registration, its dedicated Expo project, access token and channel. Legacy claim push continues through its own existing jobs path.

## Managed delivery contract

- The business key is `delivery-offer:<orderId>:<deadline>`. Preparation may advance the revision while the open window retains its identity. A reopened window receives a fresh deadline and identity.
- WebSocket and recovered broadcasts include `hybridOffer.id`, `revision`, `deadline` and `serverNow`. Web Push carries that object and the existing dashboard URL. Expo data carries `type: "delivery_claim"`, `offerId`, `orderId`, `revision` and `expiresAt`. Expo TTL is the remaining window in whole seconds, capped at 60 seconds.
- Publication checks the committed, open route and exact saved pincode against active, available riders with no other active delivery. Expo rechecks eligibility while selecting unexpired rider device registrations. Pending reads recheck current offer validity and rider coverage.
- Pending inserts use a stable per-recipient primary key. The [Web bell](../../client/src/hooks/useDeliveryNotifications.ts), [service worker](../../client/public/sw.js) and [Expo event parser](../../../rotihai-delivery/src/deliveryEvents.ts) use the same offer identity. The [Expo push handler](../../../rotihai-delivery/src/claimPush.ts) deduplicates taps during its mounted session and refreshes the claim queue. An at-least-once provider retry can still display a duplicate native OS notification.
- Notification and offer-preview data contains the order reference and safe routing details only. The Rider API supplies household address after authorization. Tapping a notification opens the existing queue, where current authenticated HTTP state and the managed claim command decide ownership.

## Verified and pending checks

The browser two-rider workflow, simulated service-worker expiry/identity, Rider Expo socket/HTTP fixture, and managed outbound payload mocks passed. No real Expo, Web Push, Expo channel/device registration or production delivery was exercised. Native delivery receipt and app opening from a fresh install still need device verification with a fixture-only provider target. Founder review should cover alert timing, available rider coverage, outbox retries and handset behavior before rollout.
