# Customer mobile OTP

The mobile customer app uses the existing backend with two additional endpoints:

- POST /api/user/otp/send: body `{ "phone": "9876543210" }`; returns `codeLength` and `retryAfterSeconds`.
- POST /api/user/otp/verify: body `{ "phone": "9876543210", "code": "123456" }`; returns the public customer, existing-format session tokens, and `isNewUser` only after Twilio approval.

The examples are illustrative; no static code is accepted by the implementation.

Use .env.otp.example as a reference for server-only environment variables. The supplied values are deliberately invalid placeholders. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID and JWT_SECRET in the backend environment. TWILIO_VERIFY_CODE_LENGTH must match the Verify service (default 6). The example file is not automatically loaded.

Twilio references: https://www.twilio.com/docs/verify/api/verification and https://www.twilio.com/docs/verify/api/verification-check

Phone numbers are stored in the existing 10-digit format and sent to Twilio with +91. SMS send cooldown is 60 seconds; send/check routes also limit attempts by phone and IP. Local counters are process-local. Before multi-instance deployment, configure shared edge/provider limits and trusted proxy settings appropriate to the deployment. No secret keys or OTPs are returned or logged by these routes.

New customers receive an unknown random password hash for compatibility with the existing schema. The mobile client asks them for a name after verification. Profile and delivery address updates use the existing authenticated PUT /api/user/profile endpoint.

The legacy web phone/password and phone-only login endpoints remain unchanged. Adding these routes does not harden those older authentication paths. Review the phone-only path before requiring verified phone ownership across the entire platform.

Validation: mocked service and route tests cover invalid input, missing/dummy configuration, Twilio rejection, approval and response field filtering. Live SMS, deployment and native device testing require real configuration.
