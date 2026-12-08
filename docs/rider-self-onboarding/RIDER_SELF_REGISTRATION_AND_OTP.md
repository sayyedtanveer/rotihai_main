# Self-registration and OTP

Public web route is `/business-application?kind=rider`. The isolated native build opens the same route in the system browser. Return via `rotihai-delivery://onboarding` to use the existing sign-in once activated.

Under `/api/business-operations/application/rider`, `GET /start` checks registration prerequisites. `POST /otp/send` and `POST /otp/verify` use the purpose-specific Rider provider configuration. `POST /register` creates the inactive Rider, O2 case and provider-attested phone step in a single transaction. The normalized phone is protected by the same advisory lock as assisted registration. A registration retry must also know the account password. `POST /session` resumes by verified account phone and password. `DELETE /session` clears the cookie and revokes that session. The API stores session digests in existing O2 invitations, uses a separate HttpOnly Strict cookie and checks case ownership against Rider personnel. Valid applicant credentials do not issue an operational Rider token.

Challenge and rate-limit state is bounded in-process. Production requires a shared throttling and challenge store, signed-off expiry/recovery policy and a configured provider. Test OTP is restricted to loopback and allowlisted fixture numbers.
