# Partner and Rider onboarding agreements

Local evidence collected 6 December 2026 IST on `dev`, using the normal Kiro Admin and local PostgreSQL 17.5 at `rotihai.public`.

## Existing

- The published versions table stores the complete terms, agreement kind, version, SHA-256, effective time, and original Admin attribution. The existing acceptance table links each record to the published agreement, exact digest, verified application invitation, and submitted identity revision. Both tables have append-only triggers.
- Partner Version 1 (`6f8244a5-75b6-49f9-a349-72da1d848b00`) remains effective from 6 December 2026 at 3:18 pm IST. Its terms are labeled for local QA. It has zero acceptances. There was no published Rider agreement and no Partner or Rider onboarding case at the final database read.
- The Partner app hands off into the shared web application. The Rider dev app opens the same application with `kind=rider` using `EXPO_PUBLIC_RIDER_ONBOARDING_WEB_URL`. Hotel Hybrid Delivery has its own publication and acceptance workflow.

## Implemented

- **Draft** allows the author to save, edit, and preview the complete terms and proposed effective time. **Under review** freezes the submitted text and date. **Approved** records the independent approver, timestamp, and reference for an existing approval. **Published** schedules the next immutable version. **Effective** identifies the current terms for that audience. The library retains **Superseded** versions.
- The Admin document view shows the stored terms, version, publisher, effective date, hash verification, and recorded workflow history. It offers a printable view and text download. Partner Version 1 predates the staged process, so the display uses its existing publisher attribution. The original row contains no independent review or publication timestamps.
- Only authorized Admins with onboarding evidence access can open applicant-level acceptance history. The view shows the applicant's recorded name, case, identity revision, version, and acceptance time. The exact agreement ID and SHA-256 are returned by the API. The history omits contact details, identity contents, bank details and invitation tokens.
- Partner and Rider applicants read the effective document, affirm the specific version, and submit through the application API. The app displays the saved acceptance time and a Continue action. The API verifies the applicant session, case, current identity revision, agreement ID and digest. A changed version or identity revision requires a fresh confirmation. The unique key makes a retry of the same successful acceptance idempotent.
- **Re-acceptance policy.** From its effective time, a new version applies to open applications through activation. An applicant whose case is submitted, under review, or approved and awaiting activation may update the agreement acceptance while their other fields remain subject to the existing review controls. Activated accounts retain the version they accepted. Suspended accounts can read a recorded acceptance.
- **Permissions.** Managed roles use `agreements.view`, `agreements.prepare`, `agreements.approve`, and `agreements.publish` for the corresponding stages. `onboarding.read_evidence` is required for individual acceptance history. Legacy unmanaged Admins use existing named `review` for preparation, `approve` for approval and publication, and `read_evidence` for history. The Super Admin retains existing privileged access, including the requirement for a different Admin to approve an author's draft. Application review, scanning and activation still use their dedicated onboarding permissions.

## Permission warning investigation

The older API contract exposed the legacy `approve` grant while a newer screen looked for `publish`. The live signed-in browser also had newer frontend code while the loopback QA backend returned HTTP 404 for the workflow route. The identified QA API was reloaded with the current code using its existing local acceptance profile. The same signed-in screen then showed the precise migration prerequisite and opened the real Partner Version 1 document. There were no role or grant changes.

## Test evidence

