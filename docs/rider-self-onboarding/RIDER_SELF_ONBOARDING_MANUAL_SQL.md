# Manual Rider SQL prerequisites

This change introduces no new application table or SQL migration. It uses the reviewed Business Operations sequence under `database/manual-migrations/business-operations`, especially `03_RIDER_ONBOARDING.sql`, and the existing Hybrid coverage migration `02_ALL_HYBRID_DELIVERY_SCHEMA_CHANGES.sql` under `database/manual-migrations/hybrid-delivery`. Verify the three enabled Rider activation, order dispatch and subscription dispatch guards, the `hybrid_service_pincodes` column, active Delivery Areas, an effective Rider contract and named Admin grants. Run the existing preflight and postflight under owner supervision if evaluating a release. Any SQL exercised by the automated test runs against a new disposable loopback cluster.

