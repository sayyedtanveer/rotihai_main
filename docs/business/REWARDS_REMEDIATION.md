# Referral and coupon remediation · RH-189

**Local candidate only. Hosted QA acceptance and production release are on hold.**

Backend and Web base `88582d9`, Customer base `d3c826b`. Both local worktrees use `fix/RH-189-rewards`. Changes remain uncommitted. No shared database changes, hosted writes, customer payments, credential changes, OTP changes or APK publication.

## Decisions and changes

| Area | Original problem | Local behavior and source |
|---|---|---|
| Invitation | Active flows still referenced a retired endpoint or transient registration state | `client/src/hooks/useApplyReferral.ts`, `useValidateReferralCode.ts`, `App.tsx`, Home, Profile and InviteEarn use link capture and validation. `server/routes.ts` and `server/storage.ts` use verified mobile identity and order history. The retired route remains closed. |
| Customer app | No reliable owner-bound pending code | `pendingInvite.ts`, `UserAppNavigator.tsx`, `AccountScreens.tsx`, `contentRules.ts`, `couponRules.ts`, `models.ts` and `CheckoutScreen.tsx` share, bind once, validate and restore. Device storage is scoped by account. |
| Reward settlement | Delivery alone could issue both credits | `server/storage.ts` checks buyer and inviter independently, under the existing accounting lock, against the order, billing owner and payment evidence. `server/adminRoutes.ts` records an authorized payment verification transactionally. `server/services/orderGateway.ts` schedules invalidation on refund evidence. |
| Checkout | Zero savings and whole-rupee percentage rounding | `server/billing.ts`, `server/storage.ts` and both checkout screens validate the actual basket and apply the server quote. ₹155 × 10% gives ₹15.50. Existing exclusions, tax and wallet sequencing stay in the pricing engine. |
| Visibility and dates | No safe discovery filter and ambiguous end date | `AdminCoupons.tsx`, `shared/schema.ts` and `shared/couponDates.ts` use explicit public visibility and date-only IST boundaries. Existing explicit instants are retained. |
| Capacity | Usage immediately consumed on unpaid orders | The same order transaction locks the coupon, counts holds and rechecks limits. SQL triggers follow order, failure and refund events including callbacks outside the browser. Existing checkout and wallet tables remain authoritative. |

## Eligibility and accounting

* No order or an unverified, unpaid, failed, cancelled, expired, below-minimum or fraud-blocked B order yields neither credit. Customer “I Paid” is a claim. Confirmed exact INR evidence or audited Admin verification is required for external payment. Wallet funding requires an order-bound debit and matching balance movement. A zero payable order without wallet funding does not qualify.
* Verified paid delivery by B credits B even if A has no eligible delivery, has failed or pending payment, or is at a monthly limit. A stays pending. If both qualify, issue each missing credit once. Payment-first and delivery-first paths converge. Older orders without the delivered-wallet policy retain their historical reward model.
* The first attributed checkout freezes the reward amounts, qualifying food subtotal minimum and expiry. A failed or cancelled attempt can retry with the original invitation. Eligibility is rechecked against customer history. An unresolved order can temporarily block another first-order attempt. The client cannot change a server-bound inviter.
* A needs a separate authenticated paid delivery meeting the minimum. Once eligible, outstanding rewards are evaluated by creation time and ID. Current count and gross earnings limits apply to inviter credits in the IST calendar month. Existing reconciliation retries overflow after rollover until expiry. A reversal does not create fresh monthly allowance. Displayed net earnings may differ from gross cap usage.
* If B's qualifying order is invalidated, recover dependent credits under the existing unspent-credit rules. If A's order is invalidated, look for another eligible delivery before reversing only A. The ledger is retained. The existing fraud flag, same-account and normalized-phone restrictions remain. No automatic household rejection was introduced. Suspicious-address behavior still needs a representative hosted check.
* Sharing uses `/?ref=CODE`. The QA app accepts `rotihai-customer-qa://invite?ref=CODE` or a configured Web URL delivered by the OS. Opening a Web link in a browser does not guarantee handoff after app installation. No deferred attribution provider was introduced. A guest code transfers to the next signed-in account. A different device cannot recover an unsent local code until server attribution.

## API and operational boundaries

