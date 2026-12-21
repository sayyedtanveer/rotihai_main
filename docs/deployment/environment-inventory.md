# Environment and feature audit

API/Web 01c6c63 + this diff, Customer 4967b30, Partner 4b353f9, Rider c0efda4

Tracked application, build, workflow, template and script references. Each row gives one location per repository. Static names only. Dynamic keys, runtime overrides, provider settings and deployed values need separate operator verification. No production inspection. Test fixtures and generated outputs excluded.

## Decisions

* Remove the checkout GST override from billing, operator reports and setup. Approved kitchen rules now drive both quote and preview. No implied rate. Legacy pricing continues until first approval. Once enrolled, incomplete coverage blocks payment. Prepare all charges before the first approval and coordinate the approval window.
* Keep authentication, notification consent, agreement and invoice authority, worker switches and provider settings. These permit side effects. They cannot substitute for tax approval. Keep delivery cutovers and queue draining separate until liability and pricing parity are verified.
* Retain QA host, database, test contact and mock provider checks. Never copy QA settings into production. Keep application IDs and build endpoints per target. Registry-only references require owner confirmation before provider cleanup.

## Managed controls

* Keep customerCode — Customer sign-in codes
* Keep customerSms — Customer App · SMS fallback
* Keep partnerCode — Partner sign-in codes
* Keep riderCode — Rider sign-in codes
* Keep partnerJoin — Partner registration
* Keep riderJoin — Rider registration
* Keep whatsapp — WhatsApp messages
* Keep email — Email notifications
* Keep push — App and browser alerts
* Keep hybrid — Hybrid delivery
* Keep analytics — Craving Buddy reports
* Keep agreements — Agreements
* Keep finance — Business finance
* Keep invoices — Create invoices

## Static inventory

