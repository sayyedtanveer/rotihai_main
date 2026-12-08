# Partner onboarding release readiness

**Production decision: NO-GO.** Production still excludes O1 self-service writes and has no flag-only bypass. Keep production intake disabled until the release blockers are verified.

The isolated pilot needs the existing O1 flags, the evidence key, a strong JWT secret, `ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED=true`, and a supported Partner OTP provider. Web needs both `VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true` and `VITE_ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED=true`. Partner Mobile needs `EXPO_PUBLIC_PARTNER_WEB_URL` set to the trusted Web origin. The Web origin and its API should share an HTTPS origin for the application cookie in a release.

For release, add an explicit production authorization gate that requires schema and trigger readiness, real Partner OTP, distributed throttling and alerting, a trusted session origin and expiry policy, managed encryption key custody, approved retention and scan procedures, named operators, and effective legal terms. Validate the normal Cloudinary service and evidence isolation. Review access and provider failures through redacted metrics and the existing audit timeline.

The requested complete localization, material pickup-change workflow, detailed menu controls, and operational acceptance still have open work. See [verification results](PARTNER_WEB_MOBILE_E2E_RESULTS.md).
