# Repository instructions

Before modifying pricing, menu price, customer selling price, markup, commission, GST, checkout totals, Partner payout or settlement, read `docs/business/ROTIHAI_PRICING_MODEL.md` and inspect the relevant impacted code.

Treat the document as a maintained architecture reference, not as proof that the current code is unchanged.

After implementing any related change, update the relevant sections and append an entry to `docs/business/ROTIHAI_PRICING_CHANGELOG.md` in the same task.

Revalidate only impacted components and dependencies rather than repeating a full architecture audit unnecessarily.

If the document conflicts with actual code, code and verified runtime evidence take precedence. Correct the document.

Never silently change existing commercial or tax rules.

Before changing payments, checkout or refunds, read `docs/payments/ROTIHAI_CASHFREE_INTEGRATION.md` and inspect the affected code. Update that document with the implementation and verification evidence in the same task.

Before modifying RotiHai deployment, environment separation, QA release configuration, Git deployment branches or hosting setup, read `docs/deployment/ROTIHAI_QA_ENVIRONMENT.md`.

After making related changes, update the document in the same task.

Never modify production-connected main or production resources during QA preparation without explicit authorization.

Documentation must reflect actual verified configuration, not hypothetical deployment success.

# RotiHai Direct — AGENTS.md addendum
Merge this section into the existing repository AGENTS.md; do not replace existing instructions. Resolve conflicts with the owner before proceeding.

## Mandatory scope
Read `docs/rotihai-direct/ROTIHAI_DIRECT_BRD.md` before working. Treat WhatsApp as an additional order channel, not a second commerce system. Preserve existing customer, partner, rider, admin, checkout, delivery, payments, notifications, finance and local workflows. No unrelated modernization. Use official provider APIs only.

## Phase lifecycle
Start P0 only. Inspect actual repository, current branch/worktree, existing AGENTS.md, schema, migrations, service boundaries, checkout/payment/delivery, workers, flags, tests and current failures. Produce `docs/rotihai-direct/P0_DISCOVERY.md` with requirement-to-code mapping, reuse/gaps, proposed schema/API, provider decisions, risks, tests and phase plan. Stop for owner approval. For subsequent phases implement only approved scope, run relevant builds/tests, compare baseline, provide changed files and traceability, reviewed ordered SQL and rollback/recovery instructions, update phase status, then stop. Do not claim tests passed unless executed. Never auto-commit, push, deploy, submit EAS builds or publish OTA updates.

## Data and environment safety
Never connect to or modify production. Do not run migrations automatically; supply reviewed SQL for owner execution. Use the same explicitly authorized local development PostgreSQL database for actual end-to-end app testing after schema approval; tag synthetic records and preserve them for owner inspection. Use disposable fixtures only as supplementary tests, not a substitute for actual app verification. Verify database identity and environment before any access. Hosted QA requires separate approved credentials and recipients; no live provider calls or real customer messages without explicit authorization. Never expose secrets or private addresses. Preserve existing uncommitted changes. If branch differs from approved feature branch, stop and report; do not switch destructively.

## Engineering invariants
Canonical menu, pricing, quote, order, payment, delivery, invoice and settlement services are authoritative. No parallel business rules. Verified phone-number ID determines hotel scope; enforce partner RBAC on every query and command. Verify raw webhook signature, persist before acknowledgement, deduplicate, serialize conversation updates and use transactional outbox/retries. Explicit customer confirmation and current quote required. Payment success only from verified provider evidence; no screenshot-based confirmation. Preserve human handoff and consent/service-window restrictions. AI is deferred and cannot authorize money or invent prices. Central feature controls default disabled; environment safety cannot be bypassed by admin toggles.

## Definition of done
Report requirement IDs, tests and evidence, migration status, baseline failures, security and isolation checks, manual prerequisites, known limitations, and GO/NO-GO. A phase is not complete if mandatory checks are blocked. Production release requires separate owner approval and BRD release gates.


## RotiHai Direct permanent phase gate

Read [the Direct BRD](docs/rotihai-direct/ROTIHAI_DIRECT_BRD.md), PHASE_STATUS.md, DECISION_REGISTER.md and IMPLEMENTATION_PLAN.md in that directory before implementation. P0 is documentation only. Follow BRD P0 through P7 in order and only within the explicitly approved phase and branch. Stop at each acceptance gate for owner approval. Report conflicting instructions before acting.

Reuse existing business services and preserve backward compatibility for web and all three native apps. Never duplicate pricing, order, payment or delivery engines. Test hotel-level isolation in queries, workers, streams and commands. Supply reviewed ordered database migration scripts and recovery steps for owner execution when schema changes are needed. Follow existing authorized local testing policies. Never access or modify production under this mandate. Any future exception needs separate explicit owner authorization and resolution of the prohibition above. Backend main is production-connected.

After every phase update docs/rotihai-direct/PHASE_STATUS.md and docs/rotihai-direct/REQUIREMENT_TRACEABILITY_MATRIX.md. Identify blockers, incomplete requirements, baseline differences and unverified claims. Stop with a GO/NO-GO recommendation. Never infer approval from a prior gate.

Base Direct work on the latest reviewed qa revision in an isolated branch. Keep backend-modernization separate for DDD and SOLID refactoring. Do not merge architecture changes into QA or route Direct work through backend-modernization without separate owner approval.

## Direct scope amendment • P3 through P6

Before any Direct work read [the remaining plan](docs/rotihai-direct/MASTER_REMAINING_IMPLEMENTATION_PLAN.md) and the phase tracker alongside the BRD and evidence. The later owner decision suspends the P7 step in the historical sequence. Keep all gates. Use deterministic menus, interactive choices and approved rules only. Do not introduce AI or transcription functionality, providers, keys, dependencies or infrastructure. Preserve P7 in the BRD, exclude it from launch gates, assess non-AI readiness after P6 and stop. Resume P7 only with explicit future approval.

## RH-1 engineering workflow

Use the latest origin/qa in an isolated ticket branch. Preserve all app-specific gates and existing work. Never push directly to protected branches. Use independent review, tested rollback and founder approval for releases. Never use shared data in CI or disclose credentials.
