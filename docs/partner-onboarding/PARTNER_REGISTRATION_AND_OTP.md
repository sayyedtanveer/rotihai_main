# Partner registration and OTP

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/business-operations/application/start` | Reads the existing category list after checking for the catalog schema and enabled SQL guards. |
| POST | `/api/business-operations/application/otp/send` | Normalizes the Indian mobile number and starts a Partner-only provider challenge. |
| POST | `/api/business-operations/application/otp/verify` | Confirms the six-digit code and issues a short-lived proof tied to that phone. |
| POST | `/api/business-operations/application/register` | Creates one inactive managed Chef, existing Partner account, O1 case, and OTP verification record in one transaction. |
| POST | `/api/business-operations/application/session` | Checks existing Partner credentials and opens the owned case. |
| POST | `/api/partner/onboarding/handoff` | Uses the existing Partner session to issue a two-minute single-use browser handoff. |
| POST | `/api/business-operations/application/session/handoff` | Consumes the handoff and sets an HttpOnly, path-scoped application cookie. |

The pilot uses the existing OTP provider adapter with Partner-specific configuration. It limits sends by IP and normalized phone, limits verification attempts, and keeps raw challenges in process memory. Registration takes the same phone lock used by Admin draft creation. Replaying a verified registration requires matching existing credentials. A match on phone alone never grants ownership. Admin invitations still use a separate bearer credential. Browser and mobile fragments are stripped client-side, and the application page skips visitor and Google tag initialization.

The synthetic provider is restricted to development or test, loopback, and an explicit allowlist. It uses `ROTIHAI_PARTNER_OTP_PROVIDER=mock`, `ROTIHAI_PARTNER_OTP_MOCK_PHONES`, and `ROTIHAI_PARTNER_OTP_MOCK_CODE`. For an authorized pilot with SMS, the adapter supports `ROTIHAI_PARTNER_OTP_PROVIDER=2factor`, `TWO_FACTOR_API_KEY` and `ROTIHAI_PARTNER_OTP_TEMPLATE`. The release still needs real delivery verification, a shared rate-limit/challenge store for multiple instances, and a session lifecycle review.
