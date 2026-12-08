# GST regression and acceptance evidence

Checks use the development worktrees and a disposable loopback PostgreSQL cluster for financial writes. The local business database was inspected read-only. All fixture payment and refund events are simulated within the isolated backend.

## Backend and contract

| Workflow | Result | Evidence |
| --- | --- | --- |
| Existing billing, wallet and payment regression | PASS | 66 passed, zero failed. Includes HTTP quote parity, wallet concurrency, delivery fee cutover, quote expiry, idempotency and persisted historical prices. |
| PostgreSQL migration rehearsal and real approved-rule selection | PASS | The isolated cluster accepted the ordered manual SQL. A missing tax mapping returned 409. A Finance viewer and the preparer could not approve their own rule. |
| Mixed covered supplies and Admin Bill Preview | PASS | Fixture food and delivery added ₹6.00 of GST. The packaged product included ₹2.38 in its price. Checkout and Admin preview both returned ₹176.00 payable with the same tax snapshot. |
| Persisted order and payment session | PASS | The order retained the exact quote and tax snapshot. The test payment session used ₹176.00 and its signed simulated webhook confirmed the receipt. |
| Independent invoice issuance and document access | PASS | The preparer was denied issuance. The independent checker issued the ₹176.00 invoice containing ₹8.38 GST. The customer downloaded the PDF. The anonymous request returned 404. |
| Refund and linked credit note | PASS | A simulated ₹10.00 partial refund posted through the webhook. The authorized workflow issued a linked ₹10.00 credit note. |
| Production GST classifications and legal approval | BLOCKED | The current local GST registry had no approved rules. Finance must review and independently approve the actual issuer, classification, applicable rule and date for each enabled supply. |

## Customer Web

| Workflow | Result | Evidence |
| --- | --- | --- |
| API contract and existing bill rendering | PASS | The billing suite covered the Web HTTP quote and saved bill presentation. |
| Live browser Order Details, Tax Invoice and Refund | PASS | Chrome at 390 px showed the accurate pending-invoice state, then the compact card with the issued invoice, linked credit note and ₹10.00 partial refund. Both buttons downloaded a PDF. A second confirmed refund raised the total to ₹176.00 with one issued credit note still available. |
| Polished browser Cart and Checkout billing | PASS | Desktop Chrome displayed ₹176.00 in the polished Checkout after address validation. The live Cart matched it with the disclosure open or closed and fit at desktop and 360 px widths. |
| Payment confirmation reached from a browser-submitted order | BLOCKED | The fresh synthetic sign-in attempt for the extra browser submission returned HTTP 429. The independent checkout-to-invoice test used the real order API and signed mock provider events. |

## Customer Android

| Workflow | Result | Evidence |
| --- | --- | --- |
| Physical device and development bundle launch | PASS | USB debugging identified the OnePlus AC2001. Android launched the Customer development activity and rendered the app’s delivery PIN screen. |
| Fixture PIN and legitimate OTP sign-in | PASS | The physical app signed in through the fixture-only OTP API and displayed the synthetic area and PIN in TEST MODE. See the Android QA screenshot. |
| Live Cart and Checkout billing | PASS | The OnePlus handset showed the remodeled card in Cart and Checkout, with the same quoted ₹176.00. Expanding the Cart showed ₹2.38 included, ₹6.00 additional and ₹8.38 total GST. |
| Android order submission and saved Order Details | PASS | The physical app submitted a synthetic order, which remained awaiting payment. Separately, the Orders tab opened the delivered fixture order and displayed the immutable ₹176.00 bill. No external payment app was used. |
| Android payment confirmation, issued invoice and partial refund | PASS | The physical OnePlus opened the delivered ₹176.00 test order with confirmed payment and a ₹10.00 refund. Bill & Invoice showed the issued invoice and credit note actions. The compact card was verified on the physical OnePlus against the earlier compatible API response. Download invoice and Download credit note saved new 34,023-byte and 34,642-byte files through Android. Both have the PDF signature. See the [Android Bill & Invoice screenshot](../../.local/gst-billing-evidence/customer-android-bill-invoice.png). |

## Bill Card presentation coverage

The focused suite passed 19 tests. It covered customer document access, current and historical refunds, archived invoice presentation, the compact tax disclosure, zero GST, entirely included GST, entirely additional GST, mixed GST, discounts, delivery, platform GST and packaging. The mixed case used the running isolated API in desktop Chrome and on the physical Android handset. The Cart drawer fits at desktop and 360 px widths with the disclosure open or closed.

| Screen | QA evidence |
| --- | --- |
| Desktop Web Cart and Checkout | [Collapsed](../../.local/gst-billing-evidence/customer-web-polished-collapsed.png), [expanded](../../.local/gst-billing-evidence/customer-web-polished-expanded.png), [Checkout](../../.local/gst-billing-evidence/customer-web-gst-checkout.png) |
| Android Cart and Checkout | [Collapsed](../../.local/gst-billing-evidence/customer-android-polished-collapsed.png), [expanded](../../.local/gst-billing-evidence/customer-android-polished-expanded.png), [Checkout](../../.local/gst-billing-evidence/customer-android-polished-checkout.png). The Checkout accessibility hierarchy also confirmed that collapsing hides the detailed rows and leaves ₹176.00 payable. |
| Existing saved-order and tax-document checks | [Web tax documents and refund](../../.local/gst-billing-evidence/customer-web-gst-order.png), [Android saved bill](../../.local/gst-billing-evidence/customer-android-gst-order.png) |

## Customer Bill & Invoice acceptance

| Scenario | Web | Physical Android | Evidence |
| --- | --- | --- | --- |
| Normal order with no refund or issued invoice | PASS | Not exercised | Chrome displayed **Invoice not yet available** with no refund or download action. [Web pending invoice](../../.local/gst-billing-evidence/customer-web-invoice-not-issued.png) |
| Issued invoice and partial refund with a credit note | PASS | PASS | Both clients showed ₹10.00 refunded and saved the two issued PDFs. [Web partial refund](../../.local/gst-billing-evidence/customer-web-bill-invoice.png), [Android](../../.local/gst-billing-evidence/customer-android-bill-invoice.png) |
| Full refund with no additional issued credit note | PASS | Not exercised | The signed mock refund brought the confirmed ledger to ₹176.00. Chrome showed one credit note action for the earlier issued document. [Web full refund](../../.local/gst-billing-evidence/customer-web-invoice-full-refund.png) |
| Synthetic document isolation | PASS | PASS for visible test labeling | The Chrome run exercised the current API. It returned 404 for unauthorized requests to the list and PDF. Android showed the synthetic fixture in the development app’s TEST MODE banner using the compatible response. |
| Historical order and archived invoice | PASS in focused regression | Not exercised | The focused suite rendered archived documents, preserved a historical refund amount and checked that legal fields stay inside the document. |

The Chrome acceptance run used the built-in renderer for supported synthetic text after the local Chromium renderer returned HTTP 409 during prior runs. The runner log records the completed API and browser checks. [Chrome acceptance log](../../.local/gst-order-document-web-acceptance.log)

## Partner Web and Android

The existing earnings screens were audited. Commission invoice summaries use the scoped Partner API. Partner Web provides authorized PDF download. The Android Earnings screen points to Partner Web for PDFs. Development sources for the backend, Customer Android and Partner Android passed TypeScript checks. A commissioned test invoice and visual Partner sessions are needed to accept these views.

The broad regression excludes legal sign-off, real provider transactions, filing, actual Hotel self-delivery tax policy, subscription prepayments, interstate scenarios, every rate boundary, source unavailability, and all platform acceptance screens unless each row above records a completed run.
