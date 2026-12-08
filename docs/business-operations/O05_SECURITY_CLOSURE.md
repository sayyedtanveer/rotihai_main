# O0.5 critical security closure

**Status: BLOCKED for production release.** Implementation covers public kitchen projection, controlled pickup, inactive provisioning and bank-evidence posting. Read the acceptance evidence and remaining deployment gates in [test results](O1_O2_TEST_RESULTS.md) and [readiness](O1_O2_FINAL_READINESS.md).

## Home kitchen privacy

All public chef list, category detail, area, location and pincode paths use an allowlist in server/publicChefView.ts. The pincode cache stores the projected shape under a distinct key. WebSocket chef-status events contain identifiers and schedule/status fields only. Area lookup uses coarse coordinates. The distance and fee service retains exact internal calculation. The Web checkout sends its selected pin and pincode to the coverage route and still uses the existing authoritative quote for saved charges. The cart estimates use the existing pricing endpoint; historical persisted Web cart coordinates are excluded on rehydrate and persist.

GET /api/delivery/orders/:id/pickup-details requires the existing active Rider session and current order ownership. Managed pickup requires the current Hybrid assignment as well. Completed, cancelled, unassigned and foreign orders cannot reveal pickup details. The legacy kitchen lookup adapts to an authenticated active assignment for the requested chef, retaining the old Rider app route. Both responses use private no-store headers. Updated Rider Mobile uses the order-scoped route. Customer Mobile cache updates strip private chef fields. Previously distributed client or CDN caches require controlled rollout and purging. Existing clients cannot be retroactively purged by the backend.

## Operational activation

New vendors and Riders start inactive. Daily Partner opening/closing changes the existing schedule override, and Rider online/offline changes availability. Approval is separate. Supplemental SQL installs master activation and dispatch guards. New order or subscription assignment checks active Rider status under a row lock. The legacy claim and subscription claim paths also lock the affected work and verify eligibility. Existing qualified or legacy active subjects stay in their current state pending audited transition decisions. Existing parked, reassigned or in-flight work needs Operations review at cutover.

## Finance

The legacy single/bulk paid paths keep their URLs and require the super-admin role, a dedicated posting grant and an independently approved reconciliation with matching source and amount. One authorized actor submits a statement reference/digest and settled amount. A different authorized checker reconciles the actual statement and beneficiary. The app records evidence and posting state without initiating a bank transfer. Hybrid paid and subscription Rider paid actions check the same evidence in their existing transactions. Previously saved replay rules and liability engines are reused. Receipt, settlement and Finance authorization depend on an approved secure bank-statement process. Approved evidence remains immutable and is never seeded.

Customer purchase confirmation and collection are separate from payout reconciliation. Broad viewer permission was removed from several payment-setting and confirmation mutations. Existing inbound collection workflows remain subject to independent Finance sign-off.
