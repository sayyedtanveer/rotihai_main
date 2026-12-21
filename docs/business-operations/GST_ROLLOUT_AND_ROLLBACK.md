# GST rollout and rollback

1. Complete development and isolated PostgreSQL acceptance on both customer platforms. Retain fixture results separately from actual local orders.
2. Have the authorized tax owner confirm classifications, registrations, issuers, places of supply, notification references and the supply date for every rollout category. Obtain independent Finance approval in the existing workflow.
3. Review the manual SQL for official-source check history. Verify current schema and database and run preflight before applying any SQL to the approved development target.
4. Keep the existing payment gateway and order amount contract. Reconcile approved preview, quote, paid receipt, order and issued documents before allowing expansion of the pilot.
5. Coordinate approval of the complete rule set for each kitchen. The first independent approval activates enforcement for that kitchen. Enable `ROTIHAI_GST_OFFICIAL_CHECKS_ENABLED` separately when the source-check table and process are ready.

If coverage is incorrect, pause affected ordering and restore reviewed rule coverage. Never remove approvals to revert to untaxed billing. Preserve saved order amounts, approved rule history, invoices, credits and source checks. An affected in-flight cart must refresh against the active pricing contract. Preserve document access while investigating discrepancies. Any already recorded payment, invoice or refund must continue through the existing financial correction workflow.

Finance administration remains gated. Production rollout requires business and legal authorization, verified integrations, and a reviewed release decision.
