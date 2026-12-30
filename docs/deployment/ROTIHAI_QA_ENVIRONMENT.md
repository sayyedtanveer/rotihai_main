# RotiHai QA environment

## Direct UI readiness review

The Direct backend currently accepts only QA and isolated local scope. The Admin test workspace now requires a recognized server environment, and partner commerce responses omit queue diagnostics. The Partner app uses its existing portal URL configuration outside QA and rejects unidentified or QA connections in production. Production-owned Meta onboarding, credential storage and webhook routing remain unimplemented; the current schema also restricts Direct to local/QA. Do not enable production until those requirements have been reviewed and verified. No hosted settings, migrations, OTP or deployments were changed by this review.

## Hosted workflow testing — 2026-12-15

[QA feature setup and verification](qa-features.md) describes the opt-in profile, Render and Vercel imports, and the separate Cashfree sandbox and manual simulation settings. The provider restrictions below describe the default profile without ROTIHAI_QA_FEATURES_ENABLED=true. Enabling that key permits workers, test providers, authenticated uploads and gated business workflows after project validation. Explicit onboarding and agreement write controls still apply. Production resources are unchanged.

## Status and Git

### Admin-assisted Partner and Rider intake

Open **Business Operations → Partner Applications** or **Rider Applications**, select an inactive draft, and use **Enter details and upload documents**. Save each applicable section, then use **Issue invitation** in Readiness Passport. The applicant verifies the mobile number on the case, reviews the saved details, accepts the effective agreement and submits the application.

The existing **Create** capability controls assisted intake. The existing QA provider and onboarding settings still apply. A different Admin must approve after review. Each document enters the existing evidence quarantine and review flow. This change requires no additional database migration or hosting setting.

Hosted QA uses the normal Express API and shared PostgreSQL pool, not a separate
health-only process. The QA branch fails closed on Render if its QA marker is
missing or if the approved database fails a read-only catalog check.
`GET /api/health` reports reachability without disclosing credentials.
`GET /api/ready` is an alias. Both use Express and a bounded read-only
PostgreSQL probe. Node uses its trusted CA store by default. An unauthenticated
TLS handshake to the approved QA pooler failed with `SELF_SIGNED_CERT_IN_CHAIN`
in the verification environment. If Render also cannot verify the chain,
set `ROTIHAI_QA_DB_CA_PEM` to the official Supabase CA PEM for this QA endpoint
as a multiline environment value. An extra Secret File is not required.
Certificate and hostname verification remain enabled.
Startup logs classify known database connection and schema failures without
printing raw errors or database URLs. Health responses remain generic.
Render can use the approved IPv4 Supabase Session Pooler at
`aws-0-ap-southeast-1.pooler.supabase.com:5432` with username
`postgres.sxbkqyuhmpvvnybvtttc`, database `postgres`, and
`sslmode=verify-full`. The same project's direct endpoint remains supported
with username `postgres` and explicit port 5432. Encode only the password
component of the URI. Never disable certificate verification or use port 6543.
### Render QA backend

- Web Service, Node, branch `qa`, repository root.
- Build: `npm ci && npm run build:server`. Start: `npm start`.
- Health Check Path: `/api/ready`. Leave the pre-deploy command blank.
- Set `NODE_ENV=production`, `ENABLE_VITE=false`, and `ROTIHAI_HOSTED_QA=true`.
- Set `ROTIHAI_QA_SUPABASE_REF=sxbkqyuhmpvvnybvtttc` and
  `ROTIHAI_PRODUCTION_SUPABASE_REFS` to the actual production project refs
  (comma-separated). Use a QA-only `DATABASE_URL` and independent `JWT_SECRET`.
- Set `ROTIHAI_QA_FRONTEND_ORIGINS=https://rotihaiqa.vercel.app,https://rotihai-qa-frontend.onrender.com`.
  Render sets `PORT`; Express binds to `0.0.0.0`. Render serves the frontend. The previous Vercel origin remains allowed.
- Omit live provider credentials. By default hosted QA skips workers, seed writes and
  external uploads, and guards existing external payment and messaging calls.
  Live OTP and payment verification are intentionally unavailable.

