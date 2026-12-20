# Guided Business Operations

Feature branch `feature/RH-120-guided-operations` from QA `6e59548`. RH-120 is a local tracking label pending confirmation. Suggested PR title “Guide Partner and Rider intake through independent activation”. Target qa only.

## What changes for staff

| Before | Now |
| --- | --- |
| Separate application, compliance and readiness screens | Dashboard → Partner Onboarding or Rider Onboarding → one application, with review and readiness on its steps |
| Start with an inactive database record | Choose assisted entry or a private self-service invitation, select an existing eligible profile or search saved applications |
| Generic evidence list and separate approvals | Application-specific requirements, verification badges, correction flags, final checklist and the existing approval journey |
| Review current answers | Review masked current and earlier answer revisions and annotate fields in an internal review note |
| Counts with different navigation | Ten overlapping work counts open matching queues. Review Inbox defaults to submitted and under review. Agreement Management keeps the existing lifecycle tools |

Open /admin/onboarding-drafts. Save a new name and mobile once, or find the existing draft. A new Partner needs a business type and category. A new Rider needs a delivery mode and initial password under current account policy. The business type and mode determine subsequent checks. The approved restaurant category covers hotels. Other types depend on the approved policy registry.

Assisted entry saves a complete section after permission and an idle interval. Unsaved incomplete input, files, passwords and unconfirmed account numbers are not persisted in the browser. Use Save and continue to advance or Save and exit to leave. Saved detail reads require evidence permission. Send the invitation privately using Issue invitation and Copy link. Issuing another replaces the previous link. Applicant verifies contact, checks details, accepts effective terms and submits. No automatic outbound reminder was added.

Review Inbox → open a submitted case → start review. Inspect evidence and record scan and review outcomes. Mark each affected section for correction, then request correction with the appropriate reason in the decision panel. Internal notes are private. Applicants see section flags and the existing correction category. Verify updated evidence. An eligible independent approver can approve once all requirements are met. Activation remains a separate authorized decision. Local QA cases retain the restricted test path.

## Contract and implementation map

- Existing business-operations/status, onboarding and agreement endpoints remain authoritative. Existing onboarding.view, create, invite, scan, read_evidence, review, approve, moderate, retention and agreement permissions and pilot switches remain in force. The application never sets a permission.
- GET onboarding with approvalQueue=all and guided=counts aggregates a bounded candidate page. The client follows nextOffset and only displays the completed totals. guided=queue with metric uses the same classification. Counts can overlap. They are a rolling view, not a transactional snapshot across requests. Evaluate latency on large queues before rollout because passport computation and role queries can be expensive.
- Drafts and corrections use case state. Applicant work includes live draft invitations and returned cases. Documents include pending protected proofs except mobile. Independent and activation use existing readiness and blockers. The roster is role-based. Pending duration uses the most recent lifecycle event. Missing provenance stays unknown. There is no individual case-assignment table.
- GET onboarding/:id/readiness adds a guide derived from case requirements, current evidence outcomes, agreement and approval state. Unknown historical checks stay visible at final review. The optional step query is a view selection only. Old readiness links still work.
- Partner steps cover category, owner and contact, profile, pickup, compliance, bank, menu and delivery, agreement, final review. Rider steps cover personal, emergency and contact, eligibility, mode-specific proof, bank, training, agreement, zone and activation. Existing reviewed policies supply proof requirements. Optional kitchen description, FSSAI expiry and private rider address use the existing sealed answer payload. They create no additional eligibility rule.
- Existing assisted PUT uses authorization, row lock, expectedRevision, evidence quarantine and audit. Stale edits must reload. Draft creation and workflow transitions retain their existing request identifiers. GET steps/:requirement accepts an optional positive revision with the same evidence permission, masking, retention and access logging. Old document binaries are not exposed through the revision selector.
- Agreement acceptance remains bound to content and identity revision. Existing approval and maker exclusions remain authoritative. Menu, photos, product pricing and hotel delivery are linked specialist tools. No commission, tax, eligibility, payout, serviceability, notification or authentication rules changed.
- No schema changes or SQL. Roll back the frontend first, then backend as one reviewed revert. Preserve all cases and history. The old strict answer schemas may reject optional new fields on resubmission, so keep the additive validators during rollback if new answers have already been saved.

## Team acceptance checklist

Use approved QA data only. Manual business verification was reserved for the team.

- [ ] Compare dashboard counts with matching queues across multiple pages, including empty pages, expired invitations, returned and closed cases. Exercise search, oldest first and back navigation.
- [ ] Check a view-only role, intake operator, reviewer, independent approver and agreement manager. Confirm unauthorized actions and evidence reads are blocked in the API.
- [ ] Check new, duplicate, existing profile, self-service and resume paths. Reload a deep link, reopen saved work and try two operators editing the same revision. Confirm no stale overwrite or duplicate decision.
- [ ] Check home chef and hotel categories, map confirmation, unsupported pickup, private addresses, menu links, photos, preparation, pricing, settlement and separate hotel delivery controls.
- [ ] Check walking, bicycle and motor vehicle steps, training, age, emergency details, service zone and offline activation.
- [ ] Confirm bank masking, mismatch, upload rejection, scan quarantine, correction, previous revisions, stale identity and changed agreement behavior. Verify a returned applicant only needs the affected fields where policy allows.
- [ ] Confirm private invitation expiry and replacement, applicant-only acceptance, independent approval, blocker messages and separate activation. Check existing read-only and local QA paths.
- [ ] Exercise keyboard, screen reader, small phone and tablet widths, focus after navigation, validation, loss of connectivity, retry and unsaved warnings.
- [ ] Measure queue response times on realistic volumes. Confirm specialist links, approval history and existing authorization still work.

## Decisions for rollout

Confirm whether operations needs exclusive case assignment rather than role queues, automatic reminders and consent rules, additional document expiry policies and hotel category separation. No new commercial plan, minimum-order default, delivery rule or legal requirement was assumed. Automated rendering covers static layout only. Team acceptance and independent code review remain open.