| Name | Retain for | Reference |
|---|---|---|
| `ADMIN_WHATSAPP_PHONE` | Communications | API/Web server/routes.ts#L120 |
| `ALLOW_PROD_DB_IN_DEV` | Environment isolation | API/Web server/index.ts#L27 |
| `APP_ENV` | Runtime / integration | Partner app.config.js#L36 |
| `CASHFREE_ENV` | Finance authority / provider | API/Web server/services/gatewayProvider.ts#L91 |
| `CASHFREE_PRODUCTION_CLIENT_ID` | Environment isolation | API/Web server/services/gatewayProvider.ts#L73 |
| `CASHFREE_PRODUCTION_CLIENT_SECRET` | Security / integration | API/Web server/services/gatewayProvider.ts#L73 |
| `CASHFREE_PRODUCTION_NOTIFY_URL` | Environment isolation | API/Web server/services/gatewayProvider.ts#L74 |
| `CASHFREE_PRODUCTION_RETURN_ORIGIN` | Environment isolation | API/Web server/services/gatewayProvider.ts#L74 |
| `CASHFREE_SANDBOX_CLIENT_ID` | Finance authority / provider | API/Web server/services/gatewayProvider.ts#L87 |
| `CASHFREE_SANDBOX_CLIENT_SECRET` | Security / integration | API/Web server/services/gatewayProvider.ts#L88 |
| `CASHFREE_SANDBOX_NOTIFY_URL` | Finance authority / provider | API/Web server/services/gatewayProvider.ts#L90 |
| `CASHFREE_SANDBOX_RETURN_ORIGIN` | Finance authority / provider | API/Web server/services/gatewayProvider.ts#L89 |
| `CHEF_EXPO_ACCESS_TOKEN` | Security / integration | API/Web server/chefPush.ts#L202 |
| `CHEF_EXPO_PROJECT_ID` | Build / runtime | API/Web server/deliveryClaimPush.ts#L26 |
| `CHEF_GOOGLE_SERVICES_FILE` | Runtime / integration | Partner app.config.js#L10 |
| `CHEF_ORDER_ALARM_V1` | Runtime / integration | API/Web server/chefPush.ts#L202 |
| `CHEF_PUSH_ENABLED` | Communications | API/Web server/chefPush.ts#L124 |
| `CHEF_PUSH_KEY_HEX` | Security / integration | API/Web server/chefPush.ts#L15 |
| `CLOUDINARY_API_KEY` | Security / integration | API/Web server/imageService.ts#L7 |
| `CLOUDINARY_API_SECRET` | Security / integration | API/Web server/imageService.ts#L8 |
| `CLOUDINARY_CLOUD_NAME` | Runtime / integration | API/Web server/imageService.ts#L73 |
| `CRAVING_ANALYTICS_ENABLED` | Operational control | API/Web server/cravingAnalytics.ts#L9 |
| `CRAVING_ANALYTICS_RETENTION_DAYS` | Runtime / integration | API/Web server/cravingAnalytics.ts#L10 |
| `CUSTOMER_EXPO_PROJECT_ID` | Build / runtime | API/Web server/deliveryClaimPush.ts#L26 |
| `CUSTOMER_OTP_MOCK_CODE` | Environment isolation | API/Web server/services/customerOtp.ts#L41 |
| `CUSTOMER_OTP_MOCK_PHONES` | Environment isolation | API/Web server/services/customerOtp.ts#L42 |
| `CUSTOMER_OTP_PROVIDER` | Access / evidence | API/Web server/userAuth.ts#L12 |
| `DATABASE_URL` | Runtime / integration | API/Web server/services/sharedDevOtp.ts#L5 |
| `DELIVERY_EXPO_ACCESS_TOKEN` | Security / integration | API/Web server/deliveryClaimPush.ts#L210 |
| `DELIVERY_EXPO_PROJECT_ID` | Build / runtime | API/Web server/deliveryClaimPush.ts#L22 |
| `DELIVERY_GOOGLE_SERVICES_FILE` | Runtime / integration | Rider app.config.js#L11 |
| `DELIVERY_ORDER_ALARM_V1` | Runtime / integration | API/Web server/deliveryClaimPush.ts#L220 |
| `DELIVERY_PUSH_ENABLED` | Communications | API/Web server/deliveryClaimPush.ts#L23 |
| `DEV` | Runtime / integration | API/Web client/src/App.tsx#L166 |
| `DIRECT_EMBEDDED_SIGNUP` | Runtime / integration | API/Web server/direct/store.ts#L24 |
| `DIRECT_LOCAL_CHECKOUT` | Environment isolation | API/Web server/direct/index.ts#L41 |
| `DIRECT_LOCAL_PAYMENT_VERIFICATION` | Environment isolation | API/Web server/adminRoutes.ts#L728 |
| `DIRECT_META_APP_ID` | Runtime / integration | API/Web server/direct/signup.ts#L29 |
| `DIRECT_META_APP_SECRET` | Security / integration | API/Web server/direct/signup.ts#L63 |
| `DIRECT_META_COEXISTENCE` | Runtime / integration | API/Web server/direct/signup.ts#L31 |
| `DIRECT_META_CONFIG_ID` | Runtime / integration | API/Web server/direct/signup.ts#L30 |
| `DIRECT_META_HEALTH` | Runtime / integration | API/Web server/direct/pilot.ts#L96 |
| `DIRECT_META_QA` | Environment isolation | API/Web server/direct/pilot.ts#L36 |
| `DIRECT_META_ROUTES` | Runtime / integration | API/Web server/direct/pilot.ts#L37 |
| `DIRECT_META_SEND` | Runtime / integration | API/Web server/direct/routes.ts#L92 |
| `DIRECT_META_VERIFY_TOKEN` | Security / integration | API/Web server/direct/index.ts#L18 |
| `DIRECT_META_VERSION` | Runtime / integration | API/Web server/direct/pilot.ts#L37 |
| `DIRECT_MOCK_SIGNING_SECRET` | Security / integration | API/Web server/direct/simulator.ts#L67 |
| `DIRECT_MOCK_VERIFY_TOKEN` | Security / integration | API/Web server/direct/index.ts#L18 |
| `DIRECT_QA_SANDBOX_CHECKOUT` | Environment isolation | API/Web server/direct/index.ts#L42 |
| `EAS_BUILD_PROFILE` | Build / runtime | Customer app.config.ts#L12 · Partner app.config.js#L49 · Rider app.config.js#L39 |
| `ENABLE_VITE` | Build / runtime | API/Web server/vite.ts#L10 |
| `EVOLUTION_GO_API_KEY` | Security / integration | API/Web server/evolutionGoService.ts#L9 |
| `EVOLUTION_GO_BASE_URL` | Runtime / integration | API/Web server/evolutionGoService.ts#L8 |
| `EVOLUTION_GO_INSTANCE` | Runtime / integration | API/Web server/evolutionGoService.ts#L10 |
| `EXPO_ACCESS_TOKEN` | Security / integration | API/Web server/mobilePush.ts#L83 |
| `EXPO_PUBLIC_API_BASE_URL` | Build / runtime | Customer .env.example#L2 · Partner .env.example#L2 · Rider app.config.js#L43 |
| `EXPO_PUBLIC_APP_ENV` | Build / runtime | Customer app.config.ts#L13 · Partner .env.example#L1 · Rider app.config.js#L11 |
| `EXPO_PUBLIC_CHEF_EAS_PROJECT_ID` | Build / runtime | Partner app.config.js#L8 |
| `EXPO_PUBLIC_DELIVERY_FIXTURE_ORIGIN` | Build / runtime | Rider .env.example#L1 |
| `EXPO_PUBLIC_DELIVERY_LOCAL_API_ORIGIN` | Environment isolation | Rider src/App.tsx#L17 |
| `EXPO_PUBLIC_DELIVERY_NOTIFICATION_PERMISSION_TEST` | Environment isolation | Rider .env.example#L9 |
| `EXPO_PUBLIC_DELIVERY_PROJECT_ID` | Build / runtime | Rider app.config.js#L6 |
| `EXPO_PUBLIC_DELIVERY_PUSH_ENABLED` | Communications | Rider .env.example#L5 |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | Build / runtime | Customer app.config.ts#L4 |
| `EXPO_PUBLIC_PARTNER_WEB_URL` | Build / runtime | Partner src/core/auth/partnerApplication.ts#L5 |
| `EXPO_PUBLIC_RIDER_ONBOARDING_WEB_URL` | Access / evidence | Rider src/App.tsx#L32 |
| `EXPO_PUBLIC_UI_REVIEW` | Build / runtime | Customer App.tsx#L16 |
| `EXPO_PUBLIC_WEB_BASE_URL` | Build / runtime | Customer .env.example#L3 · Partner app.config.js#L54 · Rider app.config.js#L44 |
| `EXPO_PUBLIC_WS_BASE_URL` | Build / runtime | Customer app.config.ts#L18 · Partner .env.example#L3 · Rider app.config.js#L45 |
| `EXPO_TOKEN` | Security / integration | Customer .github/workflows/manual-qa-apk.yml#L37 · Partner .github/workflows/manual-qa-apk.yml#L37 · Rider .github/workflows/manual-qa-apk.yml#L37 |
| `EXPO_USE_COMMUNITY_AUTOLINKING` | Build / runtime | Customer review/baselines/20261114-184653/android/settings.gradle#L26 |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Security / integration | Customer app.config.ts#L5 |
| `GOOGLE_MAPS_API_KEY` | Security / integration | API/Web server/services/addressGeocoding.ts#L39 |
| `GOOGLE_SERVICES_JSON` | Runtime / integration | Customer app.config.ts#L5 |
| `HTTPS_PROXY` | Runtime / integration | Customer review/capture-web.cjs#L35 |
| `HTTP_PROXY` | Runtime / integration | Customer review/capture-web.cjs#L35 |
| `IOS_BUNDLE_IDENTIFIER` | Runtime / integration | Customer app.config.ts#L6 |
| `JWT_SECRET` | Security / integration | API/Web server/userAuth.ts#L10 |
| `LOCALAPPDATA` | Environment isolation | Customer review/capture-native.cjs#L2 |
| `MOBILE_PUSH_ENABLED` | Communications | API/Web server/mobilePush.ts#L8 |
| `MODE` | Runtime / integration | API/Web client/src/lib/apiClient.ts#L29 |
| `NODE_ENV` | Build / runtime | API/Web server/userAuth.ts#L12 |
| `NODE_TLS_REJECT_UNAUTHORIZED` | Access / evidence | API/Web server/hostedQaPolicy.ts#L46 |
| `NODE_USE_SYSTEM_CA` | Build / runtime | API/Web scripts/start-qa-document-worker.ps1#L6 |
| `ONBOARDING_ENABLED` | Access / evidence | API/Web client/src/pages/admin/AdminEnvironment.tsx#L155 |
| `PGHOSTADDR` | Runtime / integration | API/Web scripts/direct-simulator.cjs#L8 |
| `PGOPTIONS` | Runtime / integration | API/Web scripts/direct-simulator.cjs#L8 |
| `PGSERVICE` | Runtime / integration | API/Web scripts/direct-simulator.cjs#L8 |
| `PORT` | Runtime / integration | API/Web server/index.ts#L427 |
| `PROD` | Environment isolation | API/Web client/src/lib/apiClient.ts#L28 |
| `QA_ANDROID_BUILDS` | Environment isolation | API/Web server/qaTestProfile.ts#L14 |
| `QA_DOWNLOAD_KEY_SHA256` | Security / integration | API/Web server/qaDownloads.ts#L9 |
| `QA_GOOGLE_SERVICES_FILE` | Environment isolation | Customer app.config.ts#L20 · Partner app.config.js#L57 · Rider app.config.js#L47 |
| `RENDER` | Runtime / integration | API/Web server/qaFeatureParity.ts#L18 |
| `RENDER_EXTERNAL_URL` | Runtime / integration | API/Web server/qaTestProfile.ts#L10 |
| `RENDER_GIT_BRANCH` | Runtime / integration | API/Web server/qaTestProfile.ts#L10 |
| `RENDER_GIT_COMMIT` | Runtime / integration | API/Web server/index.ts#L238 |
| `REPLIT_DEV_DOMAIN` | Environment isolation | API/Web vite.config.ts#L141 |
| `RESEND_API_KEY` | Security / integration | API/Web server/onboardingNotifications.ts#L82 |
| `RH_DOC_ACCOUNT_BYTES` | Access / evidence | API/Web server/privateDocuments.ts#L104 |
| `RH_DOC_BUCKET` | Access / evidence | API/Web server/qaDocumentScanner.ts#L22 |
| `RH_DOC_CLASS_A` | Access / evidence | API/Web server/privateDocuments.ts#L107 |
| `RH_DOC_CLASS_B` | Access / evidence | API/Web server/privateDocuments.ts#L108 |
| `RH_DOC_KEEP_ORIGINAL` | Access / evidence | API/Web server/documentProcessing.ts#L177 |
| `RH_DOC_OPTIMIZE_PDF` | Access / evidence | API/Web server/documentProcessing.ts#L173 |
| `RH_DOC_PROVIDER` | Access / evidence | API/Web server/qaDocumentScanner.ts#L22 |
| `RH_DOC_QA_WORKER_PUBLIC_KEY` | Security / integration | API/Web server/qaDocumentScanner.ts#L63 |
| `RH_DOC_WARNINGS` | Access / evidence | API/Web server/privateDocuments.ts#L101 |
| `ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED` | Delivery rollout | API/Web server/adminHybridDelivery.ts#L35 |
| `ROTIHAI_BUSINESS_FINANCE_ENABLED` | Finance authority / provider | API/Web server/businessOperationsStatus.ts#L71 |
| `ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED` | Finance authority / provider | API/Web server/businessOperationsStatus.ts#L72 |
| `ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED` | Access / evidence | API/Web server/partnerSelfOnboarding.ts#L57 |
| `ROTIHAI_BUSINESS_ONBOARDING_ENABLED` | Access / evidence | API/Web server/partnerSelfOnboarding.ts#L58 |
| `ROTIHAI_DEV_STATIC_OTP_ALLOWLIST` | Environment isolation | API/Web server/services/customerOtp.ts#L30 |
| `ROTIHAI_DEV_STATIC_OTP_CODE` | Environment isolation | API/Web server/services/customerOtp.ts#L29 |
| `ROTIHAI_DEV_STATIC_OTP_ENABLED` | Environment isolation | API/Web server/services/sharedDevOtp.ts#L13 |
| `ROTIHAI_GLOBAL_DELIVERY_PRICING_ENABLED` | Delivery rollout | API/Web server/billing.ts#L57 |
| `ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED` | Finance authority / provider | API/Web server/businessGstOfficialSources.ts#L74 |
| `ROTIHAI_HOSTED_QA` | Environment isolation | API/Web server/services/gatewayProvider.ts#L68 |
| `ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED` | Delivery rollout | API/Web server/qaFeatureParity.ts#L30 |
| `ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED` | Delivery rollout | API/Web server/qaBusinessSwitches.ts#L54 |
| `ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED` | Delivery rollout | API/Web server/hybridDeliveryPolicyResolver.ts#L69 |
| `ROTIHAI_INVOICE_CHROMIUM` | Finance authority / provider | API/Web server/businessTaggedInvoicePdf.ts#L43 |
| `ROTIHAI_LOCAL_QA_EVIDENCE` | Environment isolation | API/Web server/localQaOnboarding.ts#L15 |
| `ROTIHAI_LOCAL_QA_MODE` | Environment isolation | API/Web server/vite.ts#L105 |
| `ROTIHAI_MOCK_WEBHOOK_SECRET` | Security / integration | API/Web server/services/gatewayProvider.ts#L83 |
| `ROTIHAI_ONBOARDING_ADMIN_ORIGIN` | Access / evidence | API/Web server/qaBusinessSwitches.ts#L52 |
| `ROTIHAI_ONBOARDING_EMAIL_ENABLED` | Access / evidence | API/Web server/onboardingNotifications.ts#L73 |
| `ROTIHAI_ONBOARDING_EMAIL_FROM` | Access / evidence | API/Web server/qaBusinessSwitches.ts#L52 |
| `ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS` | Access / evidence | API/Web server/qaBusinessSwitches.ts#L52 |
| `ROTIHAI_ONBOARDING_EMAIL_START_AT` | Access / evidence | API/Web server/qaBusinessSwitches.ts#L52 |
| `ROTIHAI_ONBOARDING_EVIDENCE_KEY` | Security / integration | API/Web server/qaBusinessSwitches.ts#L92 |
| `ROTIHAI_ONBOARDING_RETENTION_DAYS` | Access / evidence | API/Web server/businessReadiness.ts#L1100 |
| `ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE` | Access / evidence | API/Web server/businessReadiness.ts#L1099 |
| `ROTIHAI_OPS_USB_PILOT` | Runtime / integration | API/Web server/services/customerOtp.ts#L31 |
| `ROTIHAI_ORDER_PAYMENT_PROVIDER` | Finance authority / provider | API/Web server/services/gatewayProvider.ts#L65 |
| `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED` | Delivery rollout | API/Web server/qaBusinessSwitches.ts#L54 |
| `ROTIHAI_PARTNER` | Runtime / integration | API/Web server/qaBusinessSwitches.ts#L37 |
| `ROTIHAI_PARTNER_APPLICATION_ORIGIN` | Runtime / integration | API/Web server/partnerSelfOnboarding.ts#L71 |
| `ROTIHAI_PARTNER_OTP_MOCK_CODE` | Environment isolation | API/Web server/services/customerOtp.ts#L41 |
| `ROTIHAI_PARTNER_OTP_MOCK_PHONES` | Environment isolation | API/Web server/services/customerOtp.ts#L42 |
| `ROTIHAI_PARTNER_OTP_PROVIDER` | Access / evidence | API/Web server/services/customerOtp.ts#L38 |
| `ROTIHAI_PARTNER_OTP_TEMPLATE` | Access / evidence | API/Web server/services/customerOtp.ts#L47 |
| `ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED` | Access / evidence | API/Web server/partnerSelfOnboarding.ts#L56 |
| `ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL` | Environment isolation | API/Web server/services/gatewayProvider.ts#L75 |
| `ROTIHAI_PAYMENT_TEST_DATABASE_URL` | Environment isolation | API/Web server/services/gatewayProvider.ts#L80 |
| `ROTIHAI_PRODUCTION_SUPABASE_REFS` | Environment isolation | API/Web server/hostedQaPolicy.ts#L33 |
| `ROTIHAI_QA_AGREEMENT_WRITES_ENABLED` | Environment isolation | API/Web server/qaFeatureParity.ts#L41 |
| `ROTIHAI_QA_DB_CA_PEM` | Security / integration | API/Web server/hostedQaReadiness.ts#L10 |
| `ROTIHAI_QA_FEATURES_ENABLED` | Environment isolation | API/Web server/qaFeatureParity.ts#L35 |
| `ROTIHAI_QA_FRONTEND_ORIGINS` | Environment isolation | API/Web server/partnerSelfOnboarding.ts#L70 |
| `ROTIHAI_QA_GPAY_SIMULATOR_ENABLED` | Environment isolation | API/Web server/hostedQaPolicy.ts#L118 |
| `ROTIHAI_QA_KEEP_SYNTHETIC_LOGIN_WITH_OTP` | Environment isolation | API/Web server/qaTestProfile.ts#L12 |
| `ROTIHAI_QA_ONBOARDING_WRITES_ENABLED` | Environment isolation | API/Web server/qaFeatureParity.ts#L43 |
| `ROTIHAI_QA_SUPABASE_REF` | Environment isolation | API/Web server/hostedQaPolicy.ts#L31 |
| `ROTIHAI_QA_TEST_EMAILS` | Environment isolation | API/Web server/qaBusinessSwitches.ts#L52 |
| `ROTIHAI_QA_TEST_PHONES` | Environment isolation | API/Web server/services/customerOtpPolicy.ts#L6 |
| `ROTIHAI_REVIEW_OUTPUT` | Runtime / integration | Customer review/interact-native.cjs#L3 |
| `ROTIHAI_REVIEW_PACKAGE` | Runtime / integration | Customer review/capture-native.cjs#L5 |
| `ROTIHAI_RIDER` | Runtime / integration | API/Web server/qaBusinessSwitches.ts#L37 |
| `ROTIHAI_RIDER_APPLICATION_ORIGIN` | Runtime / integration | API/Web server/partnerSelfOnboarding.ts#L71 |
| `ROTIHAI_RIDER_OTP_MOCK_CODE` | Environment isolation | API/Web server/services/customerOtp.ts#L41 |
| `ROTIHAI_RIDER_OTP_MOCK_PHONES` | Environment isolation | API/Web server/services/customerOtp.ts#L42 |
| `ROTIHAI_RIDER_OTP_PROVIDER` | Access / evidence | API/Web server/services/customerOtp.ts#L38 |
| `ROTIHAI_RIDER_OTP_TEMPLATE` | Access / evidence | API/Web server/services/customerOtp.ts#L47 |
| `ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED` | Access / evidence | API/Web server/partnerSelfOnboarding.ts#L56 |
| `ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED` | Access / evidence | API/Web server/subscriptionRiderSettlement.ts#L139 |
| `SESSION_SECRET` | Security / integration | API/Web server/auth.ts#L21 |
| `SMS_SETTINGS` | Communications | API/Web server/storage.ts#L4032 |
| `SUPPORT_PHONE` | Runtime / integration | API/Web server/routes.ts#L120 |
| `TWO_FACTOR_API_KEY` | Security / integration | API/Web server/services/customerOtpPolicy.ts#L11 |
| `TWO_FACTOR_OTP_TEMPLATE` | Access / evidence | API/Web server/services/customerOtpPolicy.ts#L12 |
| `VAPID_EMAIL` | Communications | API/Web server/pushService.ts#L50 |
| `VAPID_PRIVATE_KEY` | Security / integration | API/Web server/routes.ts#L6448 |
| `VAPID_PUBLIC_KEY` | Security / integration | API/Web server/routes.ts#L6447 |
| `VITE_ANDROID_APP_PROMOTION_ENABLED` | Build / runtime | API/Web client/src/components/InstallPrompt.tsx#L7 |
| `VITE_ANDROID_PLAY_STORE_URL` | Build / runtime | API/Web client/src/components/InstallPrompt.tsx#L7 |
| `VITE_API_URL` | Build / runtime | API/Web client/src/components/DirectCommerce.tsx#L161 |
| `VITE_BUILD_TIME` | Build / runtime | API/Web client/src/lib/buildVersion.ts#L15 |
| `VITE_LOCAL_CUSTOMER_OTP_PROXY` | Environment isolation | API/Web client/src/components/CustomerPhoneVerification.tsx#L32 |
| `VITE_MERCHANT_PHONE` | Build / runtime | API/Web server/adminRoutes.ts#L5228 |
| `VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED` | Access / evidence | API/Web client/src/lib/environmentGuides.ts#L124 |
| `VITE_ROTIHAI_LOCAL_TEST_MODE` | Environment isolation | API/Web client/src/lib/environmentGuides.ts#L125 |
| `VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED` | Access / evidence | API/Web client/src/lib/renderChanges.ts#L14 |
| `VITE_ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED` | Access / evidence | API/Web client/src/lib/renderChanges.ts#L15 |
| `VITE_UPI_ID` | Build / runtime | API/Web server/adminRoutes.ts#L5407 |
| `VITE_WS_URL` | Build / runtime | API/Web client/src/lib/environmentGuides.ts#L128 |
| `WHATSAPP_API_TOKEN` | Security / integration | API/Web server/whatsappService.ts#L8 |
| `WHATSAPP_API_URL` | Communications | API/Web server/whatsappService.ts#L7 |
| `WHATSAPP_CUSTOMER_OTP_ENABLED` | Access / evidence | API/Web server/services/customerOtpPolicy.ts#L21 |
| `WHATSAPP_PHONE_NUMBER_ID` | Communications | API/Web server/whatsappService.ts#L9 |
| `WHATSAPP_PROVIDER` | Communications | API/Web server/services/customerOtpPolicy.ts#L5 |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Communications | API/Web server/whatsappService.ts#L14 |
| `WHATSAPP_TEMPLATE_ORDER_ADMIN` | Communications | API/Web server/whatsappService.ts#L12 |
| `WHATSAPP_TEMPLATE_PAYMENT_ADMIN` | Finance authority / provider | API/Web server/whatsappService.ts#L13 |
