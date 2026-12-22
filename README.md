
## RH-1 engineering workflow

### Partner and Rider email sign-in

Web and Android use the same email-code API and the existing RotiHai Resend sender. Existing accounts link their email once using their current account password and an emailed code. Later sign-ins use the verified email and a code. Application resume and an activated account's dashboard use their existing, distinct sessions.

For rollout, manually apply [32_WORKFORCE_EMAIL_OTP.sql](database/manual-migrations/business-operations/32_WORKFORCE_EMAIL_OTP.sql) to the intended QA database, then enable `ROTIHAI_WORKFORCE_EMAIL_OTP_ENABLED=true` on the QA API. Configure a QA Resend sending key with access to the verified `rotihai.com` sender. Hosted QA requires the test address in `ROTIHAI_QA_TEST_EMAILS`. The email sign-in flag controls this workflow independently of SMS and onboarding notification settings. Keep send and verify on the same API process because codes are held in memory for five minutes. Turn the flag off to disable the new sign-in method. Existing emails require one-time verification, and an email change clears it.

See [developer onboarding](CONTRIBUTING.md) and [security reporting](SECURITY.md). Only reviewed QA changes may be promoted.
