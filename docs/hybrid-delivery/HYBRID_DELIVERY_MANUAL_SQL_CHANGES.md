# Hybrid Delivery manual SQL for H1–H7

The new reviewed script is [09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql](../../database/manual-migrations/hybrid-delivery/09_HYBRID_PARTNER_CONSENT_AND_READINESS.sql).

1. Verify the target identity and use the [Hybrid migration execution guide](../../database/manual-migrations/hybrid-delivery/08_MIGRATION_EXECUTION_GUIDE.md) to inventory the existing Hybrid schema. Confirm the applicable O1 Partner migration and its prerequisites in the [Business Operations package](../../database/manual-migrations/business-operations/).
2. In a new staging backup or authorized disposable database, apply the reviewed missing prerequisites in their documented order. The H1 script checks for the existing Hybrid policy table, O1 agreement/acceptance tables and Partner onboarding coverage. It runs in one transaction. Execute it once per target. No business records are seeded by the script.
3. Check that O1 agreement versions now permit `hybrid_delivery` with the dedicated restaurant scope, exact policy reference, structured terms and policy digest. Check that `hybrid_delivery_partner_events` has its two indexes and the append-only/scope guard. New signatures, readiness and availability are captured by the authenticated APIs. Existing generic agreements and historical records retain their original scope.
4. Run the Hybrid postflight and the H7 scenarios on staging. Review the exact installed version, effective eligibility and persisted audit events. Never backfill delivery consent from a generic onboarding record.
5. If the application must roll back, turn configuration off as authorized and keep agreement and event evidence in place. Drain managed orders using reviewed operational actions. A schema downgrade that removes commercial or acceptance evidence needs independent legal/operations approval and a documented retention plan.

The SQL was executed only on disposable PostgreSQL 17.5 after installing the repository base schema, the existing consolidated Hybrid migration and O1 prerequisites. Application startup does not apply it.
