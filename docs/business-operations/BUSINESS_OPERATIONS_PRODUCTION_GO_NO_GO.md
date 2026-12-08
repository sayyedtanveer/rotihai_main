# Business Operations production decision

**NO-GO for production activation.** The source can disable the restricted workflows in a production build. A production-mode run against the disposable fixture confirmed Admin visibility with restricted writes disabled. Deployment safety on the live target remains unverified and release approval is pending.

1. DBA runs the read-only inventory against the approved target and executes only the unapplied ordered scripts. Review constraints, grants, backup/restore and postflight discrepancies. Local verification used fresh synthetic databases.
2. Security validates existing Admin accounts and rotates any historical bootstrap credential. Verify distributed delivery cache purge and physical-device rollout. Configure evidence key custody, retention, legal holds and the approved scanner workflow.
3. Operations approves invitation channels, identity and FSSAI authorities, legal agreement versions, Rider policy and manual legacy exceptions. Rehearse real acceptance with permissioned operators.
4. Finance and the CA approve actual rates, legal classification, issuer, receipt, refund and deduction treatment. DBA grants only named duties and authorizes invoice series after sign-off. Provide the reviewed PDF renderer and fonts and certified IRP access where applicable.
5. Reconcile a bank statement through independent named operators and the existing posting ledger in a controlled environment. Verify native PDF and mobile role behavior on approved devices. Approve the pilot scope before any restricted write access.

Use the existing production build and process with NODE_ENV=production. Leave ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED, ROTIHAI_BUSINESS_ONBOARDING_ENABLED, ROTIHAI_BUSINESS_FINANCE_ENABLED, ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED and ROTIHAI_ADMIN_PASSWORD_RESET_ENABLED disabled. Build the applicant route only when the authorized pilot needs it. Configure the reviewed API origin, a strong JWT_SECRET, approved database settings and named accounts. The application does not bootstrap those accounts.

## Pilot configuration

| Scope | Required configuration |
| --- | --- |
| Sign-in and Admin | An approved API origin, strong JWT_SECRET, provisioned Admin accounts, Super Admin or Manager for Operations, and separate grants for the named action. |
| Onboarding | NODE_ENV development or test, ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true and ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true, and a managed 32-byte base64 ROTIHAI_ONBOARDING_EVIDENCE_KEY. Keep the applicant build flag available only for the authorized pilot. |
| Evidence and retention | Grant invite, scan, read_evidence, review, approve or retention individually in business_operations_permissions. Set ROTIHAI_ONBOARDING_RETENTION_DAYS and ROTIHAI_ONBOARDING_RETENTION_POLICY_REFERENCE only after Security and Legal approve the policy and hold procedure. |
| Finance | ROTIHAI_BUSINESS_FINANCE_ENABLED=true in the isolated pilot. Assign tax_prepare, tax_approve, invoice_prepare, invoice_issue, invoice_read, settlement_prepare, settlement_approve and payout_run_approve as needed in business_finance_permissions. |
| Invoice issue | ROTIHAI_BUSINESS_INVOICE_ISSUE_ENABLED=true plus an approved issuer, fiscal year and series in business_invoice_series_authorizations. Install the reviewed fonts and configure ROTIHAI_INVOICE_CHROMIUM for tagged Unicode output. IRP-required cases stay blocked without a certified provider integration. |
| Bank and Rider funding | Name separate maker, checker and post permissions in business_payout_permissions. When testing funded subscription Rider drops, use the existing ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED test flag and an approved funding agreement. Use the existing authoritative payout sources. |

Pilot step commands and manual migration order are in the [master SQL manifest](BUSINESS_OPERATIONS_MASTER_SQL_MANIFEST.md) and [E2E evidence](BUSINESS_OPERATIONS_E2E_RESULTS.md).

## Report index

- [Admin visibility](BUSINESS_OPERATIONS_ADMIN_VISIBLE_UI.md)
- [Security closure](BUSINESS_OPERATIONS_SECURITY_CLOSURE.md)
- [Finance gaps](BUSINESS_OPERATIONS_FINANCE_GAP_CLOSURE.md)
- [Manual SQL manifest](BUSINESS_OPERATIONS_MASTER_SQL_MANIFEST.md)
- [UX acceptance](BUSINESS_OPERATIONS_UX_ACCEPTANCE.md)
- [Workflow evidence](BUSINESS_OPERATIONS_E2E_RESULTS.md)
