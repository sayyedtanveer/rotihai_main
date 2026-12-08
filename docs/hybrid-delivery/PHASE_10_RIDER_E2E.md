# Phase 10 Rider Web and Mobile

**PASS for fixtures. BLOCKED for shared persisted and real provider flows.** Two intercepted Chromium sessions exercised online/offline, availability, one-winner claim, conflict, retry identity, expiry and pickup/completion. The JavaScript Rider app passed 27 tests including auth, profile, expired sessions, fixture WebSocket offer, current assignment revision, registration/revocation mocks and foreground presentation dedup.

The installed debug APK and its prior USB smoke are Phase 7 evidence. Actual cloud push was not sent. The feature uses the existing Rider offer queue, read model, revision checks, ACK and earnings commands. Household details are available only after authorized assignment. A notification never grants ownership. A stale or expired offer must be absent after authoritative refresh. Reassigned riders cannot complete under old assignment revisions.

| Lane | Evidence |
| --- | --- |
| Rider Web visual and behavior | [Chromium fixture](../../tests/hybrid-rider-browser.cjs) · [Existing dashboard](../../client/src/pages/delivery/DeliveryDashboard.tsx) |
| Rider Mobile app behavior | [Fixture claim flow](../../../rotihai-delivery/tests/claim-flow.test.cjs) · [Managed Rider contract](../../../rotihai-delivery/tests/hybrid-delivery.test.cjs) · [Native token/foreground mock](../../../rotihai-delivery/tests/push-permission.test.cjs) |
| Assignment, withdrawal, privacy and payout | [Server fixture](../../tests/hybrid-delivery-rider.test.cjs) and [transaction adapter fixtures](../../tests/hybrid-delivery-engine.test.cjs) |
| Actual provider receipt, cancellation and locked phone | [Blocked device plan](PHASE_8_PUSH_E2E_REPORT.md) |
| Real concurrency | [Blocked database plan](PHASE_8_POSTGRES_CONCURRENCY_REPORT.md) |
