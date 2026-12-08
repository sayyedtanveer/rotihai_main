# Local RotiHai backend and database mapping

Rechecked 6 December 2026 IST on `dev`. Chrome reached the [normal Kiro-connected Admin](http://localhost:5174/admin/login), and the running backend served authenticated Admin session requests. Both canonical listeners are now IPv4 loopback.

| Active surface | Process and routing |
| --- | --- |
| Kiro Vite | `127.0.0.1:5174`, PID 107440 at verification, same-origin API/WebSocket proxy to `127.0.0.1:5002` |
| Normal API | `127.0.0.1:5002`, Node PID 104068 at verification, PostgreSQL 17.5 `rotihai.public` on 5432 |
| Android | USB device port 5173 → host API 5002, and device port 5174 → host Kiro 5174. Both returned HTTP 200 and `db: connected`. |

API and proxy returned `X-RotiHai-Environment: local-qa-acceptance`. The local launcher loads only the selected database, local authentication and evidence keys, and explicit local flags. External OTP, Resend, WhatsApp, mobile and Web Push, remote media and payments have no provider credentials in this process. No fixture occupied 5173, 5174 or 5002 when the current setup was verified.

## Previous mismatch

| Surface | Observed origin and process | Database fingerprint | Application environment |
| --- | --- | --- | --- |
| Kiro Admin frontend | `http://localhost:5174` and `http://[::1]:5174` served Vite, PID 84572. Both `VITE_API_URL` and the Vite API proxy point to `http://localhost:5002`. | Same backend as the next row | Local development |
| Normal Kiro API | `http://127.0.0.1:5002`, Node PID 93892. Health returned HTTP 200. Its established PostgreSQL connections went to port 5432. | Loopback PostgreSQL 17.5, `rotihai.public`, port 5432. No recovery/standby and no logical subscriptions. | Kiro development configuration |
| Old USB TEST HARNESS | `http://127.0.0.1:5174`, Node PID 79136 running `tests/business-operations-http.ts` | Loopback temporary cluster on port 60067, `rotihai_ops_combined.public` | Test, real application handlers with test providers |
| Other USB TEST HARNESS | `http://127.0.0.1:5173`, Node PID 64576 running `tests/business-operations-http.ts` | Loopback temporary cluster on port 63046, `rotihai_ops_combined.public` | Test, real application handlers with test providers |

At the earlier check, the same port answered differently by address. The harness bound IPv4 loopback on 5174 and Vite answered IPv6. The current setup reserves the IPv4 port for the normal frontend.

| Reported Rider case `b2c1ec02-5036-41fd-9253-38c2e91fc935` | Evidence |
| --- | --- |
| Old IPv4 harness on 5174 | Authenticated API returned HTTP 200 with that UUID and state `under_review`. |
| Other IPv4 harness on 5173 | Authenticated lookup returned HTTP 404. |
| Kiro `rotihai.public` on PostgreSQL 5432 | Read-only exact-ID lookup returned zero rows. The local onboarding table contained zero cases. |

The prior development configuration declared external providers. The replacement local acceptance process excludes those values. It enables Partner and Rider onboarding and draft/readiness flags. Delivery Fee V2 remains off. The database had three active global slabs and zero effective approved global pricing revisions.

The fixture runner rejects 5002 and 5174 before initializing its test database. Newly launched fixture HTTP responses carry `X-RotiHai-Environment: test-harness`. See [device configuration and evidence](USB_DEVICE_TEST_RESULTS.md) and the [resume guide](LOCAL_QA_DATA_RECOVERY_GUIDE.md).
