# Rider Admin review and activation

Use `/admin/onboarding-drafts?view=riders` for the queue, `?view=rider-readiness&case=<id>` for the Readiness Passport, `?view=compliance` for review work and `/admin/delivery-settings` for the personnel view.

```mermaid
flowchart LR
  A[Public web or Rider app] --> B[Rider phone OTP]
  B --> C[Inactive offline Rider and O2 draft]
  C --> D[Verified mobile, documents, areas and agreement]
  D --> E[Submit for review]
  E --> F[Admin starts review]
  F -->|Correction| D
  F -->|Reject| G[Rejected]
  F -->|Evidence cleared and all steps verified| H[Independent approval]
  H --> I[Activate offline]
  I --> J[Sign in and explicitly go available]
  J --> K[Eligible work under dispatch rules]
  H --> L[Suspend and revoke work eligibility]
  J --> L
```

Admin actions use `/api/admin/business-operations/onboarding/:id` with `/actions`, `/readiness`, `/review`, `/evidence/:evidenceId/decision` and `/activation`. Dedicated permissions are `invite`, `scan`, `read_evidence`, `review`, `approve` and `retention`. Approval requires an independent checker. Activation checks readiness and configured coverage and starts offline. Suspension disables operational sign-in and protected requests and disconnects the existing Rider socket.
