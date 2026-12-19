# Direct Admin • test profile

Use Super Admin → Orders & Payments → RotiHai Direct. The general Orders page links to [WhatsApp orders](http://127.0.0.1:5002/admin/direct#orders). A and B here are synthetic. The local verification profile does not allow registering or changing other connections.

1. Check the worker and current test mode. Select Test as Customer to follow [the simulation](P3_CUSTOMER_SIMULATOR.md).
2. In Direct → Orders compare the short ID, hotel, total and payment. Pending requires gateway evidence. Paid means funds recorded. The separate general Payments page initially shows Pending, so select Paid to see those orders.
3. For a verified eligible order use Confirm to Chef once. Check both status fields and the correct Partner queue. A receipt alone does not mean the kitchen has accepted.
4. On a separate unreleased local test order, Mock refund reserves the full amount. The signed mock provider must supply an outcome. Check the refund badge and reconciliation before retrying. Never mark an unpaid order paid manually.
5. Restore test mode to its original state when the run ends. Never enter live provider credentials.

## Customer App login

In Features and settings, open Sign-in and registration. Keep Customer sign-in codes enabled for the approved test. WhatsApp requires the server-side rollout and approved sender. Leave Customer App · SMS fallback OFF initially. Once the SMS account and template are ready, select that switch and confirm Turn on. Reopen the screen to check its saved state and setup warnings. Customers can then request SMS after 60 seconds. Turn off closes new fallback requests. Previously issued SMS codes keep their normal validity.

Under WhatsApp Commerce → Plans & usage select a month and hotel. Check waiting, retry, stopped and uncertain counts. Review order exceptions before interpreting the preview. An empty cost field means unavailable evidence. Credits, payments and refund entries here affect the simulation only.

## Direct India QA billing

Open Direct → WhatsApp Commerce → Set as default. Only new connections inherit this plan. For existing hotels schedule it for next month. After month end, enter only the hotel share of an actual Meta statement with a unique reference. Check the amount before saving as duplicates are rejected. Partners open Earnings → WhatsApp billing to change months and inspect saved previews. Previews are not payable invoices.

## Guided hotel setup in QA

Admin opens RotiHai Direct → Onboard hotel. Choose a verified hotel or start an application. Confirm eligibility, enable a mock connection and save menu settings. Review delivery and billing manually, run the Hotel A practice order and review readiness. Draft position is tab-local. The sample never certifies another hotel. Partner opens More → WhatsApp Business. POST /api/partner/whatsapp/commerce/enroll creates a pending mock connection only for an authenticated eligible hotel in QA mock mode. Admin approval is still required. Pilot verification and QR download use the Partner web dashboard. Only Admin can resume orders. No migration or production release.
