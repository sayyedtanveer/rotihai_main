# Rider onboarding audit

| Existing capability | Baseline | Evidence |
|---|---|---|
| Admin-assisted registration and Rider passwords | WORKING | `/admin/onboarding-drafts?view=riders`, `server/businessOnboardingRoutes.ts`, `delivery_personnel`, `POST /api/delivery/login` |
| Independent web or native self-registration | MISSING | Existing Rider sign-in required a personnel record. The shared `/business-application#<invitation>` supported Admin-assisted applicants. |
| Rider-specific phone OTP | MISSING | `server/services/customerOtp.ts` provided Customer and Partner OTP only. |
| Identity, age, bank and mode-specific documents | WORKING for assisted cases | `shared/onboardingFields.ts`, `server/businessOnboardingPolicy.ts`, `server/businessReadiness.ts` |
| Area selection and Rider GPS | PARTIAL | Existing delivery area master at `/admin/delivery-areas` and Rider work GPS. O2 collected PIN codes in the generic application form. |
| Agreement, correction and independent activation | WORKING with configuration | `/admin/onboarding-drafts?view=rider-readiness`, Admin readiness and actions endpoints, and an effective Rider agreement. |
| Available orders, atomic claims, notifications, earnings | WORKING in existing fixture coverage | `server/deliveryRoutes.ts`, `server/hybridDeliveryEngine.ts`, `server/deliveryClaimPush.ts`, and the separate Rider app. |
| Native production release and live provider verification | BLOCKED | Existing Rider app is development-gated and the self-registration server routes are disabled in production. |
