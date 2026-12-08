# Hybrid Delivery final go/no-go

**Synthetic staging workflow · verified for the commercial and operational core. Live pilot · NO-GO.** The release environment still blocks new managed enrollment. Partner agreement acceptance passed on a physical Samsung debug build. Release-device checks across Customer and Rider, actual commercial approval and Finance/Operations pilot authorization remain required. The staging deployment and target schema still need their normal review. See the exact verifications and evidence boundaries in the [H7 test report](H7_HYBRID_E2E_TEST_RESULTS.md).

## Configure one Hotel

1. On an authorized staging database, verify the existing Hybrid and O1 schema and manually apply the reviewed H1 SQL if missing. [Manual SQL](HYBRID_DELIVERY_MANUAL_SQL_CHANGES.md).
2. Use **Settings & Config → Delivery Settings → Settings** to verify the positive customer slab and approve the Restaurant business-type policy. Only Restaurant supports Hotel self-delivery. Home Chef remains Platform Only.
3. Use **Delivery Settings → Payouts** to verify the independent Rider rate and publish the Hotel below-minimum compensation and Rider funding policies. Enter the genuine commercial and funding references. The current above-minimum Hotel extra is ₹0.
4. Use **People & Operations → Chefs → Edit Chef → Hotel delivery policy**. Verify coverage and radius, choose Hybrid, set the agreed minimum and confirmation window, select the approved Hotel payout policy and configure authorized fallback limits. A Super Admin sets **Version status → Approved** and its effective date. Review the revision in **Effective Hotel delivery**.
5. Confirm O1 Partner approval where applicable. In **Effective Hotel delivery**, enter the approved settlement terms and a publication reason. Publish the agreement linked to the effective policy and dependencies. Handle platform limitations in the legal terms and verify dates. Have the Partner review and accept from the Web **Profile → My Delivery Agreement** or Mobile **More → Delivery agreement**.
6. In the same Admin panel, confirm delivery capability and coverage. Record **Approve delivery readiness** with evidence and reason. The Partner then chooses **Resume self-delivery**. Inspect acceptance, actual effective agreement, readiness, availability, and outstanding blockers.
7. In staging, test food at ₹180, ₹200 and ₹220 for a ₹200 minimum. Confirm the customer rate from the server quote, distinct Hotel and Rider liabilities, and completion evidence. Test pause, suspension, unclaimed Rider escalation, a competing claim and a new agreement revision. Retain receipts and reconciliation against the signed terms, with no real payout during testing.

## Flags and production review

- `ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED` enables configuration and agreement operations. Viewer/Manager roles retain their existing policy permissions and Super Admin approves delivery terms and readiness.
- `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED` selects V2 for ordinary quotes. Billing and Finance can review an independent V2 pilot before Hybrid enrollment.
- `ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED` and `ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED` gate Hybrid enrollment with V2 and actual schema guards. The existing resolver permits only nonproduction development/test environments. Leave these safeguards in place.
- A separately authorized production change should require explicit opt-in for eligible vendors and environments, an allowlisted first cohort, verified schema and authoritative consent/readiness checks, supervised V2 and GST rollout, approved app builds and notification tests, operational ownership and rollback rehearsal. Binding checkout and assignment to frozen quote data remains mandatory.
- For an approved rollback, stop new enrollments and use the established revision-safe actions for existing work. Keep all agreements, receipts, event logs and balances. Keep a supervised drain in the reviewed environment until in-flight deliveries and liabilities reconcile, then disable it as approved.

## Implementation reports

- [H1 · Partner consent](H1_HYBRID_PARTNER_CONSENT_IMPLEMENTATION.md)
- [H2 · Hotel delivery readiness](H2_HOTEL_DELIVERY_READINESS.md)
- [H3 · Suspension and in-flight safety](H3_SUSPENSION_AND_INFLIGHT_SAFETY.md)
- [H4 · Partner Web and Mobile](H4_PARTNER_WEB_MOBILE_UX.md)
- [H5 · Admin effective policy](H5_ADMIN_EFFECTIVE_CONFIGURATION.md)
- [H6 · Delivery Fee V2](H6_DELIVERY_FEE_V2_READINESS.md)
- [H7 · Verification results](H7_HYBRID_E2E_TEST_RESULTS.md)
- [Manual SQL changes](HYBRID_DELIVERY_MANUAL_SQL_CHANGES.md)

## Remaining approvals

- **Commercial** · Review each Hotel’s actual signed terms, funding sponsor, payout limits and settlement reference and designate the Admin readiness approver.
- **Finance** · Reconcile V2 slabs and representative inclusive/exclusive GST invoices with actual approved issuer/classification and saved amounts. Confirm prepaid subscription treatment.
- **Operations** · Confirm approved test Customer, Partner and Rider accounts, physical devices and native release API configuration. Verify the authenticated release mobile workflow across apps, including route switching, push, pickup and support escalation. Secure review of the production gate change and canary before approving any pilot.
- **Database and release** · Verify the target installation with read-only preflight before any manual deployment of the SQL. Existing development and production databases and feature flags were untouched.
