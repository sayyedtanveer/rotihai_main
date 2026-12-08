# O0 system integration map

| Surface | Sources | Integration |
| --- | --- | --- |
| Admin vendor and user management | AdminChefs.tsx, AdminPartners.tsx, AdminLayout.tsx, server/adminRoutes.ts, chefs, partner_users, categories | Attach case and agreement to existing vendor. Project only public facts to customer catalog. |
| Partner Web and Mobile | PartnerDashboard.tsx, server/partnerRoutes.ts, RotiHaiMobileApp/src/core/api/partnerApi.ts and Partner navigator | Reuse owned identity. Show accepted terms, corrections, status and earnings. Keep kitchen availability independent. |
| Rider Web and Mobile | DeliveryDashboard.tsx, server/deliveryAuth.ts, server/deliveryRoutes.ts, rotihai-delivery/src/api.ts and EarningsPanel.tsx | Reuse Rider ID and account. Own case and statement reads. Add a scoped application route for inactive applicants rather than issuing dispatch authority. |
| Delivery and push | hybridDeliveryPolicyResolver.ts, hybridDeliveryEngine.ts, hybridDeliveryRoutes.ts, deliveryClaimPush.ts, delivery_claim_push_receipts | Preserve settled snapshots, offer/claim semantics and transport retry. One compliance gate for legacy, subscriptions and managed dispatch. |
| Order and payment | server/billing.ts, shared/billing.ts, checkout_quotes, orders, payment_verification_log, paymentReceipts.ts, CheckoutDialog.tsx, OrderTracking.tsx and rotihai-user OrderScreens.tsx | Use frozen charges, discount, tender, refund and supply evidence. Guest document download requires server-confirmed, purpose-scoped ownership. |
| Settlement | Admin Reports, Admin Subscriptions, payout_transactions, hybrid_delivery_events and subscription_rider_events | Freeze source-backed statement items and verified bank references. Use disjoint source selection and established earning IDs. |
| Media/evidence | POST /api/upload, GET /uploads/:filename | Marketing stays public. Approve a private object store and availability, authorization, access audit, encryption and retention controls before collecting evidence. |
