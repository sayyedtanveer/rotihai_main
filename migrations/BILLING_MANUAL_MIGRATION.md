# Manual billing migration — do not auto-run

The user will execute `20261115_billing_quotes.sql` manually. No application startup hook, npm task or automatic migration runner was added. Codex has not executed this script.

1. Review the SQL and back up the target database through your normal process.
2. First run it manually on staging/disposable PostgreSQL with synthetic orders. Verify quote/order creation, duplicate requests, SQL locking, wallet/bonus confirmation and receipt totals there.
3. Schedule a suitable maintenance window for production only after separate approval. Decimal type changes on orders, users, wallet_transactions and payment_verification_log can take table locks and rewrite storage. Row amounts retain their rupee values; no historical amount UPDATE is included.
4. Execute the whole SQL script in a PostgreSQL client with stop-on-error enabled. It has one BEGIN/COMMIT transaction. Do not execute only selected statements or ignore a failure.
5. Confirm checkout_quotes exists; orders has billing_snapshot, billing_quote_id, billing_idempotency_key and billing_request_hash; payment_settings has platform_fee_waiver_threshold; both order unique indexes and protect_order_bill_trigger exist; converted money columns have numeric(14,2).
6. Compare aggregate order counts and monetary sums with the pre-migration backup/staging copy. For new quoted fixtures verify snapshot bill payablePaise /100 = orders.total, and all displayed components reconcile. Test duplicate and concurrent SQL requests, not only unit fixtures.
7. Release backend first; verify POST /api/checkout/quote before releasing Web/Mobile. Updated clients deliberately stop checkout if quotes are unavailable.

The current delivery multiplier, slabs, fees and promotional percentages are not modified. The waiver column uses200 only when it did not already exist, matching the prior fallback. Existing integer rupee values are converted exactly to decimal rupees; calculations and JSON bill fields use integer paise.

Never roll decimal columns back to integer once fractional-rupee orders exist. Plan rollback from a reviewed backup/release strategy instead. Historical rows have null billing_snapshot and are not rewritten with invented bill details.

Remaining release gates: real PostgreSQL rehearsal and full browser/device acceptance; unrelated existing AdminProducts TypeScript errors must be resolved for a clean repository-wide check. Normal deployment approval remains separate from permission to edit local source.
