# Partner menu and image management

The shared wizard opens **My menu** in the menu readiness step and from Partner Web or Mobile. Partners can enter a dish name, description, category, selling price, vegetarian classification, prep time, and existing fulfillment mode. They can save a draft, send it for review, edit after a correction, or change live stock and availability. A new dish uses a normal product ID in the existing `products` table.

An optional camera-capture control and a gallery picker open the system browser file chooser. The browser previews a centered 4:3 crop with zoom, compresses the result to JPEG, and reports transfer progress. Pending photos are encrypted in the product’s private pending revision and retrieved through authenticated endpoints. Admin approval publishes via the existing Cloudinary image service and requires an approved supplier price for a Hotel item. A replacement leaves the old image and selling fields in place while pending.

| API | Purpose |
|---|---|
| `GET /api/business-operations/application/menu` | Read owned dishes and existing categories. |
| `PUT /api/business-operations/application/menu` | Save or submit a revision with an optional image. |
| `GET /api/business-operations/application/menu/:productId/photo` | Retrieve the private pending photo. |
| `PATCH /api/business-operations/application/menu/:productId/availability` | Change live availability. |
| `GET /api/admin/business-operations/onboarding/:id/menu` | View submitted case menu changes. |
| `GET /api/admin/business-operations/onboarding/:id/menu/:productId/photo` | Preview the pending image with the approval grant. |
| `POST /api/admin/business-operations/onboarding/:id/menu/:productId` | Approve or request a correction. |

The menu readiness step can record optional lunch, dinner and next-day pre-order preferences. Approved settings are written to the existing kitchen schedule at activation. Product drafts support adding a size and proposing a price change for an existing size. Size IDs remain stable. Admin retains variant renaming, deactivation and add-on configuration. Product tax classification is outside the Partner write allowlist.
