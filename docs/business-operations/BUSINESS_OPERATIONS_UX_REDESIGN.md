# Business Operations UX redesign

Open **Admin → Business → Business Operations** at `/admin/onboarding-drafts`. Managers and Super Admins can open the workspace after their Admin session is verified.

| Screen | Route | First action | API and data |
| --- | --- | --- | --- |
| Overview | `/admin/onboarding-drafts` | Add Partner, Invite Partner, Add Rider, Invite Rider, or Review pending applications | `GET /api/admin/business-operations/status` and `/dashboard` read actual schema capabilities, named grants and case counts. |
| Partner and Rider queues | `?view=partners` or `?view=riders` | Open a case, or select Add to begin | `GET /api/admin/business-operations/onboarding` reads onboarding cases joined to existing Partner and Rider master records. |
| Compliance Review | `?view=compliance` | Open a submitted case, then Start review | The existing case detail, actions, evidence and review APIs record decisions against the latest revision. |
| Agreements | `?view=agreements` | Review versions or Publish an onboarding agreement with the dedicated approval grant | Existing agreement list and `POST /api/admin/business-operations/onboarding/agreements` use agreement versions and acceptance records. |
| Readiness | `?view=partner-readiness` or `?view=rider-readiness` | Open a case, then follow the first outstanding step | Readiness Passport combines submissions, evidence, named reviewers, agreement acceptance and application status. |
| Delivery Management | `/admin/delivery-settings` | Guided setup | Existing versioned policy, delivery rate and Hotel approval interfaces. |
| Finance | `/admin/business-finance` | Customer Invoices, Partner Statements, Rider Statements, Payout Runs or Tax Rules | Existing read endpoints, exception queues and protected financial commands. |

Draft creation and the initial audit event commit together. The Guided setup links keep policy editing in the existing screens. The queue uses deep links so an operator can reload a case and resume at the same record. Restricted operations display the missing schema, flag or permission instead of substituting empty records for unavailable data.

See [browser acceptance](ADMIN_BROWSER_ACCEPTANCE.md) and [final status](BUSINESS_OPERATIONS_FINAL_UX_STATUS.md) for verification evidence. Production access to onboarding writes remains gated. The UX uses manual invitation sharing and the existing verified evidence sources.
