# Business Operations end-to-end evidence

The HTTP test process uses the application’s normal Express route registration and real PostgreSQL. Chromium serves the built Admin app. The fixture creates unique, password-protected loopback databases and removes them after testing. Financial receipts, scanner references and bank records are synthetic test data.

## Workflow matrix

| Workflow | Status | Evidence and limits |
| --- | --- | --- |
| O0.5 Admin session and role checks | PASS | Chromium login, current Super Admin/Manager access and Viewer rejection. Direct HTTP role denial. |
| O0.5 public Chef fields and assignment privacy | PASS | The public Chef response redacts exact pickup and reflects activation and suspension. Signed Rider pickup requires the current assignment and loses access after suspension. The new offline-worker test proves that API requests cannot read a legacy cached copy. Existing-client/CDN rollout remains blocked on deployment coordination. |
| O1 Partner and O2 Rider lifecycle | PASS | Real HTTP and PostgreSQL covered drafts, invitation revocation, current agreement acceptance, blocked quarantine verification and bank mismatch, independent approval, activation and suspension. |
| O1/O2 live provider identity, document scanning and bank verification | BLOCKED | Requires approved scanner and official identity/FSSAI/bank data plus named provider access or independent approved manual procedure. |
| O1/O2 controlled retention | PASS | Protected payloads and invitations were purged for an eligible rejected fixture. Recent cases, legal holds and operators lacking the named grant were refused. |
| O3 GST dates, rules and approvals | PASS | Approved-window and paise tests, PostgreSQL overlap/locking and real HTTP maker/checker behavior. Live classification, return filing and checkout tax policy require Finance and CA approval. |
| O4 Unicode PDF | PASS | A Latin/Devanagari fixture rendered locally with installed Chrome and fonts. Poppler confirmed tagged PDF and visually readable text. Real host fonts and supported scripts need release acceptance. |
| O4 invoice draft, issuance, guest access and credit notes | PASS | Real HTTP and PostgreSQL verified concurrent duplicate preparation, per-issuer draft separation, approved numbering, guest proof, customer PDF and duplicate/excess credit protection. |
| O4 commission and debit documents | PASS | Both documents issued through real HTTP. Concurrent requests received distinct numbers within one approved series. Customer access excluded the Partner commission invoice. |
| O5 subscription Rider earnings and reconciliation | PASS | Two concurrent delivered requests posted one earning and decremented remaining drops once without changing the customer bill. The Rider statement then reconciled against synthetic independently checked bank evidence. |
| O5 Partner statements, runs and reconciliation | PASS | Real HTTP and PostgreSQL verified unique liability sources, independent statement and run review, audited replacement, refusal before a payment is recorded, and completed reconciliation with synthetic independently checked bank evidence. |
| Manual SQL package | PASS | All 21 ordered files, including Hybrid Phase 8 push receipts, ran against a disposable database initialized from the repository schema. |
| Production-mode restricted writes | PASS | The migrated disposable runtime kept the Admin browseable while rejecting onboarding and Finance writes. |
| O4 native OS file save and share | NOT TESTED | Signed-in Mobile code typechecks and the Customer suite passes. A physical Android/iOS document-save acceptance run is outstanding. Native guest needs a durable payment proof. |
| O4 live IRP and cross-issuer refund allocations | BLOCKED | Certified IRP provider and applicable registration, plus authoritative issuer-level allocations for refunds. |
| O5 live payments and provider reconciliation | BLOCKED | Requires independently reviewed actual bank evidence and Finance approval. No external money movement or reference was created. |
| O5 recovery outside supported ledgers and new deductions | BLOCKED | Requires the authoritative legacy Rider source, approved deductions, and accounting policy for paid or run-bound replacements. Existing source reversals are included. |
| O6 statutory return export | BLOCKED | Requires a Finance-approved filing schema, policy, reconciled provider data and a release acceptance case. The current GST view lists rule exceptions. |
| Earlier invoice fixture and loopback runs | FAIL, resolved | The final rerun applied all scripts and used authorized loopback resources. See the failure notes below. |
| O6 operational UI and reporting | PASS | Real browser opens the six Operations and eleven Finance views and shows available/missing schema, form validation, empty rows and persisted draft behavior. Statutory export, complete legacy/Rider liability inventory and formal usability sign-off are separate. |

## Regression evidence

- Customer Mobile TypeScript and 2,053 tests passed, Partner Mobile TypeScript and 48 tests passed, Rider Mobile TypeScript and 28 tests passed with loopback access.
- 93 selected backend tests passed with loopback fixture access. The separate two-test worker run passed, including the new privacy regression. The isolated server bundle, web TypeScript and Admin Vite build passed. Vite retained existing chunk-size and Browserslist warnings. Customer Web passed checkout address selection and GPS flow at 375 and 390 px plus the local WebView map fixture.
- Chromium used generated local operator accounts. Applicant acceptance and bank reconciliation ran on the normal APIs with synthetic evidence. The harness did not run mail delivery, real document scanning, background jobs, or bank network calls.
- The SQL suite uses both a minimal database for transaction invariants and a repository-schema export for the complete ordered package. The last full run exited zero. It submitted the invoice issuance and payout-run approval forms in Chromium, then opened Payment History against the real database. The test harness records the result separately from the contents of the target database.

## Failures encountered and corrected

The initial HTTP run reached invoice issuance before the artifact table was applied in the fixture. The completed rerun applied the revised order and passed. A duplicate historical test seed also failed the new issuer constraint and was changed to a separate order. Backend billing parity and Rider session tests initially lacked loopback permission and passed when run against their approved local fixtures. No final assertion failure remains in those runs.

## Reproduction

From the backend repository with its Node dependencies, local PostgreSQL 17 binaries and installed Chrome, build the web app into a dedicated temporary output directory. Keep both approvals and passwords local to the fixture.

```powershell
$env:VITE_API_URL='/'
$env:VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED='true'
$env:ROTIHAI_WEB_TEST_BUILD=Join-Path ([System.IO.Path]::GetTempPath()) ('rotihai-closure-' + [guid]::NewGuid())
node node_modules/vite/bin/vite.js build --outDir $env:ROTIHAI_WEB_TEST_BUILD
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --combined --http
```

The test process does not read application database configuration for the isolated runtime. It sets a fresh PostgreSQL URL and generated credentials. For deployment instructions and manual SQL see the [production decision](BUSINESS_OPERATIONS_PRODUCTION_GO_NO_GO.md) and [master SQL manifest](BUSINESS_OPERATIONS_MASTER_SQL_MANIFEST.md).
