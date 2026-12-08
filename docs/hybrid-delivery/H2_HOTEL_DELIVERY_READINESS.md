# H2 · Hotel delivery readiness

Onboarding and kitchen scheduling keep their existing controls. Hotel delivery adds separate authenticated acceptance, Admin readiness, and Partner operational availability. A Super Admin records readiness only for a current signed agreement with an active eligible kitchen, configured coverage and positive configured customer and rider rates where required. The reviewer confirms operational capability and records a reason. Exact distance, slab coverage and payout limits are checked again at enrollment. Revisions use expected event IDs so stale submissions cannot override a newer decision.

**Admin** · People & Operations → Chefs → Edit Chef → **Effective Hotel delivery**. Publish the complete agreement. After Partner acceptance, verify local proof and delivery capability and choose **Approve delivery readiness**. **Revoke readiness** prevents new commitments against that approval.

**Partner** · Web Profile or Mobile More → **My Delivery Agreement**. Enter a reason and choose **Pause self-delivery** or **Resume self-delivery**. Pausing preserves food acceptance and active assignments. Newly paused routes can enter signed, funded RotiHai fallback, or the independently authorized platform lane when available. Open food orders lacking a permitted route can enter the existing exception workflow.

Source [admin readiness checks](../../server/hybridDeliveryAgreementRoutes.ts) · [runtime status](../../server/hybridDeliveryConsent.ts) · [review UI](../../client/src/components/admin/EffectiveHotelDelivery.tsx) · [manual SQL](HYBRID_DELIVERY_MANUAL_SQL_CHANGES.md).
