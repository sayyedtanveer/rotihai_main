# Onboarding agreement lifecycle

Partner and Rider agreements use the same draft, independent approval, publication and acceptance records. A withdrawal or return for revision preserves the closed draft and gives its author an editable copy with the same terms. Cancelled schedules remain in the published library. A later effective agreement supersedes the previous version without changing its document or acceptance history.

## In Admin

| State | Available action | Responsible Admin |
| --- | --- | --- |
| Draft | Edit, preview, submit or discard with a reason | Author with `agreements.prepare`. A Super Admin can also discard another author's draft. |
| Under review | Record approval or withdraw and revise | The checker needs `agreements.approve` and must differ from the author. The author with `agreements.prepare` or a Super Admin can withdraw the review. |
| Approved | Publish or return for revision with a reason | Publication needs `agreements.publish`. Returning the draft needs `agreements.approve`. The original author edits and resubmits. |
| Scheduled | View or cancel with a reason | Cancellation needs `agreements.publish`. It is available only before the version takes effect. |
| Effective | View or create a replacement draft | Replacement uses a fresh independent approval. |
| Superseded, schedule cancelled or schedule replaced | View preserved terms, timeline and acceptance history | Individual acceptance records require `onboarding.read_evidence`. An Admin with preparation access can start a replacement draft. |

Scheduled times use Asia/Kolkata. A new scheduled version must follow the latest uncancelled publication for that audience. To publish earlier, cancel the conflicting future schedule first. Exact timestamps from previous publications remain reserved. An immediate publication can replace future schedules when the author names those schedules during preparation and an independent reviewer approves them. A schedule change or expiry during review requires a new review. Use **Revise effective time & resubmit** to retain the terms while changing the date.

In-progress applicants receive the latest effective version. Existing active and suspended accounts retain the exact agreement they accepted. Each acceptance keeps its original terms fingerprint, version and applicant linkage. Emergency suspension requires an approved legal and operational policy for who can activate it, how applicants are notified and how service resumes.

## Apply to the authorized local dev database

1. Open the SQL editor for the local `rotihai` connection. Run the read-only checks below. Confirm `public` is the intended schema, workflow and schedule are installed, and lifecycle is absent. The legacy Rider row should match its reviewed snapshot.
2. Review and run the entire [21_ONBOARDING_AGREEMENT_LIFECYCLE.sql](../../database/manual-migrations/business-operations/21_ONBOARDING_AGREEMENT_LIFECYCLE.sql) as the local schema owner. It adds the audit table and database guards in one transaction. Existing agreements, drafts and acceptances need no data migration.
3. Run the first query again. Confirm `lifecycle_installed` is true and rerun the Rider query to compare its ID, effective time, SHA-256 and acceptance count with preflight.
4. Restart the **local dev API** from `dev` and refresh the local Kiro Admin client from that build. Keep the established pilot settings and named permissions. Restart all local processes serving Admin or applicant onboarding before using cancellation so each process excludes cancelled schedules from effective agreement reads.
5. Open **Business Operations → Agreements → Rider → Version 1 → View agreement**. If its status is **Scheduled** and your account has publication authority, select **Cancel scheduled publication**, enter a reason and choose **Confirm cancellation**. The version stays in the library with its cancellation timeline. To reschedule, choose **Create replacement draft**, select a new time, and send it for fresh independent approval and publication. Once an agreement is effective, use a replacement version.

```sql
BEGIN READ ONLY;

SELECT current_database() AS database_name, current_schema() AS schema_name,
       to_regclass('public.business_onboarding_agreement_drafts') IS NOT NULL AS workflow_installed,
       EXISTS (
         SELECT 1 FROM pg_attribute
         WHERE attrelid = to_regclass('public.business_onboarding_agreement_drafts')
           AND attname = 'superseded_scheduled_ids' AND NOT attisdropped
       ) AS schedule_installed,
       to_regclass('public.business_onboarding_agreement_lifecycle_events') IS NOT NULL AS lifecycle_installed;

SELECT v.id, v.kind, v.version, v.effective_from AT TIME ZONE 'Asia/Kolkata' AS effective_ist,
       v.content_digest AS sha256,
       (SELECT count(*) FROM public.business_onboarding_acceptances a WHERE a.agreement_id = v.id) AS acceptances
FROM public.business_onboarding_agreement_versions v
WHERE v.id = 'dfc60cbe-9a1f-4300-9799-fc478bfbd82e' AND v.kind = 'rider';

COMMIT;
```

If an application rollback is required after cancelling a version, retain migration 21 and its audit records. Keep the agreement read path that excludes cancelled schedules in service. Older code can display a cancelled schedule and PostgreSQL will reject an attempt to accept it. Reverting an incorrect cancellation means creating a separately approved version.

## Reproduce the disposable regression suite

```powershell
$env:VITE_API_URL = '/'
$env:VITE_ROTIHAI_BUSINESS_ONBOARDING_ENABLED = 'true'
$fixtureWebBuild = Join-Path (Get-Location).Path '.local/agreement-lifecycle-web'
node node_modules/vite/bin/vite.js build --outDir $fixtureWebBuild
$env:ROTIHAI_WEB_TEST_BUILD = $fixtureWebBuild
node tests/business-operations-postgres.mjs 'C:/Program Files/PostgreSQL/17/bin' --agreement-lifecycle
```

The harness uses installed Google Chrome and starts its own loopback cluster and uses synthetic accounts. It runs real Admin and applicant HTTP endpoints against that cluster, then exercises the Admin flow in Chromium at a 390 px viewport.
