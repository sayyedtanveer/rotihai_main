# RotiHai hosted QA setup

Use the QA branch for the Vercel frontend and Render API. Keep the existing QA database, TLS verification, access permissions and QA keys. On 2026-12-15 the public Vercel bundle referenced the API below and its /api/ready endpoint reported qa-api. This check predates the new code.

## 1. Deploy the code first

Wait for the QA branch build on Render before adding provider variables. The previous version rejects them at startup. Use Node 22 or newer, npm ci, npm run build:server, npm start and /api/ready. Deploy one active API instance for in-memory OTP challenges and simulation. Keep the service running for scheduled jobs.

## 2. Render API

Merge [render-qa.env.example](render-qa.env.example) into Render Environment. Preserve DATABASE_URL, JWT_SECRET, SESSION_SECRET, ROTIHAI_PRODUCTION_SUPABASE_REFS and any ROTIHAI_QA_DB_CA_PEM. Preserve ROTIHAI_ONBOARDING_EVIDENCE_KEY for existing evidence. For a new QA database it must be a random 32-byte key encoded as Base64. Use a separate stable session secret. Remove ALLOW_PROD_DB_IN_DEV, ROTIHAI_LOCAL_QA_MODE, static OTP overrides and all live payment keys. Add any other approved QA origins to the comma-separated origin list before saving.

This enables scheduled work on the QA database, including referral expiry, subscriptions, push queues and hybrid processing when configured. Check queued records and device registrations before activation. Only use test devices and QA credentials. Delivery can incur provider charges. QA_TEST_PHONES and QA_TEST_EMAILS below control SMS/WhatsApp and email only. They do not filter push tokens. Enter the full key names below.

| Workflow | Additional Render values to supply |
| --- | --- |
| Phone verification | ROTIHAI_QA_TEST_PHONES with comma-separated 10-digit Indian test numbers. TWO_FACTOR_API_KEY and registered TWO_FACTOR_OTP_TEMPLATE, ROTIHAI_PARTNER_OTP_TEMPLATE and ROTIHAI_RIDER_OTP_TEMPLATE. No static OTP on Render. |
| Email | RESEND_API_KEY and ROTIHAI_QA_TEST_EMAILS with comma-separated inboxes. Configure ROTIHAI_ONBOARDING_EMAIL_FROM, ROTIHAI_ONBOARDING_EMAIL_RECIPIENTS (subset of tester inboxes) and ROTIHAI_ONBOARDING_EMAIL_START_AT (ISO timestamp with timezone at activation). General email uses the verified noreply@rotihai.com sender. |
| WhatsApp | WHATSAPP_PROVIDER=meta, WHATSAPP_API_URL, WHATSAPP_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID, ADMIN_WHATSAPP_PHONE. Include actual admin destinations in ROTIHAI_QA_TEST_PHONES. Configure WHATSAPP_TEMPLATE_ORDER_ADMIN, WHATSAPP_TEMPLATE_PAYMENT_ADMIN and WHATSAPP_TEMPLATE_LANGUAGE for template sends. For the Evolution branch use WHATSAPP_PROVIDER=evolution plus EVOLUTION_GO_BASE_URL, EVOLUTION_GO_API_KEY and EVOLUTION_GO_INSTANCE. |
| Uploads | CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET for a QA account. The admin upload endpoint uses the rotihai-qa folder. |
| Web push | VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL. Register QA browser subscriptions. |
| Mobile push | Distinct CUSTOMER_EXPO_PROJECT_ID, CHEF_EXPO_PROJECT_ID and DELIVERY_EXPO_PROJECT_ID plus CHEF_PUSH_KEY_HEX (stable 64 hex characters). For protected projects add EXPO_ACCESS_TOKEN, CHEF_EXPO_ACCESS_TOKEN and DELIVERY_EXPO_ACCESS_TOKEN. Install compatible QA builds pointing at this API and enroll devices. |
| Evidence and documents | ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE and ROTIHAI_ONBOARDING_RETENTION_DAYS for policy actions. ROTIHAI_INVOICE_CHROMIUM must point to an installed executable with fonts for unsupported Unicode invoices. |

### Payments - choose one mode

For Cashfree test sessions and refunds, add CASHFREE_SANDBOX_CLIENT_ID and CASHFREE_SANDBOX_CLIENT_SECRET from the test account **in the same save** as these settings. Register the webhook with the sandbox provider and allow the QA web origin. Only the selected QA return origin and the Render external URL webhook path are accepted.

```dotenv
ROTIHAI_ORDER_PAYMENT_PROVIDER=cashfree_sandbox
CASHFREE_ENV=sandbox
CASHFREE_SANDBOX_RETURN_ORIGIN=https://rotihaiqa.vercel.app
CASHFREE_SANDBOX_NOTIFY_URL=https://rotihai-main-uzjl.onrender.com/api/payments/gateway/webhook
ROTIHAI_QA_GPAY_SIMULATOR_ENABLED=false
```

For a separate simulated GPay run, use the following instead. Never pay a real UPI address. Create a new QA order in manual mode. As an authenticated admin or manager, POST /api/payments/simulate-gpay-payment with orderId, senderPhone and amount matching the order. Then POST /api/payments/verify-gpay with orderId. Simulation state resets on process restart. This tests matching and receipt processing only. It cannot confirm a bank transfer.

```dotenv
ROTIHAI_ORDER_PAYMENT_PROVIDER=manual
ROTIHAI_QA_GPAY_SIMULATOR_ENABLED=true
```

### Commercial workflows

Confirm the QA database contains reviewed migrations, active rules and permissions. Readiness checks only verify the catalog. Checkout applies approved rules automatically. Prepare full product, PIN, delivery and platform coverage before any approval. A partial rollout can stop checkout for that kitchen. See [control inventory](environment-inventory.md).

For hybrid tests verify pricing V2, policy revisions, triggers, service areas, payout coverage and test riders first. Enable these together only after verification. Global pricing cutover is independent. Leave it unchanged unless testing a reviewed global pricing revision. Run GST and hybrid scenarios separately where the existing engine rejects their combination.

```dotenv
ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED=true
ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED=true
ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED=true
ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED=true
```

## 3. Vercel QA

Merge [vercel-qa.env.example](vercel-qa.env.example) into the QA project build environment and redeploy. Use npm run build:client and dist/public. Keep all credentials on Render. The application session uses a secure partitioned cookie for the Vercel to Render path. Use a browser supporting cross-site partitioned cookies.

## 4. Validate and roll back

Check /api/ready, Super Admin → Settings & Config → QA & Production, then test an allowlisted OTP, application resume, image upload, review, quote, sandbox return, signed webhook, duplicate receipt protection, partial refund and invoice. Exercise separate rider, notification and settlement scenarios. Confirm device receipt and scheduler behavior. No bank payout is initiated by settlement evidence.

For rollback restore the previous QA environment including removal of provider credentials and payment mode, then disable ROTIHAI_QA_FEATURES_ENABLED or revert the release. Do not remove the QA marker or database restrictions.
