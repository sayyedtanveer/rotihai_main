# Delivery pricing verification

The pricing scenario uses a fresh local PostgreSQL cluster, synthetic Mumbai coverage and rates, the real RotiHai HTTP routes and an isolated Vite build in Chrome. Mobile quote parity uses the Customer Mobile application's actual quote request and validation adapter. The payment gateway in the test is the application's local mock provider. The live run and regression logs are under `.local-logs` at the repository root.

## Reproduction

```powershell
./node_modules/.bin/vite.cmd build --outDir .local-logs/global-pricing-web
$env:ROTIHAI_WEB_TEST_BUILD = (Resolve-Path 'client/.local-logs/global-pricing-web').Path
$env:ROTIHAI_WEB_TEST_SCREENSHOTS = Join-Path (Get-Location) '.local-logs/global-pricing-screens'
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --combined --http --global-pricing
```

The runner creates its own loopback database and fixture credentials and stops the temporary cluster when finished. The two pricing flags are enabled only in its test server. Verification of an actual release requires a separate authorized environment and approved configuration.

## Regression suites

| Suite | Result |
| --- | --- |
| TypeScript and Vite build | PASS |
| Backend billing, checkout recovery, Hybrid policies and runtime, Rider, finance, and subscription settlement regressions | PASS · 149 of 149 |
| Customer Mobile existing Node tests | PASS · 2,053 of 2,053 |
| Partner Mobile existing Node tests | PASS · 48 of 48 |
| Rider Mobile existing Node tests | PASS · 29 of 29 |

## Workflow results

| Workflow | Status | Evidence |
| --- | --- | --- |
| Delivery Areas, Global Delivery Pricing, legacy rates and Rider payouts | PASS | Chrome navigated the existing areas page and pricing views. New global slabs saved through the UI, scoped records remained accessible and the existing Rider rate remained separate. The 390 px preview loaded without horizontal overflow. |
| Approved global coverage | PASS | West, East and a new active fixture area quoted the same ₹30 at 3.00 km. A missing area or inactive pincode was rejected. A zero-pincode area displayed a warning and could not start its own preview. |
| Slab boundaries, overlaps, subtotal waiver and controls | PASS | The fixture returned ₹20 at 2.00 km, ₹30 at 2.01 and 5.00 km, and ₹45 at 5.01 km. API rejected overlapping slabs, invalid pincodes, blank coordinates and the absence of a matching slab. Subtotals of ₹100 through ₹600 still paid the applicable fee. Unauthenticated Admin access was rejected. |
| Pincode-first transition | PASS | The fixture's ₹79 West override applied before backing policy approval, after saving a draft and after scheduling a future revision. Approval of an effective global revision produced ₹30 and a new quote review. |
| Customer Web and Mobile quote | PASS | Real Web checkout in Chrome and the real Customer Mobile adapter returned matching bill paise. An authenticated wallet plus coupon quote preserved the ₹30 delivery charge while applying the intended credits. |
| Checkout replay and saved orders | PASS | Reusing the pre-cutover quote returned `PRICE_CHANGED`. An unconfirmed pin was refused. Concurrent retries returned the same order ID and PostgreSQL held one reviewed bill. A previously saved order kept its bill and totals. |
| Payment, expiry and refund | PASS | The local gateway used the saved order amount. Invalid signatures and the wrong amount were rejected. An on-time payment confirmed once, a late payment went to review, and a replayed refund produced one row. |
| Managed Hotel delivery prices and fallback | PASS | A Hotel lacking the accepted agreement was denied. Approved orders at the same distance saved ₹30 customer fees, ₹25 below-minimum Hotel compensation, ₹0 above the minimum, and an independently funded ₹47 Rider fallback where applicable. |
| Hotel settlement | PASS | A global-priced Hotel order was paid, confirmed, prepared, collected and delivered. The posting was rejected before independent payout evidence was approved. PostgreSQL recorded the ₹100 food and ₹25 delivery payment in one settlement event across replay. |
| Funded Rider fallback and order settlement | PASS | A Hotel order outside its self-delivery radius kept the ₹30 customer fee. An eligible Rider claimed, accepted, picked up and delivered it using the real Rider endpoints. The approved ₹47 payout used ₹17 of platform funding. Settlement was rejected before approval and recorded once across replay. |
| Existing GST and invoice operations | PASS | The compatibility run exercised independent effective GST approval, issuer-specific invoice issuance, customer PDF access, sequence concurrency and duplicate-source protection through HTTP and PostgreSQL. |
| Prepaid subscription and Rider payout reconciliation | PASS | The compatibility run completed a funded Rider drop through actual HTTP and PostgreSQL, preserved the prepaid customer amount, produced one earning and reconciled a synthetic posted payment. |
| Manual SQL and rollback | PASS | Executed the read-only handoff SQL against the disposable cluster. A reviewed rollback revision restored the ₹79 pincode override and retained a previously saved order's bill. |

The compatibility rehearsal ran with both pricing flags off. The Vite build used `VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true` to include the existing public application page. The rehearsal also passed the missing-schema and production-mode write guards using disposable resources. Browser evidence includes `global-coverage-390.png` and `global-web-checkout-390.png`. The live run is in `global-pricing-live.log` and the compatibility rehearsal is in `global-pricing-compat-live.log`.

## External acceptance

| Workflow | Result | Prerequisite |
| --- | --- | --- |
| Confirm the real area's production eligibility and effective customer fee | BLOCKED | Authorized read access to the target and the business-approved rate and coverage inventory. |
| Verify current production V2 and global deployment state | BLOCKED | Authorized deployment configuration or a safely issued target quote exposing the pricing version. |
| Confirm Card/UPI provider behavior outside the local fixture | BLOCKED | Approved Cashfree sandbox credentials, return/webhook configuration, and a disposable sandbox database. |
| Confirm bank reconciliation and real settlement payout | BLOCKED | Approved payout operation, verified independent checker and bank reference in an authorized environment. |
| Native device presentation and checkout review | BLOCKED | A test app build pointed at the isolated backend and a test device. The automated Mobile validation adapter is exercised separately. |
