# Partner delivery terms and consent audit

**P0 · PARTNER CONSENT MISSING.** The effective Hybrid policy has no enforced Partner acceptance. The disposable PostgreSQL test enrolled an unsigned restaurant and allowed it to choose the hotel lane. A string in the hotel or funding policy does not resolve to a Partner-signed agreement in checkout.

## Existing O1 commercial agreement

The invited Web application displays the current O1 version and terms, and accepts using the invite, ID, digest and an explicit acceptance. The server checks the effective version and identity revision. It rejects a stale agreement ID or digest, persists the accepted identity revision and writes an acceptance event. Admin can view O1 agreement versions, acceptance counts and a selected case’s current agreement and acceptance. Publishing a new effective O1 agreement can make the O1 passport require current acceptance. Agreement publication supports an optional approved-policy reference, stored as `id:version`. The O1 lookup is by applicant kind and current date. The reference does not enforce matching the vendor’s Hybrid delivery revision at order enrollment or execution.

| Partner question | Partner Web | Partner Mobile |
|---|---|---|
| What is my active mode and current vendor-level eligibility? | No policy screen in the signed-in Partner dashboard. Existing managed orders show permitted routes. | No policy screen. Orders show permitted routes and Profile shows general Business Onboarding status when available. |
| What is my agreed minimum? | Per-order agreed food subtotal and minimum on managed orders. | Per-order agreed food subtotal, minimum and whether met. |
| What will I earn above or below minimum? | Current order’s possible hotel delivery compensation or recorded entitlement. No schedule across both cases. | Same for the current order, including explicit ₹0 when applicable. |
| Can I request a Rider and how are fees settled? | Per-order actions and exception states. No pre-order agreement, rate schedule, full fallback terms or settlement rights. | Per-order actions and entitlement states. No pre-order policy or settlement terms. |
| Which revision did I sign, and is approval current? | Invited O1 application displays the generic version and terms. No effective Hybrid agreement or approval in Partner dashboard. | Profile can show O1 approval and requirement states. Its endpoint omits terms, version, accepted timestamp and matched Hybrid policy. No Mobile acceptance flow. |

New Hybrid policy or rate changes do not trigger Hybrid re-acceptance. Previously created orders retain their pinned amounts and policy version. O1 suspension deactivates the kitchen and new food acceptance is denied. In the persisted engine test a previously accepted order could still record a new hotel commitment after the kitchen became inactive. Define a specific suspension rule for uncommitted deliveries and an auditable handoff for active pickup or delivery.

Evidence [invited Web agreement](../../client/src/pages/BusinessApplication.tsx#L177) · [O1 passport and Partner summary API](../../server/businessReadiness.ts#L89) · [reference publication](../../server/businessReadiness.ts#L149) · [acceptance](../../server/businessReadiness.ts#L243) · [suspension](../../server/businessReadiness.ts#L422) · [Admin readiness UI](../../client/src/components/admin/OnboardingReadiness.tsx#L84) · [Hybrid order resolver](../../server/hybridDeliveryPolicyResolver.ts#L292) · [Partner Mobile Profile](../../../RotiHaiMobileApp/src/presentation/partner/screens/ProfileScreen.tsx#L119) · [test results](HYBRID_DELIVERY_RIDER_FALLBACK_E2E.md).
