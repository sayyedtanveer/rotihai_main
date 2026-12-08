# Rider onboarding

Open **Admin → Business Operations → Rider Applications** at `/admin/onboarding-drafts?view=riders&start=add` and choose **Save and open application**. The Add Rider and Invite Rider actions start on the same authorized workflow.

| Step | Application action | API and persistence |
| --- | --- | --- |
| Create Rider | Name, contact mobile, delivery mode and initial account password | `POST /api/admin/business-operations/onboarding` atomically inserts the inactive `delivery_personnel` row and case/event. The initial password is hashed, and the row starts offline. |
| Invite and resume | Issue and copy the 48-hour invitation, then open `/business-application` on a phone or browser | Existing scoped invitation and applicant APIs persist revisions in submissions/evidence and do not create a second Rider. |
| Complete verification | Identity, verified mobile, age, service area, emergency contact, bank, safety, equipment, tax and benefits, and agreement | Motor-vehicle modes include licence, registration, insurance and pollution review. Bicycle and walking cases omit those checks. |
| Review and activate | Start review, inspect revisions, request corrections where required, then approve and activate independently | Readiness, review and activation APIs update the case and master record in PostgreSQL. Activation copies verified service pincodes to the existing Hybrid coverage column when installed. The Rider stays offline until they go available. |
| Start eligible work | Sign in to Rider and go available | Existing `POST /api/delivery/login`, `PATCH /api/delivery/status` and offer/claim APIs. Active account status, availability and applicable coverage determine new work. |

A draft can be resumed by its Admin case URL or a current applicant invitation. The tests exercise a walking Rider plus the compatible inactive-record attachment path. Physical licence, legal, bank and native push verification depend on authorized external records, credentials and devices. See [browser acceptance](ADMIN_BROWSER_ACCEPTANCE.md).
