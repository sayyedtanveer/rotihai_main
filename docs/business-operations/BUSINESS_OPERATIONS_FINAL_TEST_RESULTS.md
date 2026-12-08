# Business Operations final test results

Production and existing development databases were excluded. Browser/transport fixtures use loopback. PostgreSQL verification uses a new password-protected cluster and synthetic records. Registry, invoice numbering and statement constraints use real PostgreSQL, independent of browser interception.

## Local results

| Check | Result |
| --- | --- |
| Backend and Finance | 118 selected tests passed, including redaction, onboarding, GST, invoices and Hybrid liability regressions. The final focused run passed 18, including one new customer invoice ownership case. |
| Admin TypeScript and builds | TypeScript, Vite production build and local server bundling passed. Vite emitted existing Browserslist, PostCSS and chunking warnings. |
| Admin browser | Passed at 390 px. Verified six Business Operations views, inactive Rider draft submission, unavailable schema and live response counts. Finance covered the blocked issuance state, payout-run form and refresh. API responses for these browser tests were synthetic. |
| Customer Web | Passed checkout address/pin flows at 375 and 390 px and the mobile WebView map fixture. |
| Customer Mobile | TypeScript and 105 selected tests passed. |
| Partner Mobile | TypeScript and 48 tests passed. |
| Rider Mobile | TypeScript and 28 tests passed. |
| Disposable PostgreSQL | The combined 17-file Hybrid, Phase 8 receipts and Business Operations order passed on a schema exported from the repository. Separate transaction checks covered active legacy rows, inactive defaults, duplicate draft races, concurrent revocation and dispatch, independent approvals, GST overlap prevention, invoice sequence/immutability and frozen settlement sources passed. Actual onboarding and Finance handlers exercised invitation, quarantine, bank mismatch, agreement acceptance, scoped issuance, replay and payout-run membership. |
| PDF | Poppler rendered a synthetic three-page customer invoice. All pages were visually inspected, including pagination, supplier/recipient, item values, GST and totals. |

## Test failures and limits

The initial scratch-cluster initialization timed out. The next run passed the database assertions and failed during Windows folder cleanup. The fixture now skips initial disk synchronization and retries cleanup after PostgreSQL exits.

The whole working tree whitespace check identified existing diffs in AdminChefs and routes. No external provider, authorized live bank evidence, physical device, IRP or tax treatment was verified. Those are release gates.
