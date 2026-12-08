# Phase 5 partner and rider implementation

The existing Partner Web dashboard, Partner Mobile Orders screen, Rider Web dashboard, Rider Expo app and Admin Orders sheet now support managed orders. The Rider app already existed at `C:\Users\sayye\source\repos\rotihai-delivery`. Its source and Expo package were extended in place. The directory had no Git metadata when inspected. The lockfile installation supplied its previously missing dependencies.

## Before and after

| Surface | Existing workflow reused | Phase 5 addition |
| --- | --- | --- |
| Partner Web | [PartnerDashboard](../../client/src/pages/partner/PartnerDashboard.tsx), active and scheduled order cards and existing mutations | [Managed controls](../../client/src/components/PartnerHybridOrderControls.tsx) show saved hotel terms, authorized options, deadline, commitment, preparation and pickup in the existing cards. |
| Partner Mobile | [OrdersScreen](../../../RotiHaiMobileApp/src/presentation/partner/screens/OrdersScreen.tsx), app session and navigation | [Managed delivery section](../../../RotiHaiMobileApp/src/presentation/partner/ManagedDeliverySection.tsx), revision-aware order actions, and a handoff from Home into Orders. |
| Rider Web | [DeliveryDashboard](../../client/src/pages/delivery/DeliveryDashboard.tsx), claim queue, active deliveries and earnings | Offer countdown, safe pickup and postal area previews, reassignment and expiry feedback, and backend saved earnings. |
| Rider Mobile | [Rider screen](../../../rotihai-delivery/src/Rider.tsx), native auth, availability, Claim/Deliveries/Earnings tabs, Apple Maps and Google Maps | Managed claim and revision validation, acceptance and decline, pickup and Delivered, server-timed offers, current assignment tracking and payout history. Tracking follows authoritative delivery milestones. The existing location check stays on the device. |
| Admin | [Admin Orders](../../client/src/pages/admin/AdminOrders.tsx), order detail sheet and assigned rider selector patterns | [Managed operations panel](../../client/src/components/admin/AdminHybridDeliveryPanel.tsx) for fallback, assignment, deadline actions, evidence dispute or verification and saved reconciliation. |
| Backend | Phase 4 order marker, execution, events, role checks and rider routes | Role-scoped [partner](../../server/partnerOrderView.ts) and [rider](../../server/hybridRiderView.ts) projections, [Admin review history](../../server/hybridDeliveryEngine.ts), and single-offer identity through [existing transports](../../server/websocket.ts). |

The controlled delivery panel uses the frozen Phase 4 settlement data. An authorized Admin reviews externally available hotel proof and supplies its reference before verifying completion. Admin can record a dispute after hotel pickup. No verified upload, photo, PIN, OTP or location-proof workflow was found. The evidence approval process and retention policy require founder review.

## Verification evidence

- Both Partner Web and Admin scenarios passed in the [intercepted Chromium fixture](../../tests/phase5-partner-web-browser.cjs).
- The Rider Web [two-rider Chromium fixture](../../tests/hybrid-rider-browser.cjs) passed. It included mobile-width and desktop layouts, one winning claim, a losing conflict, exact retry and offer expiry.
- Partner Mobile passed 66 local tests and TypeScript and exported an Android bundle to temporary output.
- Rider Mobile passed 25 local tests and TypeScript. Android and iOS Expo bundles exported to temporary output. The mobile API tests use synthetic loopback HTTP and WebSocket data or mocked fetch.
- The primary repository passed TypeScript and both temporary production bundle builds. All 222 database-free backend and regression cases passed. The suite covers billing, customer payment, legacy order milestones, referrals, role-specific projections, the simulated service worker and mocked native delivery push.
- The five Web screenshots below show synthetic fixtures. Native device screenshots and a handset notification run remain pending. No device was attached during the checks.

| Screenshot | Scenario |
| --- | --- |
| [Partner order](phase-5-screenshots/partner-web-managed-offer.png) | Managed delivery options and agreed terms in the existing dashboard |
| [Admin review](phase-5-screenshots/admin-managed-evidence-review.png) | Evidence verification in the existing details sheet |
| [Rider offer](phase5-rider-screenshots/rider-open-offer.png) | Offer and countdown before assignment |
| [Rider assignment](phase5-rider-screenshots/rider-confirmed-assignment.png) | Confirmed assignment and operational details |
| [Rider payout](phase5-rider-screenshots/rider-completed-payout.png) | Earned payout on a delivered order |

## Rollout

The Expo app retains its existing release sign-in guard and fixture-only development origin. Production Rider sign-in needs a separately reviewed trusted API origin and approved account/provider setup.

Phase 5 preserves the independent Admin policy, ordinary fee V2, runtime and prerequisite flags. New enrollment still requires the existing development/test and schema checks. Production enablement, live notifications, payout, and deployment are outside this verification. See [PostgreSQL concurrency status](PHASE_5_DB_CONCURRENCY_RESULTS.md) and [notification review](PHASE_5_DELIVERY_NOTIFICATION_REVIEW.md).
