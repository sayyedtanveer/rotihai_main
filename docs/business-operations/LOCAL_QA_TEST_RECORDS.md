# Persistent local QA records

Run prefix `QA_USB_E2E_20261206`. Target `rotihai.public` on loopback PostgreSQL port 5432. The normal local acceptance profile is live. No QA records have been created by the application workflows. Authorized tester sessions, approved terms and named onboarding grants are pending.

| Expected record | Actual ID | Application status | Admin URL | Expected source | DB | Restart check |
| --- | --- | --- | --- | --- | --- | --- |
| Customer account | — | BLOCKED | — | Customer app | rotihai.public | NOT TESTED |
| Home Chef onboarding case | — | BLOCKED | — | Partner registration | rotihai.public | NOT TESTED |
| Hotel onboarding case | — | BLOCKED | — | Partner registration | rotihai.public | NOT TESTED |
| Rider onboarding case | — | BLOCKED | — | Rider registration | rotihai.public | NOT TESTED |
| Products | — | BLOCKED | — | Partner menu | rotihai.public | NOT TESTED |
| Customer order | — | BLOCKED | — | Customer checkout | rotihai.public | NOT TESTED |
| Admin submission notifications | — | BLOCKED | — | Partner and Rider submission | rotihai.public | NOT TESTED |
| Delivery and payout record | — | BLOCKED | — | Rider and approved Admin review | rotihai.public | NOT TESTED |

The old Rider UUID appears only in a disposable harness. It has no persisted Kiro Admin case link. The [normal Admin entry](http://localhost:5174/admin/login) is reachable in Chrome. Record IDs and deep links must be added only after real submissions are verified on the Kiro-connected database and checked after a normal backend restart.
