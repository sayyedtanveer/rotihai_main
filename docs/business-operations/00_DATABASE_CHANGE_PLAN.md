# O0 database change plan

Schema review used shared/schema.ts, the Drizzle journal and manual migrations. No deployment inventory was inferred from file presence.

| Order | Minimum new work | Reuse and restrictions |
| --- | --- | --- |
| 0 | Preflight current relation names, column types, keys, grants and duplicate source references | Compare target state separately from repository SQL. Capture legacy live inventory before enforcing gates. |
| 1 | Partner/Rider case state, decisions and verification references | Attach existing chefs/delivery_personnel IDs. One open case per subject. Validate revision and append event transactionally. Keep sensitive objects in approved private storage. |
| 2 | Agreement versions/acceptance and verified beneficiary references | Link Hybrid policy versions and subscription agreement references. Do not infer verification from existing flags. |
| 3 | Tax rules, versions and calculation snapshots | Preserve orders and quote amounts. Effective dating and overlap handling require Finance-approved facts and reviewer identity. |
| 4 | Invoice and note lines with sequence and source uniqueness | Preserve original and adjustments, existing orders and payment references. Record real IRN status only when applicable. |
| 5 | Statement/payout-run references and immutable report snapshots | Link legacy payout, Hybrid and subscription events without another liability ledger. Enforce uniqueness and maker/checker. |
| 6 | Postflight and recovery | Verify grants, constraints, references and reconciliation. Disable and drain before any rollback; retain fiscal numbers, audit evidence and settlement proof. |

Use manually reviewed scripts and staged verification of public fields plus authorized fixtures. Backfill legacy provenance as unknown unless verified source evidence exists. Seed no active rate or invented verification. See [migration inventory](DATABASE_MIGRATION_INVENTORY.md).
