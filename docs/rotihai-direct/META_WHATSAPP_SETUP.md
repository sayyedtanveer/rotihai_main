# Meta and payment readiness • planning only

No account access, number migration, credential configuration, subscription, provider test or message was performed. Public guidance does not establish hotel eligibility. Record reviewer, evidence reference and date for every gate without storing credentials.

1. **Owner and operator** — obtain written hotel authority for one Kurla West pilot. Confirm portfolio, business account (WABA), app ownership, phone-number ID, display-name review and account standing. Use a test number and approved test recipients first. Do not disconnect an existing Business App number. Verify coexistence, backup, rollback and consent per account.
2. **Provider route** — propose official Cloud API for pilot. For onboarding third-party businesses compare authorized provider support and direct Tech Provider onboarding. Confirm business verification, app review, advanced access and required permissions including whatsapp_business_messaging and whatsapp_business_management against the chosen flow. Verify any business_management need before requesting it. Record allowed assets and token principal. [Meta’s official platform collections](https://www.postman.com/meta/whatsapp-business-platform/overview) describe Cloud API, account management and Embedded Signup.
3. **Security** — after separate approval provision distinct environment apps, scoped access tokens, verification tokens and signing secrets in a secret manager. Record references only. Validate HTTPS, subscribe the correct WABA to message and status events, test signature, challenge, revocation, rotation and duplicate handling. Require recipient allowlist and emergency stop before enabling QA. Do not reuse Evolution transport or desktop automation.
4. **Messaging** — check the [WhatsApp policy](https://business.whatsapp.com/policy) before testing. Plan free-form service replies within 24 hours of the last user message and approved templates outside the window where permitted. Verify opt-in, opt-out, template purpose, approval and locales again at send. Test boundary times and delayed retries. Confirm current India [pricing](https://business.whatsapp.com/products/platform-pricing), limits, quality and support escalation before budgeting. No fixed rates assumed.
5. **Payments** — [Cashfree describes payment links](https://www.cashfree.com/payment-links/?device=c) and [hosted checkout verification](https://www.cashfree.com/blog/payment-gateway-integration-in-php/). Confirm sandbox entitlement, merchant recipient, expiry, order/attempt reference, webhook schema, signing, reconciliation, refunds and settlement with the selected account. Existing session support alone is insufficient. Disable provider-initiated duplicate messages. No real payments or merchant onboarding in P0.

P1 can use fixtures without provider credentials. Block external trials until ownership, permissions, test credentials, webhook readiness, templates, recipients and incident owner are documented. Require qualified Indian legal and tax review before launch.

## Provider gate

Local mock evidence does not authorize Meta access. Revalidate current official provider instructions in P5 before any adapter work. Test numbers, recipients, hosted access and live calls all require separate approvals. AI and transcription are outside the approved scope.

## P5 · Meta QA adapter

Use the [current Meta test-number setup guide](P5_PILOT.md) and [template inventory](P5_TEMPLATES_AND_COSTS.md).

[Verification and open gates](P5_VERIFICATION.md)

## Customer authentication and Coexistence pilot

The verified business started Independent Tech Provider onboarding. Embedded Signup v4 with WhatsApp Business App Onboarding returned Meta error 3441067 for the intended sender. Recover admin access to the owning portfolio before retrying. Do not deregister, transfer chat history or use ordinary number registration. App Review remains incomplete.

POST /api/user/otp/send with phone and channel "whatsapp" opts into customer WhatsApp delivery. Default callers retain SMS or existing mock. POST /api/user/otp/verify takes phone, code and challengeId. The five-minute, five-attempt, single-use challenge is process-local. Use a single instance in QA. Never log codes or request bodies.

Disabled by default. Requires validated hosted QA features, managed customerCode and whatsapp switches, ROTIHAI_QA_TEST_PHONES, WHATSAPP_CUSTOMER_OTP_ENABLED=true and approved QA Cloud sender WHATSAPP_PHONE_NUMBER_ID and secret WHATSAPP_API_TOKEN. Test sender requires active English rotihai_login_otp (Copy code) on its own account. Disable the flag to stop WhatsApp requests and invalidate WhatsApp challenges. No SQL required for OTP.

With the matching Customer App installed, check the sign-in screen says “Send code on WhatsApp”. Leave Customer App · SMS fallback off. A future Super Admin can enable this option after configuring the existing 2Factor key and approved customer template. WhatsApp does not depend on the SMS credentials. A provider acceptance does not prove receipt. Check the second handset, verify the first code once, then in a separate run wait 60 seconds and request SMS explicitly. Confirm the replaced code fails. Confirm neither number nor credentials appear in logs. The process-local challenge and resend limits require a single QA instance until a shared challenge store has been reviewed.

Acceptance requires approved deployment, an opted-in second phone, actual receipt, login, replay rejection, verified hotel routing and mobile app continuity. No live activation.