The production-tracking code uses the same build entry, start command, Express
listener and standard `pg` pool. Its pool constructor does not enforce an
explicit TLS mode; its actual deployed TLS behavior depends on configuration.
The QA catalog probe is not a full schema or workflow verification. Confirm
`/api/ready` and a read-only menu endpoint on Render before pointing the QA frontend
at it. No schema changes are part of this startup change.

Render build fix: remove the unused explicit optional `bufferutil` dependency
from both npm manifests. The lockfile had no resolved entry for it, which caused
`npm ci` to fail on Render.

The clean publication snapshot is a new root derived from the reviewed QA working tree. It does not inherit dev/main history. Historical backups, production environment files, credential-bearing migration helpers, local state, and generated outputs are excluded.

### Phase 4: historical verification

- [Bootstrap proposal](ROTIHAI_QA_BOOTSTRAP.md): one original migration recovered, two historical journal files still missing. New schema-only SQL is review material, not executable release approval.
- The development environment template is held back; key names were inspected without printing values. Use only the QA placeholder template. The existing API client reads `VITE_API_URL`, and Vercel SPA fallback serves `index.html`; these are source/config checks, not hosted browser verification.

- Phase 4 checks: Vite with the QA flags, TypeScript and backend bundle passed. Offline regressions: 56 passed, 1 skipped, 0 failed. Hosted preflight and Cashfree rejection: 14 passed. A separate synthetic environment-only test verified even valid settings remain quarantined. The JavaScript bundle contains the QA placeholder origin and onboarding route and had no matches for the selected private-key, token and database credential signatures; this is not full secret clearance. No live providers, PostgreSQL or browser flows were exercised.

### Phase 2: Consolidated working tree (2026-12-08 IST)

The branch ref remains at `8a9cdc5`. The QA **working tree** now contains 479 copied development files; the branch ref alone still does not contain them. See [source matrix](ROTIHAI_QA_SOURCE_MATRIX.md) for exact paths, staged/unstaged/untracked origin, and content hashes. The initial baseline observations below are historical. QA-only AGENTS and the deployment guide were preserved. No commit, merge, deployment or SQL was run.

Included source spans Customer Web, Admin, Partner and Rider portals; business onboarding and agreements; RBAC; menu pricing; GST and invoices; server-authoritative checkout and bill UI; sandbox gateway, hybrid delivery and settlements. Inclusion does not establish workflow or provider readiness. `/business-application` now exists in the QA source under the existing onboarding flag described below.

The locally known 35 production-tracking-only commits comprise 34 merge commits and standalone `c9b246d`. The standalone change switches checkout delivery pricing to a server quote, a capability already provided by `/api/checkout/quote` in QA. It was not replayed. Merge-resolution deltas still need comparison before promotion; ancestry alone is not equivalence.

Excluded: compiled artifacts, logs, local captures, other non-allowlisted material, and real environment files. The changed `.env.example` was withheld by the credential-pattern check; no suspected value is reproduced here. Review excluded source dependencies before approving the release manifest, and verify the copied fixtures and SQL contain no sensitive data before staging. Production Cashfree execution is explicitly disabled in the transferred provider. General QA startup isolation and real dispatch/payout prevention remain unverified release gates.

Local QA baseline: `qa` at `8a9cdc5e156d45e2cf038a3b5bbfefe0b745846a`, branched from committed `dev` on 2026-12-08 IST. Worktree: `.local/qa-worktree`. This is not a release candidate. QA docs are uncommitted. Keep the original worktree and index intact.

The committed baseline includes the customer SPA, standard checkout and tracking, subscription entry points, Admin, Partner and Delivery portals, and the integrated promotional catalog/checkout commits. Do not confuse the existence of a portal with inclusion of its newer workflow.

## Source gaps

The following are examples of dependencies observed outside the baseline, not an approval manifest. Review the staged diff, unstaged diff, and untracked lists separately in the original worktree. Exclude generated bundles, logs, local state, credentials, and test captures. Compare local `origin/main...dev` before release: it reports 35 production-tracking-only and 5 dev-only commits; no fetch was performed.

