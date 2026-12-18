# Physical Android follow-up · 18 December 2026

## Customer

On the connected phone the local USB build showed service area 400070, the catalog, a fictional test kitchen, a disabled unavailable product and a selectable ₹50 Jalebi. The cart displayed one item. The synthetic address opened a map with pin confirmation. Review showed ₹50 food, ₹21 delivery and ₹20 platform fee, total ₹91. Back navigation retained the estimate. Removal left the cart empty. No order was submitted from that kitchen because it was outside the approved A/B pair. The synthetic address may persist in the local test profile. Native payment, history and linked cancellation remain open.

## Partner notifications

The normal USB pilot disables registration. Tests temporarily used a separate secure storage namespace, a disposable database and an isolated registration server. The phone used normal Partner authentication and the actual device registration endpoint. Only one active Android registration was allowed for the synthetic Hotel A login. The harness sent labeled synthetic payloads through Expo. This checked transport and channel behavior independently of paid-order dispatch. The isolated server did not implement unrelated dashboard or WebSocket endpoints.

|State|Observation|
|---|---|
|Background|Provider ticket and receipt succeeded. Android recorded the incoming v1 notification.|
|Process absent|After background process eviction and PID absence, ticket and receipt succeeded and Android recorded another incoming v1 notification. Android force-stop was not simulated.|
|Foreground|Provider ticket and receipt succeeded. No third v1 tray entry. The foreground handler suppresses the tray for incoming orders and requests an in-app order check. No paid order was present, so audible foreground behavior is open.|
|Custom alarm|The owner heard a normal tone on v1. Android showed the default system sound despite a packaged WAV. An isolated v2 test build registered the kitchen WAV on a fresh high-importance channel. One controlled background push had a successful ticket and receipt. Android reported the custom resource and the owner confirmed the kitchen alarm.|

Temporary registrations were revoked, fixture logins disabled and test clusters stopped. The original USB build was restored and verified by APK hash. The successful custom alarm test explicitly selected v2 in the harness. It did not exercise the subsequent preference UI or server queue. Test the integrated choice and downgrade, paid-order trigger, cross-device dismissal, permission recovery and foreground alarm before acceptance.

## Hybrid reconciliation

The rollback suite applied the shared reconciliation function to both delivered states. A ₹30 delivery charge yielded ₹22 outstanding to the rider and ₹8 gross balance on platform delivery. Self-delivery yielded ₹25 hotel delivery compensation, no rider liability and ₹5 gross balance. WhatsApp attribution persisted on both orders. Neither showed a recorded payout. These are separate synthetic transactions from the gateway fixture.

## 18 December · reviewed alarm preference

The Partner app exposes Use kitchen alarm and Use original channel for registered Android installations. The default is the original channel. A new v2 channel preserves the original Android channel configuration. On registration, the authenticated endpoint accepts the numeric alarmChannelVersion 2 only on Android. The response returns the effective version. Existing clients use 1. The sender selects v2 only for opted-in urgent custom alerts. The existing CHEF_ORDER_ALARM_V1 switch must still be enabled. Other events keep their normal channel. USB pilot builds keep automatic registration disabled.

The disposable registration test used actual login, registration, payment-confirmation trigger and delivery worker with an injected mock transport. A pending order emitted no event. Repeating confirmation produced one event. The test linked this event to the registered device in the test queue. Before migration requests 1 → 2 → 1 yielded 1 → 1 → 1. After migration the same sequence yielded 1 → 2 → 1. This checks channel selection independently of the controlled live device test. No real queue fanout or live customer orders were involved.

Owner-approved 07 and 08 ran on the disposable instance first and then on verified 127.0.0.1:5432/rotihai. Local COMMIT succeeded. Verification returned smallint, NOT NULL, default 1, a validated 1/2 constraint and two existing rows on version 1. No hosted changes. The earlier migration-09-only statement in the opening report describes the prior baseline.
