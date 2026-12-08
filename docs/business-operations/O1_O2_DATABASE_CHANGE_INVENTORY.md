# O1/O2 database change inventory

**Status: PASS on the synthetic PostgreSQL target. Production preflight and rollout remain BLOCKED.** These scripts are manually executable and are not part of startup or the Drizzle migration journal.

| File | Objects and purpose |
| --- | --- |
| 00_PREFLIGHT.sql | Read-only inventory of live/table metadata and prior payout references. |
| 01_SECURITY_AND_PRIVACY_SCHEMA.sql | Adds business_payout_permissions, business_payout_evidence and immutable evidence trigger, scoped Finance reference index and business_operations_permissions. |
| 02_PARTNER_ONBOARDING.sql | Reuses/initializes previous draft case and event tables. Extends cases with approval state/actor/time and chefs with the onboarding-required marker. Adds invite, encrypted revision, private evidence, review, agreement, acceptance and audit tables. Adds unique open-case and revision constraints, identity acceptance link, scope indexes and append-only triggers. |
| 03_RIDER_ONBOARDING.sql | Adds Rider onboarding-required marker and inactive defaults. Installs guard triggers for active master updates and new order/subscription assignments. |
| 04_BACKFILL_AND_LEGACY_TRANSITION.sql | Lists legacy records for review. Makes no row changes and grants no verification. |
| 05_REQUIRED_SEEDS.sql | Inventories role grants. Seeds no live tax, bank, agreement or activation configuration. |
| 06_POSTFLIGHT.sql | Reports trigger inventory, active-but-unapproved subjects, evidence conflicts and installed columns. |
| 07_RECOVERY_GUIDE.md | Ordered review, permission deployment, recovery and legacy migration instructions. |

Apply the sequence only to an authorized target after review. Test both fresh setup and any target with the prior draft-only schema installed. Preserve existing Hybrid migrations and payout/liability sources. SQL testing on a synthetic schema does not identify all deployment-specific grants or existing data exceptions.
