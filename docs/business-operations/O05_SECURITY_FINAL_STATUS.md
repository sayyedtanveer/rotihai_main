# O0.5 Security final status

**Status: BLOCKED for production.** Selected controls are implemented and independently exercised in fixtures.

| Control | Result | Evidence and residual work |
| --- | --- | --- |
| Chef response and pickup privacy | PASS in fixtures | Public DTO, area and pincode, WebSocket projection, checkout without private coordinates, and current Rider assignment are covered. Distributed client/CDN caches and coordinated installation still need rollout confirmation. |
| Activation and suspension | PASS in scratch PostgreSQL | New masters remain inactive, active legacy masters are preserved, duplicate applications are rejected, and revocation wins a concurrent assignment attempt. Review existing manual legacy exceptions and in-flight orders before any production enablement. |
| Payout authorization | PASS for tested guards | Existing payout writes require role, scoped posting permission and approved bank evidence. Maker and checker must differ. Independently review named production grants, actual bank proof, and transport/external access. |
| Evidence preview | Implemented with release BLOCKED | The API previews only cleared PNG/JPEG behind the original evidence permission and a no-store response. PDF or quarantined files retain controlled download, with no browser execution. Actual scan provider or approved quarantine reviewer, evidence retention and access audit are release dependencies. |

This release review covers the tested routes and fixtures. It does not certify an already deployed service or a scan provider. [Existing closure report](O05_SECURITY_CLOSURE.md)
