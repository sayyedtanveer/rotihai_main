# Hybrid delivery setup wizard

Open **Admin → Delivery Management → Guided setup** at `/admin/delivery-settings?view=setup`. Start with **Home Chef** or **Hotel / Restaurant**.

| Step | Screen and action | Existing API and database objects |
| --- | --- | --- |
| Choose delivery models | Business Type Policies → choose the classification, then save a draft or approve a version | `GET /api/admin/delivery-settings?view=hybrid` and `POST /api/admin/delivery-settings` use `hybrid_delivery_policy_revisions`. |
| Configure customer delivery fees | Customer Delivery Pricing → maintain distance/pincode rates and the Delivery Fee V2 policy | Existing `delivery_settings` slabs and customer-pricing policy revisions. Legacy subtotal waivers affect the customer fee under V1. |
| Set the Hotel minimum and radius | Hotel Delivery Policies → choose a kitchen, then save its delivery policy | `PATCH /api/admin/chefs/:id` with the existing Hybrid command binds the vendor's settings and dependency revisions. |
| Configure payouts and fallback | Hotel / Rider Payouts → set Hotel compensation, Rider slabs and approved funding | Hotel payout and Rider funding policy revisions plus existing `delivery_partner_payouts`. The configured Hotel food minimum determines eligibility and its compensation branch. |
| Publish and accept effective terms | Hotel Delivery Policies → Publish delivery agreement, then the Partner’s **My Delivery Agreement** | Existing `/api/admin/chefs/:id/hybrid-delivery` and `/api/partner/delivery-agreement` use onboarding agreement versions and immutable Hybrid Partner events. The Partner must accept the exact effective digest. |
| Review delivery readiness | Hotel Delivery Policies → verify coverage and operational evidence, then Approve delivery readiness | The same Hotel API checks scoped acceptance, active onboarding, rate coverage and expected revisions. |
| Preview | Financial preview → enter pincode, straight-line distance and two example food subtotals | `GET /api/admin/delivery-settings?view=hybrid-preview` applies approved policies and the active customer slab with the delivery fee and Hotel compensation rules used by checkout. No order or liability is created. |

Home Chefs always use Platform only. Hotel Only and Hybrid require a supported classification and the appropriate approvals. An approved future version has a scheduled effective date; drafts and unsigned terms do not make kitchens eligible for self-delivery. The preview calculates a delivery-component difference before other costs and taxes. The illustrated ₹180/₹220 fixture depends on a ₹30 customer fee, ₹200 approved Hotel minimum and ₹25 below-minimum compensation.

Production pricing flags and managed delivery runtime activation require separate authorization. This redesign does not set them. See [browser acceptance](ADMIN_BROWSER_ACCEPTANCE.md).
