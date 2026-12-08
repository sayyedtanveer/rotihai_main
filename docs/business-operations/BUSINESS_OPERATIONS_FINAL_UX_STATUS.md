# Business Operations final UX status

The Admin workspace opens on Overview. Add Partner and Add Rider start inactive drafts using the existing onboarding cases and master records. Delivery Management opens on Guided setup and keeps customer rates, Hotel compensation, Rider funding and agreement readiness in their existing systems.

| Workflow | Status | Evidence or prerequisite |
| --- | --- | --- |
| O0.5 access, schema and concurrency controls | PASS | Disposable PostgreSQL covered immutable history, role and separation controls, duplicate case races, concurrent activation and suspension, and dispatch guards. Chrome confirmed exact missing-schema messages. |
| O1 Partner drafting, acceptance, review and activation | PASS | Chrome created and reopened an inactive Hotel, then saved applicant identity and uploaded synthetic evidence at 390 px. The real API and PostgreSQL verified Hotel and Home Chef agreement acceptance, quarantine, bank mismatch, independent approval, activation and suspension. |
| O2 Rider drafting, approval, availability and payout | PASS | Chrome created a walking Rider and reopened its draft. API and PostgreSQL confirmed duplicate rejection, a denied inactive login, activation with verified coverage and offline status, and subsequent availability. The synthetic Rider settlement reconciled once. All 29 Rider app regressions passed. |
| Hybrid rules and legacy behavior | PASS | Targeted tests covered pinned revisions, future/draft behavior, threshold and slab amounts, fallback funding and Rider earnings. The additional 40 checkout, billing and Hybrid engine regression cases passed. |
| Hybrid configuration, Partner acceptance and browser preview | PASS | Real API publication, rejected unsigned approval, Partner Web acceptance, independent delivery readiness and suspension passed. Chrome displayed the fixture ₹180/₹220 preview from the server; the below-minimum row calculated ₹30 minus ₹25, and the at-minimum-or-above row recorded ₹0 Hotel compensation. |
| Partner order choices | PASS | Chrome at 390 px rendered both approved delivery routes and withheld self-delivery for an unsigned Hotel using intercepted order responses. Real HTTP separately rejected unsigned delivery readiness and reported the suspended Hotel unavailable. |
| O3 tax rules | PASS | PostgreSQL and HTTP verified separate approval, effective-date overlap rejection and serialization with synthetic tax rules. |
| O4 invoices | PASS | Disposable tests verified issue permission, invoice sequence concurrency, duplicate rejection, commission/debit issuance, recipient scoping and guest PDF access. |
| O5 settlement and payout integrity | PASS | Disposable tests verified unique financial sources, immutable frozen totals, independent approval, replay, payout membership and audited replacement. Real HTTP covered synthetic posted-payment reconciliation. |
| O6 Admin workspace and status | PASS | Chrome used real HTTP for navigation, draft persistence and reload, case actions, Finance navigation and exact missing-schema states. The 390 px smoke test also covered the payout form using an intercepted API. |
| Real identity, FSSAI, bank and legal approvals | BLOCKED | Requires authoritative documents, approved agreement terms, named approvers and genuine bank evidence. Only synthetic records were used. |
| Managed order checkout with live payments and actual delivery | BLOCKED | Requires a separately authorized managed-runtime environment, effective Delivery Fee V2 and Hybrid flags, authorized payment evidence, an approved and available Hotel or funded Rider fallback, and operational delivery proof. The disposable browser rehearsal kept V1 checkout pricing active. |
| Production rollout and existing database audit | BLOCKED | Requires approved target inventory, actual permissions, the reviewed migration order and separate authorization for production activation. |

The browser harness and reproduction command are in [Admin browser acceptance](ADMIN_BROWSER_ACCEPTANCE.md). See also the [UX overview](BUSINESS_OPERATIONS_UX_REDESIGN.md), [Partner workflow](PARTNER_ONBOARDING_E2E.md), [Rider workflow](RIDER_ONBOARDING_E2E.md), [Hybrid wizard](HYBRID_DELIVERY_SETUP_WIZARD.md) and [SQL requirements](ADMIN_DATABASE_MIGRATION_REQUIREMENTS.md).

Recorded evidence includes the [live browser and PostgreSQL log](../../.local-logs/ops-ux-live.log), [targeted regression log](../../.local-logs/ops-ux-unit.log), and [checkout and Hybrid engine regression log](../../.local-logs/ops-ux-compatibility.log).
