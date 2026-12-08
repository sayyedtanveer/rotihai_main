# O1/O2 release blockers

**Status: BLOCKED.** No environment flags were turned on for an existing RotiHai target.

| Gate | Required input or approval |
| --- | --- |
| PostgreSQL and grants | DBA authorizes target and schema shape, runs reviewed SQL manually, validates role access, backup/recovery and planned legacy transition. Existing operations write env flags remain unchanged. |
| Security and privacy | Approve key custody and rotation, explicit retention, operator roles, verified scanner/process and immutable evidence access practice. Confirm client/CDN cache invalidation and physical-device pickup. |
| Partner compliance | Operations verifies lawful applicant identity and FSSAI data, allowed outreach, authoritative bank evidence, the versioned agreement and applicable commercial policy. |
| Rider compliance | Operations approves minimum age, service area, vehicle mode and lawful evidence requirements, safety record and proof handling. Bank matching rules alone do not verify an actual provider. |
| UX acceptance | Rehearse web review and native push/availability with approved accounts and hardware. OCR, automated bank/KYC lookup, PDF preview, and full localized/mobile-native intake remain separate follow-ups. |

The Admin can now identify which backend/schema layer is unavailable before opening an application. [Final readiness](BUSINESS_OPERATIONS_FINAL_READINESS.md)
