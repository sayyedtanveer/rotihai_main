# Phase 12 mobile release

| App | Local version and app identity | Verified | Missing release evidence |
| --- | --- | --- | --- |
| Customer Mobile | `0.1.0`, `com.anonymous.rotihaiuser` | Current TypeScript and 2,053 fixtures | Approved signed build/version, trusted endpoint and actual checkout/push in approved test environment |
| Partner Mobile | `1.0.0`, `com.rotihai.partner` from the app config | Current TypeScript and 66 fixtures | Approved signed build/version, live partner test account and complete managed delivery flow |
| Rider Expo | `1.0.0`, Android/iOS `com.rotihai.delivery`; prior Android versionCode 1 | Current TypeScript, 27 fixtures, temporary Android/iOS exports. Physical Samsung debug package and permission available. | Production HTTPS sign-in path, approved release signing/build and real Expo FCM receipt. APNs configuration and iOS handset flow unverified. |

Local Rider config matches the dedicated EAS project and Firebase Android client. The existing channel, runtime permission and tap navigation use Claim with an authoritative refresh. Foreground alerts deduplicate by offer and suppress expired presentation. The release origin guard still disables Rider login and blocks fixture URLs. The source folder has no Git metadata, and the linked EAS project and Firebase configuration do not establish source provenance, release installability or crash telemetry. Before any later release, recover approved source provenance, secure credentials, run native role/session and deep-link checks, obtain approved installable signed builds and collect crash evidence. No store submission or signed release artifact was created. [Native push report](PHASE_8_PUSH_E2E_REPORT.md) · [Rider startup](../../../rotihai-delivery/src/App.tsx)