| Area | Local development sources to reconcile |
|---|---|
| Customer | `CheckoutDialog.tsx`, `CustomerBillCard.tsx`, `OrderGatewayCheckout.tsx`, `OrderTaxDocuments.tsx`, OTP and order lifecycle changes |
| Admin | `adminAccessRoutes.ts`, `AdminBusinessFinance.tsx`, onboarding approval, menu pricing and hybrid delivery components |
| Partner | `partnerAccountRoutes.ts`, `partnerSelfOnboarding.ts`, `partnerCatalogDrafts.ts`, dashboard and agreement UI |
| Rider | `pages/onboarding/`, `riderPickup.ts`, hybrid rider execution, delivery claim and settlement changes |
| Backend | Business GST/invoice/settlement modules, `orderGatewayRoutes.ts`, notification and authorization changes, migration prerequisites and related tests |

With explicit commit approval, curate dependent changes into reviewed commits (including the pricing, Cashfree and migration docs), bring those reviewed commits into QA, and verify each group. No whole-tree copy, blanket stage, implicit merge with production, or generated fixture bundle.

## Routes and builds

Phase 2 checks: TypeScript and backend bundle passed. Offline billing/payment, wallet, finance, RBAC, hybrid delivery, bill card, local onboarding and settlement fixtures: 56 passed, one Android/Web parity check skipped, zero failed. No browser or PostgreSQL execution. The first Vite build exposed two missed stylesheet dependencies in the transfer filter; both were copied from dev and verified by hash.

Vite builds one SPA from `client` to `dist/public`. Baseline source registers Home at `/`, account at `/profile`, tracking at `/track/:orderId`, and Admin, Partner and Rider portal logins under `/admin/login`, `/partner/login`, `/delivery/login`. Cart and checkout are customer UI flows, not assumed standalone URLs. Statically registered routes are not browser-tested. The canonical `/business-application` is absent on committed QA; the local implementation registers it only for Vite development on loopback or a build with `VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true`. Both SPA fallback and the registered route are required on a direct reload. Sandbox payment return and invoice navigation require integration and browser testing.

Use the lockfile with a matching Node runtime. Run `npm run build:client`, `npm run build:server`, and `tsc --noEmit` after dependencies are installed. Inspect tests before running them: no production endpoints, local PostgreSQL writes, dispatch, notifications, or real payments. Use fixtures or a disposable isolated DB only after separate approval. Smoke-test direct route reloads and role boundaries, onboarding resume/review, checkout quote vs saved receipt, failed/repeated gateway events, refunds, and disabled dispatch/payout.

## Future hosting (not provisioned)

| Layer | QA configuration |
|---|---|
| GitHub | Existing repository; only approved QA commits to `qa`. Production stays on `main`. |
| Render Static Site | rotihai-qa-frontend tracks sayyedtanveer/rotihai_main branch `qa` alongside the Render API. Build from root with `npm install && npm run build` and publish `dist/public`. Rewrite `/*` to `/index.html`. |
| Render | New service/account tracking QA. Build with `npm ci && npm run build:server`; confirm start command and health endpoint from the integrated source before provisioning. Use platform PORT and an explicit HTTPS QA frontend origin, never wildcard credentialed CORS. |
| Supabase | New isolated project/account. Use a QA-only SSL connection string in Render secrets and verify the project identity before schema operations. |

Template inputs (placeholders only): `VITE_API_URL=https://<qa-api-host>`, `DATABASE_URL=<qa-postgres-ssl-url>`, `JWT_SECRET=<independent-qa-secret>`. Confirm the exact session, CORS, storage and provider variable names against the integrated source; no fallback JWT secret. Enable onboarding/GST only after reviewing their QA prerequisites. Keep Cashfree production mode off, mock by default and use sandbox only with separate sandbox credentials/webhooks. Keep SMS, email, push, real dispatch, and payout sending off; use synthetic identities and a private QA storage bucket. Do not activate proposed markup or zero-commission terms.

Before release, implement and test explicit QA-mode startup validation against an allowlist of QA database/project and frontend identities, rejecting known production identifiers and unsafe provider modes before connections. Do not change ordinary development startup. Scan tracked source and deploy artifacts for production URLs and secret patterns without printing values. None of these isolation gates is attested by this document.

## Database preparation (manual, no SQL executed)

