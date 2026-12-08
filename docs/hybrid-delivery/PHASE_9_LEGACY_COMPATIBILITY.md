# Phase 9 legacy compatibility

Historical bills, active contracts, issued payment sessions, wallets, coupons, referrals and order audit events stay on their existing paths. Phase 9 changes no default value, price, configuration or migration.

- Admin thresholds distinguish hotel routing minimum from the legacy free-delivery fee waiver field. Ordinary V2 uses the applicable configured fee.
- Unmarked orders use legacy status, payout and provider paths. A marked order keeps managed execution and its saved snapshot after enrollment is turned off.
- Home Chef eligibility remains platform-only. A restaurant without an approved matching policy stays on its existing path.
- A prepaid subscription continues to use its existing delivery entitlement. Phase 7 records a rider earning only under an approved funded agreement and never rebills the customer.
- Managed refund validation preserves old delivery-only compatibility if a historical snapshot lacks readable tender. New food refund allocation requires a saved tender basis. An unreadable or inconsistent bill must be reviewed before a later rollout.
- Customer and Partner Mobile source was unchanged. Their current local test suites provide compatibility evidence, while an isolated full stack remains blocked.

[Phase 2 settings inventory](../HYBRID_DELIVERY_PHASE_2_ADMIN_CONFIGURATION.md) · [Phase 3 cutover](PHASE_3_CUTOVER_REVIEW_ONLY.sql) · [Regression results](PHASE_10_REGRESSION_RESULTS.md)
