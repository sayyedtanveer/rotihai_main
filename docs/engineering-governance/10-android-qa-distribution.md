# android qa distribution

Use the linked rotihai-users-team projects roti, RotiHaiMobileApp and rotihai-delivery. Intended identities are com.anonymous.rotihaiuser.qa, com.rotihai.partner.qa and com.rotihai.delivery.qa. Check the reviewed source first, including mobile work that has yet to reach qa.

Run node tests/qa-identity.cjs from each clean app checkout. Confirm preview variables and QA signing and Firebase setup. Run eas build --platform android --profile qa only with authorized build capacity. Verify application ID, signing certificate, installed label, co-installation, login, CORS, notification routing and sandbox order. Share only a verified build link with authorized testers. OTA is disabled. Any native change requires a new build.