1. Review `migrations/meta/_journal.json`, its snapshots, and `migrations/BILLING_MANUAL_MIGRATION.md` against the integrated schema. Separate base migrations, manual addenda, patches, and diagnostic/seed SQL. Do not run files alphabetically or assume the journal includes every required migration.
2. On a disposable empty QA database, verify supported extensions and UUID defaults from the reviewed DDL, then create base auth/roles and catalog tables before order, delivery, onboarding and finance dependencies. Apply dependent indexes/constraints only after their tables exist.
3. Reconcile manual billing quote and receipt migrations, then the downstream GST, onboarding, hybrid delivery, settlement and sandbox gateway SQL after their owning changes are integrated. Produce an ordered manifest and prove replay from empty before approval; this is not yet a runnable manifest.
4. Seed only synthetic catalog and coverage, delivery slabs, least-privilege QA roles, and reviewed GST/payment test settings. No production data import. Use read-only checks of `current_database()`, `information_schema.tables`, constraints and extensions to verify expected schema; test roles and reference data with synthetic fixtures.

## Release and rollback

2026-12-08 baseline verification: offline dependency install completed; TypeScript, Vite production build and backend esbuild bundle passed. Backend build output was redirected to an ignored local directory and was not started. Offline billing payment, wallet and Web fixture suites passed 18/18. Render baseline declares `npm start` and `/api/health`; do not add `db_check=true` to a routine health probe. Production-domain source matches were detected and need classification before deployment. No live browser, database or provider checks were performed.

No-go for push/deploy until dependency install, checks, source review, isolated DB replay, provider guards and browser smoke pass. Later create the three isolated accounts/projects, configure project-specific secrets, restrict QA access, and deploy only after approval. Roll back to a previously verified QA release with a compatible schema; never point QA at production as a fallback. Native apps are out of scope; future mobile QA must use separate builds, API settings and push credentials.

## Render QA frontend • 2026-12-15

Use https://rotihai-qa-frontend.onrender.com for testing. Set public build variables on the static site. Apply any optional Vite flags from the previous Vercel guide here too when needed.

```dotenv
VITE_API_URL=https://rotihai-main-uzjl.onrender.com
VITE_WS_URL=wss://rotihai-main-uzjl.onrender.com
```

The first deploy of 7d00c51 served /admin/settings/environment and the bundle referenced the QA API. Verify API preflight from the new origin after backend changes. Push to qa for both Render services. Leave production and the old Vercel project unchanged.

### Optional simplified QA website setup

Only the Render test website can use this shortcut. The ordinary build and existing two settings still work. Leave the server and production alone.

1. Check that the website uses the exact QA address below and that live updates use the matching address in the two-line example above. Keep a copy of the existing settings and build command. If the addresses differ or live updates currently use the website itself, keep the old setup.
2. For a separately approved QA rollout, use npm run build:client:qa with both original addresses first. Verify orders, delivery tracking, wallet updates and partner alerts. Check old and fresh browser sessions.
3. Only after verification, the matching VITE_WS_URL can be omitted on the next QA website build. Keep any custom address. The simplified build supplies the usual secure live update address automatically.

Required public address for the simplified build

    VITE_API_URL=https://rotihai-main-uzjl.onrender.com

For rollback restore the saved VITE_WS_URL and original build command before rebuilding the previous revision. Leave the QA preference and history tables intact. Existing business switches, sign-in checks and provider settings remain required as before.

### Super Admin business switches

Open Features and settings on the verified test site. For first use, back up QA and run docs/proposals/qa-business-switches.sql as postgres in the approved QA project only. Replace the placeholder with the project ID from the open dashboard. The project ID confirmation is manual. Stop on any mismatch. A first installation requests all 13 choices on, so review pending messages, approved recipients, test devices and delivery policies before running it. A repeat installation preserves existing choices. The previous help and vocabulary scripts are independent and optional.

Changes require current Super Admin rights and are recorded with an actor and a revision. No new hosting variables are required for the switches. Database polling picks up the change on other instances in about three seconds. Each open page checks again within fifteen seconds. A request already admitted may finish. New sign-in requests, new registrations and new alerts are separate controls. Existing sessions, sign-in verification and recovery remain available. The QA identity, recipient lists, provider accounts, document encryption, business tables and permissions still apply. On means requested, not a delivery guarantee.

