# Production readiness • blocked pending approval

Production writes are disabled by design. The QA adapter rejects other databases and bucket names. No existing documents are scheduled for migration.

- [ ] Obtain privacy, residency, consent and retention approval for each evidence type, including signed agreements. Confirm the location and backup jurisdictions.
- [ ] Provision rotihai-prod-private-documents only after approval. Verify Standard class, no custom domain or r2.dev, least privilege and separate credentials. Require a reviewed production adapter and independent environment checks.
- [ ] Document key ownership, rotation with legacy decryption, recovery escrow, service token revocation and incident response. Rehearse restoring ciphertext together with ledger, contextual data and keys.
- [ ] Validate ClamAV updates, qpdf and native library patches, isolation, temp-file cleanup, decoder resource exhaustion, load, fail-closed behavior and processing timeouts on target infrastructure.
- [ ] Verify signed PDF byte equality, QR and text readability, accessibility and approved exact-original policy. Test an interrupted upload, expired reservation, retention hold, deletion approval and failed cleanup retry.
- [ ] Audit role separation, applicant ownership, object integrity, cross-case denial, review reasons, immutable history, no-store responses and log redaction.
- [ ] Check shared account usage, alert owners, quota policy and charge authorization. Test alerts with representative snapshots.
- [ ] Require an independently reviewed migration plan, backup, reconciliation, rollback rehearsal, successful QA acceptance and founder release authorization.
