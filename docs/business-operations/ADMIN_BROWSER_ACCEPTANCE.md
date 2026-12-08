# Admin browser acceptance

Tests use an isolated Vite build, real Express endpoints and Chrome. The PostgreSQL harness creates its own temporary loopback cluster with generated credentials. The missing-schema and production-mode cases use separate fixture execution and exercise the actual guards. KYC, legal terms, scan results and banking records are synthetic.

```powershell
$env:VITE_API_URL='/'
$env:VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED='true'
$env:ROTIHAI_WEB_TEST_BUILD=Join-Path (Get-Location) '.local-logs/ops-ux-web'
$env:ROTIHAI_WEB_TEST_SCREENSHOTS=Join-Path (Get-Location) '.local-logs/ops-ux-screens'
node node_modules/vite/bin/vite.js build --outDir $env:ROTIHAI_WEB_TEST_BUILD --emptyOutDir
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --combined --http
```

The key paths and expected navigation are described in [Business Operations UX redesign](BUSINESS_OPERATIONS_UX_REDESIGN.md). The live harness is [business-operations-live.cjs](../../tests/business-operations-live.cjs); the API-intercepted browser harness is [business-operations-browser.cjs](../../tests/business-operations-browser.cjs). Use the workflow matrix in [final status](BUSINESS_OPERATIONS_FINAL_UX_STATUS.md) for the observed outcomes. The logs and screenshots under `.local-logs` contain fixture-only evidence.

## Executed acceptance

- Chrome and real HTTP at 390 px verified missing schema, all seven Business Operations views, new inactive Partner and Rider creation, reload and resume, and the applicant’s document upload. The live harness verified duplicate and unauthorized requests, approval separation, activation status, Rider availability and reviewed retention. [Overview](../../.local-logs/ops-ux-screens/admin-operations-overview-390.png) · [Applicant](../../.local-logs/ops-ux-screens/partner-applicant-390.png)
- Chrome and real HTTP verified Hotel agreement acceptance in Partner Web and the Admin financial preview at 1280 px. An unsigned Hotel failed the readiness action, and a suspended Hotel became unavailable. [Hotel agreement and financial preview](../../.local-logs/ops-ux-screens/admin-hotel-terms-and-preview-1280.png)
- Real HTTP covered tax, invoices, statements, payouts and synthetic reconciliation, with all eleven Finance views and the verified production-mode write guard on the disposable cluster. [Finance status](../../.local-logs/ops-ux-screens/admin-payment-history-1280.png) · [Live test log](../../.local-logs/ops-ux-live.log)
- Chrome with intercepted API data verified managed Rider offer, claim, milestones and completed payout. The Rider app’s loopback regression suite passed 29 cases. Partner Mobile’s operations suite passed 10 cases. [Rider browser log](../../.local-logs/ops-ux-rider-browser.log)
- The final build’s 390 px smoke test rendered both Partner delivery choices and withheld self-delivery when the intercepted order response indicated missing consent. [Partner and Admin smoke log](../../.local-logs/ops-ux-browser.log)