For rollback, record current choices, check the original settings and restore the previous QA release. Older releases use their existing configuration and do not enforce these pauses. Keep audit tables and review pending delivery and notification work before any rollback.

### Backend development baseline • 17 December 2026

The backend-modernization branch starts from reviewed QA commit 96dc95d. Use it for future API architecture changes. Preserve the hosted QA safeguards, existing API contracts and application behavior. Publish reviewed changes to backend-modernization first, verify its remote commit, then promote the reviewed revision to qa. Confirm the current QA tip before promotion and reconcile any intervening changes. Never force a sync or include production main in this workflow.

The initial sync restores the offline bcrypt helper referenced by database/manual-migrations/admin-setup/02_PROVISION_SUPER_ADMIN.sql. It introduces no schema or runtime change. Keep generated hashes and passwords outside Git. No database action is part of branch synchronization. A Git update alone does not verify a Render deployment.

### Direct P5 QA promotion

The owner approved QA integration from P5. The previous remote QA commit 346d828 is an ancestor. Follow [Direct QA prerequisites](../rotihai-direct/P5_PILOT.md) before enabling features. Keep provider and health flags off pending explicit approval. The branch update does not provision schema or credentials, prove a hosted build, or authorize production.

## Earlier Direct activation on P5 (historical)

Render QA recovered on 2987dd6 after the original readiness timeout on port 10000. The underlying startup delay remains unexplained. A same-revision retry succeeded. After owner-approved generation of DIRECT_MOCK_SIGNING_SECRET, DIRECT_MOCK_VERIFY_TOKEN and DIRECT_SUBJECT_KEY the second deploy succeeded too. Health and readiness returned 200 with the P5 revision. Unauthenticated connections changed from 404 to 401 and webhook GET from 404 to 503. The latter is the Direct intake guard. Check hosted feature eligibility and the WhatsApp business switch before enabling any hotel. No change to those switches, hosted schema or Meta configuration. No authenticated hosted order test.

## Direct QA mock activation

For the isolated P5 fix, use the Render QA frontend /admin/direct. Verify QA revision and check the provider before enabling test mode. Mock requires verified hosted QA features, current business settings and distinct server-only signing, verification, subject and JWT secrets. The WhatsApp notification switch controls live delivery and remains required for Meta. Do not turn it on for mock traffic. The Direct Super Admin switch and approved active test hotel still control processing. Pause Direct to stop intake. Never enable the local OTP or payment verification profile on Render.

A bare webhook GET should return 403 and an unsigned JSON POST 401 when registered and available. Only an authenticated challenge should return its digits. A signed request with no eligible hotel may return 200 with no delivery. Confirm the conversation and outbound status separately.

## Direct mock order

On the Render QA frontend open Admin → RotiHai Direct → Run mock order. Requires unmanaged Super Admin, active QA mock mode, recent worker heartbeat, and the existing inactive Direct QA Test Hotel A draft with its linked synthetic Partner. POST /api/admin/whatsapp/qa-rehearsal takes only {"scenario":"hotel-a"}. Four attempts per minute per IP, one run at a time per process. Pause Direct to disable it.

The run reads the QA draft before and after, matches the twelve requirement keys and uses ephemeral sample evidence. It submits a mock draft for simulated review. It never accepts an agreement or changes verification. The conversation uses a per-run loopback HTTP instance of the Direct webhook handler, random secrets, a fixed menu, two ₹120 thalis, ₹30 delivery and ₹5 platform fee. The mock provider and gateway, cart, hybrid delivery and settlement calculations run in memory. Expect ₹275 paid, ₹240 hotel, ₹22 rider, ₹13 difference before costs. This is test data only. No Cashfree credentials, migrations, external calls, operational orders, persistent receipts or ledger writes. The production webhook, eligibility and authenticated checkout restrictions remain unchanged.

## P6 promotion to QA

Integrate 9892bdc with baseline 491ce3e. The previous QA mock intake guard and Hotel A rehearsal remain in place. The rehearsal now also checks the WhatsApp authentication template with an in-memory transport, rejects a wrong code and different phone, and balances a ₹5 per completed order QA plan with free service replies using the existing estimator. It cannot authenticate an account or issue a token. The plan preview is independent of the ₹275 order split. No WhatsApp or SMS configuration is needed for this rehearsal.

