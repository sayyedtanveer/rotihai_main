# Partner self-onboarding implementation

The existing O1 workflow already supported Admin-created drafts, invitations, encrypted evidence, versioned agreements, independent approval, activation, and suspension. The self-service pilot adds a Partner-owned entry to that same workflow for Home Chefs and Hotels. It uses the existing Chef, Partner account, case, product, and agreement records.

| Surface | Entry |
|---|---|
| Customer and Partner Web | **Become a RotiHai Partner** in the storefront footer or at `/partner/login`. The application opens at `/business-application`. |
| Partner Web menu | `/partner/dashboard` → **Menu** → **Add or edit dishes**. |
| Partner Mobile | Sign-in → **Register as Partner** or **Continue Existing Application**. Signed-in users can use **More → Profile → Open my application** or **Menu → Add or edit dishes online**. |
| Assisted Web | Existing `/business-application#<invitation>` or **I have an invitation**. |
| Admin | `/admin/onboarding-drafts?view=partners`, then open a case. |

The shared browser experience has a welcome panel, short registration stages, a checklist, a current-step form, and an application tracking state. Valid non-document steps autosave once the applicant consents. Required evidence has an explicit Save step. The wizard shows progress from acknowledged writes. Unsaved edits remain on screen when a request fails. Registration, the main checklist, progress and action labels use a centralized English and Hinglish dictionary. Full localization of technical field help, menu and tracking remains pending.

## Implementation notes and evidence

- [Registration and OTP](PARTNER_REGISTRATION_AND_OTP.md)
- [Kitchen GPS and delivery coverage](KITCHEN_GPS_AND_DELIVERY_AREA_INTEGRATION.md)
- [Menu and image management](PARTNER_MENU_AND_IMAGE_MANAGEMENT.md)
- [Admin review and activation](ADMIN_REVIEW_AND_ACTIVATION.md)
- [Public catalog eligibility audit](PUBLIC_CATALOG_ELIGIBILITY_AUDIT.md)
- [Web and Mobile verification and screenshots](PARTNER_WEB_MOBILE_E2E_RESULTS.md)
- [Before-and-after design notes and theme tokens](PARTNER_ONBOARDING_DESIGN.md)
- [Manual SQL and recovery](PARTNER_ONBOARDING_MANUAL_SQL.md)
- [Release readiness](PARTNER_ONBOARDING_RELEASE_READINESS.md)
