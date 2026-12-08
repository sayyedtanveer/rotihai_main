# Rider self-onboarding verification

## Verified

- Browser against real Express and a disposable PostgreSQL instance exercised bicycle and motorbike registration, Rider-specific synthetic OTP, masked resume, correction and resubmission, independently checked approval, activation offline, availability, an authenticated legacy order claim, persisted earnings, and suspension.
- The bicycle browser path covered registration, failed evidence upload with retry, synthetic GPS area selection, autosave and password resume. The browser return link targets the existing Rider app scheme. The motorbike path used real HTTP for account creation and verified all four additional vehicle requirements.
- The PostgreSQL regression checks covered blocked unapproved activation, concurrent activation versus suspension, dispatch revocation, controlled evidence, bank mismatch, and versioned agreements. They also exercised the existing settlement and invoice safeguards.
- The existing Rider app suite passed all 29 tests, including concurrent claim, sign-in and session recovery, push registration, deduplication, foreground notification and sign-out. These are fixture checks.
- All 14 selected backend regression tests passed. The Home Chef and Hotel self-onboarding regression journeys also passed against a separate disposable database, including pickup GPS, menu isolation, independent activation, and Hotel delivery-policy consent. The Web production build and development JavaScript exports for Android and iOS succeeded. The development bundles include the Rider entry under its test configuration.

## Local browser evidence

Screenshots were captured at 360, 430, 768 and 1280 pixels under `.local/rider-pilot-screens`. The final run also exercised an Admin-assisted Rider invitation and captured the Admin queue counts. The browser run blocks external network requests. Its OTP provider and evidence are synthetic.

For a repeat run, build the Web pilot into an absolute local folder with the two onboarding flags, then set `ROTIHAI_WEB_TEST_BUILD` and `ROTIHAI_WEB_TEST_SCREENSHOTS` to absolute paths. From the backend repository run:

```powershell
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --combined --http --rider-onboarding
```

## Device checks still open

A USB-connected OnePlus Nord (Android 12) loaded the development bundle. The original native entry opened Android Chrome and registered a synthetic bicycle applicant using OTP against isolated Express and PostgreSQL. The redesigned gradient welcome and separate sign-in both rendered on the handset. Start Registration opened the compact phone step in Chrome, the phone verified synthetic OTP, and the document camera action opened the OnePlus camera. That check verified camera launch. Capturing and uploading a photo from the camera remains open. Physical screenshots are under `.local/rider-usb-evidence`. Real provider push and background sound require authorized provider testing. The flow does not use live SMS or production data. The production flags stay disabled.



The phone browser also saved a synthetic PDF after an intentional upload interruption, restored the application, saved a manually selected delivery PIN when GPS was unavailable, and displayed an Admin correction. The isolated fixture completed independent approval and activation, and the approval screen opened the separate native sign-in. The automation timed out waiting for Chrome after that handoff, so the native operations smoke used the existing separate synthetic Rider fixture.

The native operations smoke passed on the same phone. The synthetic Rider signed in offline, went available, restored its session after a force-stop and relaunch, showed the alarm controls for a foreground WebSocket offer, silenced that alarm, and claimed the order. The fixture verified the assignment. The UI check does not verify audible playback. Chrome could not obtain a device location, so the successful device path used manual PIN selection. On-device camera shutter/photo upload, a successful device location fix, audible alarm confirmation, and background provider push remain open.