After deploying both Render services, compare /api/ready and /api/health X-QA-Revision with the remote QA SHA. Confirm QA-origin preflight, public menu, denied unsigned webhook and unauthorized Admin access. Run the rehearsal from the QA site with an unmanaged Super Admin and check both balances. Verify Customer App options separately on QA. Never turn on static OTP or a live provider to make a mock test pass.

Persistent Commerce remains gated on the manual schema. Verify the target QA project and prerequisite migrations in order, including 09 and 10. Review 11_commerce.sql, backup and rollback before owner-approved installation. Validate with 12_verify_commerce.sql. Check authenticated Commerce and hotel isolation before operational use. Roll back the app using the previous QA build 491ce3e with QA-only settings preserved. Avoid destructive SQL rollback or posting simulated balances.

## QA Super Admin recovery without email

Open [QA Admin login](https://rotihai-qa-frontend.onrender.com/admin/login) and select **Forgot password? Reset without email**. This option requires the exact QA site and QA API origins. If needed, **Forgot your username?** contains a read-only query for an authorized operator. Use the exact username for your active, unmanaged Super Admin. Enter your new password twice and select **Prepare password reset**. The browser runs bcrypt locally with cost 12. No email, OTP, public reset API, new database tables or hosting settings are involved.

Only a signed-in database operator may approve the reset. Verify the owner independently. Never run a query sent by another person. Open the linked Supabase SQL Editor, verify project `sxbkqyuhmpvvnybvtttc` and the postgres role, and inspect the full statement in a private query. Check the username, QA markers and the scope of the update. The SQL contains a password hash. Keep the clipboard and query history private. Run it once within ten minutes. After success, return to the login screen, clear your clipboard and sign in. If the account or QA checks fail, stop and check the project, existing access tables and privileges. Never remove the checks.

This is the QA variant of the operator procedure in database/manual-migrations/admin-setup/05_RECOVER_SUPER_ADMIN.sql. It selects one eligible account under lock, increments session and access versions and records account recovery atomically. The UI cannot execute it. Discarding an unexecuted request makes no database change. An applied reset requires another authorized recovery if the new password is lost. Restoring the previous web build does not restore passwords.

Verification against the built site used synthetic credentials at 360 and 1280 pixels with external requests blocked. The existing email path was checked separately on a non-QA fixture. The disposable PostgreSQL test substituted only the fixture port and covered invalid targets, expired and repeated scripts, disabled and managed accounts, session invalidation and audit. No hosted password change was part of deployment.

## Direct India QA billing

Use existing Direct 11 and 12 and restart the QA backend for route discovery. No additional schema changes. Enable the default explicitly in QA Admin. Build Partner using the qa profile. Keep billing in simulation and use test data only.

See [engineering governance](../engineering-governance/09-qa-environment.md) and the [release hold](../engineering-governance/12-production-release-process.md).

## Temporary Android QA profiles

Only the hosted QA process on the exact QA Render origin, branch and database accepts test profiles. In the private QA_ANDROID_BUILDS manifest, customer.testProfileUntil must be an ISO date within 15 days, capped at customer.expiry. Removing it or enabling WhatsApp customer OTP closes issuance and invalidates test tokens on restart. To roll back, restore the previous manifest and restart the QA service. Do not promote the test window to production.

While enabled, anyone reaching the QA route can start a fresh synthetic customer within the rate limits. The mobile number entered in the app stays on the device. The server accepts a name only and allocates an unrelated test number. Use fictional names. The number is not evidence of SMS or WhatsApp ownership. Do not add generated numbers to provider allowlists. Each session is restricted to its own new customer ID and lasts up to seven days. Logout removes the active session. A separate QA-only return pass stored in Android SecureStore can reopen the same synthetic user on the same install until the test window expires. The input number is a local selector. Anyone with this phone and number could resume this test profile. Use only fictional data. There is no server lookup by entered phone, cross-device recovery or database migration. Test rows remain in QA.

Run node --import tsx --test tests/qa-test-profile.test.ts with fixtures. Device and business acceptance remain manual.

## QA-only ClamAV worker

The Free web service keeps the onboarding routes and R2 writer. The designated QA workstation runs the signature database, ClamAV daemon and qpdf. No production, R2, database or admin credentials are copied to that computer for the worker. New QA document bytes travel over outbound authenticated HTTPS and may be processed on this machine. Use synthetic fixtures only.

* Provision the official Windows ClamAV 1.5.5 x64 and qpdf 12.4.3 mingw64 releases under a private folder outside Git. Check release hashes. Configure freshclam.conf and clamd.conf in the ClamAV directory with an absolute DatabaseDirectory. Bind only 127.0.0.1 port 33310, set StreamMaxLength 6M, MaxFileSize 10M, MaxScanSize 40M, MaxRecursion 10, AlertExceedsMax yes, SelfCheck 600 and ConcurrentDatabaseReload no. Keep the scanner and its host patched and restricted to the operator.
* Use a unique Ed25519 signing key (PKCS8 PEM worker.pem in the private folder). Configure only its base64 DER SPKI public key as RH_DOC_QA_WORKER_PUBLIC_KEY on the verified Render QA API. Keep RH_DOC_PROVIDER=r2. Rotate both keys together if the computer changes. Stop intake before rotation.
* From this checkout run scripts/start-qa-document-worker.ps1 -Directory <private folder> after reboot. Inspect worker.log and worker.err. Keep the PC online during testing. Outbound polling keeps Render active and consumes free instance hours. No Windows service or scheduled startup is installed. Stop the worker and daemon after testing if idle hours matter. After restart wait for the connected log before uploads.
* Each signed poll or verdict expires after one minute. Only the in-flight job can be answered, bound to a random ID and file SHA-256. No backlog or historical access. Single QA service instance and worker only. A timeout, unsafe content, stale database (72 hours), missing worker or invalid response blocks saving. A changed image gets a second scan before encryption. PDFs use qpdf inspection and remain byte-identical. The worker checks for definition updates daily. PNG structural screening alone is never counted as a ClamAV verdict.
* Confirm the QA scan event, decrypted preview, version history and matching download before business review. Automatic clean status does not verify identity or approve an application. Roll back by pausing intake, stopping the worker, removing the QA public key and redeploying the last reviewed release. Preserve R2 objects, ledger, evidence keys and existing decisions.

### Rider password recovery and document capture

The QA Rider sign-in page opens the existing Rider Web portal for email-based recovery. The endpoint returns unavailable until the approved workforce email provider is configured and the manual Rider password recovery migration is present. Run `database/manual-migrations/business-operations/34_RIDER_PASSWORD_RECOVERY.sql` only after confirming the intended database and the existing workforce email migration. Check the recovery availability endpoint without sending a code. Test delivery only with an authorized test inbox listed in `ROTIHAI_QA_TEST_EMAILS` and already verified on a synthetic Rider account.

A successful reset requires a single-use email code and invalidates existing Rider access and refresh tokens. Older tokens for Riders who have never reset their password remain supported. Keep the additive column when rolling back the web UI. Before rolling the backend back to a release that permits legacy tokens without checking password recovery, plan how to revoke previously reset sessions.

**Take photo** opens the browser camera picker. **Choose file** is available for PDF, JPG and PNG up to 2 MB. A scanner outage preserves the selected file for retry on that screen. For hosted QA, check the local ClamAV worker connection and current definitions before running the upload checks.

### Local GST policy candidate

No hosted change was made. Leave ROTIHAI_TAX_RESOLUTION unset for preview. Only after separate QA authorization and readiness checks in docs/business/GST_POLICY_VALIDATION.md may QA use enforce. No new schema migration. Never copy synthetic rates, identifiers or approvals into production.


### RH-159 · Finance defaults

No new SQL or environment setting. Opening Tax Rules derives missing templates without creating records. Check company verification, independent policy decisions, retained or replaced individual rules, every active Partner, applicable provider, enabled fee, category and service PIN. Require complete coverage before setting ROTIHAI_TAX_RESOLUTION=enforce. Verify Admin and a new server quote after restart. If coverage fails, pause rollout, restore the prior QA revision and prior setting under Finance review. Preserve invoices and approved history.
