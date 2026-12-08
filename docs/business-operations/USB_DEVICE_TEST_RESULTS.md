# Native USB device results

6 December 2026 IST · ADB authorized a physical Samsung SM-A276B.

| Physical package | Installed build | Permissions checked |
| --- | --- | --- |
| Customer `com.anonymous.rotihaiuser` | 0.1.0, version code 1, debuggable | Internet, notifications, coarse and fine location granted |
| Partner `com.rotihai.partner` | 1.0.0, version code 1, debuggable | Internet and notifications granted. Camera/gallery behavior remains to be tested in the uploader. |
| Rider `com.rotihai.delivery` | 1.0.0, version code 1, debuggable | Internet and notifications granted. Location permission has yet to be granted through the app. |

| Check | Result | Evidence or prerequisite |
| --- | --- | --- |
| Physical attachment and installed APK inspection | PASS | ADB returned `device`. Package manager listed all three APKs and versions. |
| Physical handset USB transport | PASS | ADB reverse routes Android 5173 → host 5002 and Android 5174 → host 5174 were installed. A read-only HTTP request from Android through each returned `local-qa-acceptance` and `db: connected`. |
| Local debug bundles | PASS for host setup | Customer 8092, Partner 8081 and Rider 8094 Metro servers reported ready. Reverse forwarding was applied. Bundle configuration uses the handset API at `http://127.0.0.1:5173` and the Web origin at `http://127.0.0.1:5174`. |
| Actual app session, native onboarding and app-to-browser handoff | BLOCKED | Authorized tester sign-in and effective terms are pending. Installed-binary and transport checks were separate. |
| Camera/gallery, GPS and map inspection | NOT TESTED | Run inside the real application or browser handoff after sign-in. |
| Session persistence, network interruption and restart | NOT TESTED | Requires authenticated app sessions and persisted records. |
| Rider offer sound, Partner alert, foreground and background push | BLOCKED | Requires dedicated QA provider and approved device registrations. External push is disabled in the local acceptance process. |

The Rider handoff is configured to `http://127.0.0.1:5174/business-application`, with the app adding its Rider query. Host Metro readiness does not establish an installed app session. A physical app PASS requires observing its real backend responses.
