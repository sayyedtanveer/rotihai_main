# Android tester downloads

The QA frontend serves /qa-downloads. Only the hosted QA API registers the download route. Keep all artifact URLs out of public Git, issue descriptions and frontend environment variables.

1. Have the QA lead generate a random 32-byte key formatted as 64 lowercase hex characters. Send the key separately to approved testers via a private channel. Set QA_DOWNLOAD_KEY_SHA256 to the lowercase SHA-256 hex digest of the exact key text with no newline on the QA API only.
2. Set QA_ANDROID_BUILDS to a JSON object in the same service. Use customer, partner and rider as keys. Each entry needs url (stable Expo artifact URL ending in .apk), version (x.y.z), date (EAS creation ISO timestamp), expiry (EAS expirationDate) and notes (plain text). Omit a role to disable it. No credentials belong in this object.
3. Before replacing an entry, verify the QA commit, team, INTERNAL distribution, FINISHED status, package, Android signature and anonymous APK download. Replace that role only. Apply the QA service configuration and compare the reported revision with the approved QA commit.
4. Requests require the key. Each response checks the actual APK prefix and expiry. The page clears links after one minute. A copied Expo link is a bearer link. Rotating the key closes page access but does not revoke an already shared link. Restrict forwarding and retire old artifacts through Expo when authorized.

## Repeat builds

Each app has its own proposed manual-qa-apk.yml. After review and inclusion on the default branch, configure the qa-build GitHub environment for the founder, restrict deployment to main and store EXPO_TOKEN there only. Never expose this secret to pull requests. Use Actions → Internal Android QA APK → Run workflow on main, providing the reviewed full SHA of qa. The workflow checks out qa, verifies its SHA and app identity and checks the free plan before starting one Android build. Do not use this workflow until the QA profile and identity test are merged into qa. The Rider dependency fix must also be included. No workflow publishes an OTA update.

Native APK installs do not require Expo Go. Android may reject a different signing key for the same QA package. Preserve local data and ask the tester before any uninstall. A different package without the .qa suffix is outside this process.

## Private R2 APKs

Keep QA_DOWNLOAD_KEY_SHA256 unchanged. Only the hosted QA service may use QA_APK_R2_ACCOUNT_ID, QA_APK_R2_ACCESS_KEY_ID and QA_APK_R2_SECRET_ACCESS_KEY with a read-only key scoped to rotihai-qa-apks. Keep public access disabled. Never reuse the onboarding bucket or its credentials.

For each role in QA_ANDROID_BUILDS, retain version, date, expiry and notes. Replace url with source "r2", lowercase sha256 and integer bytes. Upload the signed file to android/<role>/<sha256>.apk using a separate upload credential. Set content type application/vnd.android.package-archive and custom metadata sha256. Check the uploaded digest, package, version code, QA origins, Expo runtime/channel, Firebase package and signer against the existing installation before publishing. Test invalid and valid tester keys and verify the downloaded bytes before upgrading a device without uninstalling.

A signed link lasts at most five minutes or until the configured expiry. Treat it as confidential. Restore the previous QA_ANDROID_BUILDS value to roll back individual roles to still-valid Expo artifacts. Existing signed links expire independently. No database changes.

For dashboard uploads use the same private path and manifest. When SHA-256 metadata is absent, the QA service streams the APK with an ETag condition and verifies its exact length and SHA-256 before issuing a link. Concurrent checks share the read. A successful check lasts up to five minutes for that role and object revision. A conflicting metadata digest still blocks the download. Always upload a new digest path for a new build and retain the previous file for rollback.
