# Partner Web and Mobile verification

Tested with Chromium and temporary PostgreSQL on loopback. The test harness imports the live Express handlers and creates its own database and credentials. The Partner OTP provider is synthetic and allowlisted. The image transport uses an isolated loopback fixture. No existing database or deployed service is used.

| Check | Result |
|---|---|
| Backend and Web typecheck, Vite production-mode build for pilot flags, and server bundle | Passed. The build files stayed in local output directories. |
| Focused backend and Web regression suites | 39 passed, covering existing O1, public Chef privacy, billing display, and checkout recovery. |
| Partner Mobile typecheck, tests and Android JavaScript bundle | Passed. The existing suite reported 48 passing cases. The Android JavaScript export completed. |
| Android emulator browser | Passed at 360 and 432 dp. Android Chrome loaded the redesigned welcome with Start, Continue, the application preview, and the return link. [Small Android](evidence/android-emulator-welcome-360dp.png) · [Large Android](evidence/android-emulator-welcome-432dp.png) |
| Fresh PostgreSQL rehearsal | Passed existing O1 activation and concurrency, evidence and maker-checker checks, Hybrid schema order, and Finance checks before the new self-registration scenario. |
| Synthetic Home Chef and Hotel | Passed using real Express and PostgreSQL with the redesigned wizard. Home Chef registration and address entry used Chromium, including synthetic browser GPS, map drag with isolated tiles, autosave, and reload. Hotel registration used the HTTP routes. Both completed evidence, agreement, correction, reauthentication, resubmission, separate approval, activation, and Partner login. |
| Catalog and checkout | Passed. Pending kitchens and dishes stayed out of public reads and quotes. Approved dishes became visible and quoteable after activation, including a Hotel size and its own price. Partner availability and stock changes affected the next quote. Cross-kitchen access and inactive legacy activation were refused. The historical order fixture was retained. |
| Interrupted photo upload and retry | Passed. Chromium interrupted one transfer, checked offline messaging and retained values, then sent the photo to the real application route with simulated latency. Private photo review and publication used the isolated image transport. |
| Hotel Hybrid delivery | Passed. Active Hotel signed the exact agreement in Partner Web. Admin separately approved readiness, previewed configured rates, and suspended the Hotel. Live routing and physical delivery are outside this fixture. |
| App-to-browser contract | Passed. A signed-in Partner obtained a single-use handoff. Chromium opened the correct case and stripped the fragment. A replay was refused. The physical return to the Partner app remains unverified. |
| Native APK and physical phone journey | Unverified. Bundling succeeded. The local native build hit Ninja’s Windows path limit in gesture-handler C++ output, so the signed Android app was unavailable for the physical camera, GPS, and return-link journey. |
| External OTP, official FSSAI and bank verification, live map tiles and geocoding, and production image provider | Unverified in the isolated environment. |

Evidence from the built interface includes [welcome at 360 px](evidence/welcome-small-android-viewport.png), [desktop welcome](evidence/welcome-desktop.png), [GPS confirmation at 360 px](evidence/kitchen-gps-small-android-viewport.png), [Hotel application at 430 px](evidence/hotel-application-large-android-viewport.png), [photo recovery at 360 px](evidence/photo-recovery-small-android-viewport.png), [approved menu at 360 px](evidence/approved-menu-small-android-viewport.png), [application tracking at 768 px](evidence/application-tracking-tablet.png), and [Admin review at 1280 px](evidence/admin-partner-review-desktop.png). Phone and tablet widths are Chromium viewports.

The executable harness is [partner-self-onboarding-live.cjs](../../tests/partner-self-onboarding-live.cjs). Run it through the existing [disposable database runner](../../tests/business-operations-postgres.mjs) with `--combined --http --self-onboarding` and a separately built, same-origin pilot frontend. Provide `ROTIHAI_WEB_TEST_BUILD` and optionally `ROTIHAI_WEB_TEST_SCREENSHOTS`.
