# Local Admin Partner and Rider approval results

The read-only check on `rotihai.public` returned zero rows in `business_onboarding_agreement_versions` for Partner or Rider, including future versions. Neither O1 nor O2 has an agreement ID or version. The onboarding permissions table contains zero grants.

## Publish reviewed terms

1. Sign in with the authorized local Manager or Super Admin account assigned the dedicated onboarding `approve` permission. The permission is separate from the account role. A designated database owner must record authorization and grant the named permission through the existing grant procedure. Ordinary review and independent approval still require their respective grants and actors.
2. In Admin, open **Business Operations → Agreements**. The direct [Agreements screen](http://localhost:5174/admin/onboarding-drafts?view=agreements) uses the normal local Admin.
3. Expand **Publish an onboarding agreement**. Select **Partner** under **Agreement type**.
4. Enter the approved **Effective date and time (local)** and paste the legally reviewed text into **Reviewed terms for version 1**. The form derives the next version for the selected type.
5. Choose **Publish agreement** and confirm. Check that it appears under **Agreement versions** with the intended effective time. An agreement becomes available to applicants at that time.
6. Repeat for **Rider** using its own reviewed terms. Hotel Hybrid Delivery has its own consent under **Delivery Management → Hotel Delivery Policies**.

If the screen says publishing requires the dedicated onboarding approval permission, the named grant is still absent for that signed-in account. The existing permissions inventory intentionally reports grants without assigning them. [Grant runbook and inventory](../../database/manual-migrations/business-operations/05_REQUIRED_SEEDS.sql)

| Workflow | Result | Evidence |
| --- | --- | --- |
| Real Kiro Admin route and auth | PASS | Chrome reached the normal route and authentication gate. The running backend served local Admin session requests. |
| Real Partner and Rider start | PASS | Both real start endpoints returned HTTP 200 on the normal database after enabling the local onboarding flags. |
| Core approval and notification schema | PASS | Both migration 17 tables and required constraints verified. Existing O1/O2 objects and Rider dispatch guards remain present. |
| Binding terms and reviewer/approver authority | BLOCKED | No agreement rows and no named grants. |
| Tests from real application through correction, notification, approval and activation | BLOCKED | Requires applicant sign-in, approved evidence and terms, and entitled people to review and activate. |