| Workflow | Result | Evidence |
| --- | --- | --- |
| Existing Partner agreement is preserved | PASS | PostgreSQL read-only check confirmed the same ID, effective time, SHA-256 and zero acceptance records. Both original immutability triggers were enabled. |
| Super Admin library and Partner Version 1 document | PASS | Signed-in Chrome at `localhost:5174/admin/onboarding-drafts?view=agreements` opened the stored terms and showed the recorded publisher, effective time, integrity verification and legacy history. |
| Printable view and download | PASS | Print opened a separate document with the full terms and a Print / Save as PDF button. Chrome marked `rotihai-partner-agreement-v1.txt` downloaded. A physical print and PDF file save were outside the check. |
| Acceptance history and Rider library | PASS | The authorized UI showed empty acceptance history for Partner v1 and no published Rider versions. A populated history remains part of the first real applicant test. |
| Requests without sessions | PASS | The workflow, published document, history and draft routes returned HTTP 401. Valid-shaped Partner and Rider acceptance requests without a session returned HTTP 401. |
| Static checks and route permissions | PASS | TypeScript, the Vite build and the focused authorization and security tests passed. |
| Save, submit, approve and publish in Kiro | BLOCKED | Migration 18 requires manual execution. A second authorized Admin must verify the specific terms and record a real approval reference. Rider also needs approved QA terms. |
| Duplicate or concurrent draft edits, approvals and publication | BLOCKED | Requires migration 18 and explicitly authorized local QA drafts, including separate authorized Admin sessions. |
| Partner and Rider application acceptance, retry and history with real records | BLOCKED | Local PostgreSQL had no applicant cases. Complete the authorized local registration or invitation flow with a verified tester, using Partner v1 or the approved effective Rider version as applicable. |
| USB handset and re-acceptance across effective versions | BLOCKED | ADB returned no attached devices. Reconnect and authorize USB debugging, use the approved QA Partner and Rider app profiles, and publish a later approved QA version to exercise re-acceptance. The tester personally accepts each version. |

## Manual local deployment and QA

1. In pgAdmin Query Tool, connect to the local PostgreSQL database `rotihai`. Run this read-only query before and after the migration. Before installation, expect `workflow_installed` and `publication_guard` to be `false`. After installation both should be `true` and the original version ID should still appear.

   ```sql
   BEGIN READ ONLY;

   SELECT current_database() AS database_name,
          current_schema() AS active_schema,
          inet_server_addr() AS server_address,
          inet_server_port() AS server_port,
          to_regclass('public.business_onboarding_agreement_drafts') IS NOT NULL AS workflow_installed,
          EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgrelid = 'public.business_onboarding_agreement_versions'::regclass
              AND tgname = 'business_agreement_publication_guard'
              AND tgenabled <> 'D'
          ) AS publication_guard;

   SELECT v.id, v.kind, v.version, v.effective_from, count(a.agreement_id) AS acceptance_records
   FROM public.business_onboarding_agreement_versions v
   LEFT JOIN public.business_onboarding_acceptances a ON a.agreement_id = v.id
   WHERE v.kind IN ('partner', 'rider')
   GROUP BY v.id
   ORDER BY v.kind, v.version;

   COMMIT;
   ```

2. Verify the loopback address and port 5432. In the same query tool, open the complete [18_ONBOARDING_AGREEMENT_WORKFLOW.sql](../../database/manual-migrations/business-operations/18_ONBOARDING_AGREEMENT_WORKFLOW.sql) and execute the file once after review. It installs the workflow table and guards in a transaction. Run the read-only query again and check the results.
3. Use the current local QA API and Vite build. Refresh **Business Operations → Agreements**. With preparation access, select **Rider → Create Rider draft** for the first Rider version, or **Partner → Create Partner draft** only when a separate Partner version is authorized. Use the exact terms for the chosen audience. The effective date must be later than the publish action and the most recent published effective date. Preview, save, then submit the draft for review.
4. Have a different authorized Admin open **Preview and review** and verify the full terms against the approval record. They record the real approval reference. An authorized publisher then opens the approved draft and selects **Publish agreement**. The version shows **Published** until the effective time. An Admin who needs revised text or a new effective date after submitting creates a new draft for review.
5. Have the authorized tester open the Partner or Rider app, use the normal application entry point, and complete the legal identity step in the approved local QA flow. At the Agreement step they read the full terms, check the box, and select **Accept and continue**. In Kiro, open that exact version and verify its acceptance history. Preserve the records.
6. For the remaining QA matrix, verify that the author cannot approve their own draft, publishing before approval is rejected, two updates to one revision cannot both succeed, retrying a publish creates one version, and duplicate agreement acceptance creates one record for the same case, version and identity revision. With a newer approved version, verify that open applications request the newer acceptance once it takes effect and that an active account still shows its accepted history.

No migration, grant change, publication, approval, or acceptance was performed during this implementation and verification. The local QA service was reloaded. Existing application data was preserved.