* `POST /api/referral/validate` checks a code with an optional subtotal. `GET /api/user/referral-eligibility` can return the original pending code. History exposes a filtered first name or generic label, reason, dates, status and amounts. Mobile and Web apply no immediate wallet credit.
* `POST /api/checkout/coupons` uses the existing quote request and authentication. It excludes the submitted coupon, lists active public codes only and returns minimum, expiry, promotional exclusions, savings in paise or a rejection reason. Private coupons remain manual-entry only. Discovery cannot authorize a discount. The final quote and order transaction remain authoritative.
* Pending payment reserves capacity. Verified payment consumes it. Failure, abandonment and unpaid cancellation release it. Existing expiry processing cancels expired pending payments. A manual claim already under verification retains its hold. A released order cannot silently consume the coupon again. Review delayed receipts before retrying. Only cancelled or rejected orders with a full successful external-only refund restore capacity automatically. Partial refunds and delivered orders retain consumption. Mixed wallet and external reversals require accounting review. Coupon restoration never extends validity.
* Legacy subscription adjustments and non-billed order writers are outside the new reservation path. Check shared usage before broad rollout. There was no separate subscription rewrite. Monitor lock waits on high-volume promotions and the global referral lock. Large public catalogues require load checks because discovery evaluates offers individually.

## Migration and rollback

1. Review `database/manual-migrations/rewards/01_rewards.sql` against the target schema. Confirm order gateway, wallet, verification and receipt dependencies. Back up and check usage counters and explicit dates. Run manually only with environment authorization.
2. The migration adds nullable referral minimum, qualifying inviter order and reversal timestamp, coupon visibility, usage state and change timestamp, constraints and indexes. Nullable usage owner supports unrestricted guest coupons. Existing usage remains legacy. No new tables or historical balance rewrites.
3. Run `02_verify.sql`. Expect three enabled triggers, no broken links, and initially no public codes. Review existing coupons individually before opting them in. Deploy aligned server and clients only after verification.
4. If rollback is needed, pause new coupon checkouts and reward settlement, reconcile open holds, delayed receipts, credits and refunds before reverting writers. Preserve audit columns, ledger and history. Do not drop triggers while holds exist or roll back to writers that pay pending inviters on delivery alone.

## Hosted acceptance still required

Use isolated A and B accounts. Check existing and fresh A, link capture, restart, repeated login, same-device account change, Admin limit change and a failed first attempt. Exercise a paid delivery for B first, then A, compare wallet history before and after repeated events and cancellation. Repeat in the opposite payment sequence. Verify public and private visibility in Admin and both customer checkouts. Race the last available coupon, change the cart, remove and reapply, verify the IST boundary, compare quote, saved order and payment amounts with promotions, wallet and referral together. Test expiry, delayed verification, partial and full refund. Use approved simulated tenders only. No hosted scenario is marked passed.

## Local acceptance evidence

| Check | Final result |
|---|---|
| Backend and Web top-level Node tests | 569 passed including disposable PostgreSQL, account capture and rendered bill comparisons |
| Backend Jest | 382 passed in 14 suites against isolated fixtures |
| Two TypeScript suites using the Node runner | 9 passed |
| Customer App top-level Node tests | 2,063 passed |
| Total counted once | 3,023 passed, 0 failed, 0 skipped across the listed runs |
| TypeScript | Backend/Web and Customer no-emit checks passed |
| Build | Web and bundled API build passed. Offline Expo Android QA export passed |
| Admin | Coupon input schema, IST parsing, public default and audit evidence verified locally. No interactive hosted Admin verification |
| Disposable PostgreSQL 17 | Empty-database installation and both scripts succeeded with three triggers, zero broken links and zero public coupons. Tested migration replay separately, competing holds, verification, delayed events, cancellation, refund replay and referral credit rollback |
| APK | Prior QA download observed as Build 2 from commit 6fccd8f, older than Customer base d3c826b. No commit contains these local fixes yet. No replacement APK built or uploaded |
| Release | NO-GO for production. Local candidate ready for review before any hosted QA rollout |

The Android Hermes bundle contained the QA API origin, invitation storage key, referral validation and coupon discovery paths. The retired apply path was absent. This does not demonstrate phone installation or a successful hosted transaction.

The initial default Jest invocation failed on runner selection, ambient Multer types and obsolete Rider method signatures. Final tests used a fresh loopback database with the actual empty-database setup, ts-jest isolated compilation and separate TypeScript checking. Two node:test suites were run with tsx. Plain npm test still needs compatible test configuration and a disposable database. Test fixtures were updated for the existing business switch, menu variant and tax helper imports, active legacy Rider, checkout state and verified payment contracts. The old cross-app test compared private tax-helper shapes. The updated test asserts full Web accounting and compares only customer-visible additional amounts while retaining rendered bill checks. No tax calculations changed.

New or expanded coverage includes tests/rewards-postgres.test.cjs, rewards-web.test.cjs, referral-accounting.test.cjs, order-milestones.test.cjs, billing-sync.test.cjs and Customer customer-flows.test.cjs. Separate runs and repeats are excluded from the total. Local logs are in the parent worktree directory under rewards-all.log, rewards-jest-final.log, rewards-node.log, rewards-mobile2.log and rewards-export.log. The prior audit's 145 checks are a historical reference, not an additional count. No claim of exhaustive browser, native, external-provider or load testing is made.
