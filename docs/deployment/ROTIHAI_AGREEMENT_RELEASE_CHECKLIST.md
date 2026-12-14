# Agreement release checklist

## Hosted QA

- Keep `NODE_ENV=production`, the approved Supabase QA database, verified TLS,
  the QA marker and QA-only JWT and CORS settings. Keep live providers off.
- Set `ROTIHAI_QA_AGREEMENT_WRITES_ENABLED=true` on Render QA and redeploy.
  No Vercel flag or evidence encryption key is needed for agreement authoring.
  Applicant onboarding and evidence routes are not enabled by this flag.
- To opt in to the hosted application pilot separately, set
  `ROTIHAI_QA_ONBOARDING_WRITES_ENABLED=true`,
  `ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED=true`, and
  `ROTIHAI_BUSINESS_ONBOARDING_ENABLED=true`. Configure a dedicated 32-byte
  Base64 `ROTIHAI_ONBOARDING_EVIDENCE_KEY` as a Render secret. Verify the
  onboarding schema before testing. This opens gated admin and invited
  application routes, not public self-signup, real OTP, or provider delivery.
- Verify the Agreement Workflow schema (18), Schedule schema (19) for
  immediate publication, and Lifecycle schema (21) if testing cancellation
  or withdrawal. Review any missing migration separately before applying it.
- In Business Operations > Agreements, use an authorized author to prepare
  and submit QA-only terms. A different authorized reviewer approves; an
  authorized publisher publishes. Verify self-approval is rejected and the
  correct version becomes effective. Use synthetic accounts and data.
- Set the flag back to false and redeploy to close agreement writes.

## Production release gate

- Do not copy QA flags, QA terms, QA identities, or QA credentials to production.
  This flag cannot enable production writes. The existing production-mode
  onboarding gate still needs a separately approved release implementation.
- Verify the production migration inventory, backup and recovery procedures,
  access and role assignments, and independent agreement approval with named
  operators. Verify approved terms, effective date and version history.
- Before enabling applicant onboarding, approve private evidence storage,
  retention policy, dedicated evidence encryption keys, and verification
  providers. Test document access and acceptance history.
- Release checkout/payment, dispatch/push, and settlements separately after
  their sandbox E2E checks, credential review, monitoring and rollback signoff.
  Do not enable unrelated provider flags as part of agreement publication.
- Record the release commit, migration evidence, QA results and approvals.
  Roll back by disabling the write path; preserve published records and
  acceptances. Production remains NO-GO until these gates pass.
