# Phase 10 Vendor Web and Mobile

The existing [Partner dashboard](../../client/src/pages/partner/PartnerDashboard.tsx) and [Partner Mobile Orders](../../../RotiHaiMobileApp/src/presentation/partner/screens/OrdersScreen.tsx) are the normal entry points. The intercepted Chromium fixture rechecked the assigned order, allowed hotel acceptance, clock-based expiry, an ambiguous retry with the same operation ID, refreshed revisions after 409, preparation, commitment and pickup signal. The companion Admin fixture reviewed proof dispute, completion and the saved settlement reference.

| Flow | Result |
| --- | --- |
| Restaurant approved routes, minimum, acceptance, fallback | PASS in Chromium and reducer fixtures. Acceptance options read the authoritative route/amounts. Phase 9 checks cover minimum met and below. |
| Home Chef and legacy behavior | PASS in resolver and existing Partner compatibility fixtures. Hotel controls appear only for eligible managed orders. |
| Partner Mobile order actions and force refresh | 66 fixtures passed, including current revision and permission checks. Existing navigation is reused. |
| Earnings, saved food and delivery obligation | PASS in isolated component/handler fixtures for saved food basis and managed earnings. Admin sees vendor payables separately. |
| Persisted real hotel order, historical settlement and evidence | BLOCKED. Requires approved database, role-specific synthetic account and the approved proof operating procedure. |

[Partner controls](../../client/src/components/PartnerHybridOrderControls.tsx) · [Browser evidence](../../tests/phase5-partner-web-browser.cjs) · [Partner income privacy](../../tests/phase6-financial.test.cjs) · [Proof SOP](PHASE_6_HOTEL_PROOF_OPERATIONS_SOP.md)
