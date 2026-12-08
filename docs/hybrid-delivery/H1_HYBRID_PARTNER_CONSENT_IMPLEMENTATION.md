# H1 · Partner Hybrid delivery consent

Hotel legal terms now use O1's append-only agreement version table with a distinct `hybrid_delivery` scope. Publishing captures the exact approved vendor revision, pinned restaurant/payout/funding revisions, eligible food minimum, zero above-minimum extra, below-minimum rate and overrides, Rider fallback ceiling and sponsor, radius, timing, and Admin-entered settlement text. The vendor and commercial policy digest bind the document to its current configuration. The existing O1 invite agreement stays scoped to onboarding.

The authenticated recipient reads and explicitly accepts the current agreement ID and digest. The server verifies the Partner account is linked to the kitchen, checks its O1 readiness where applicable, and captures actor, timestamp and applicable identity case/revision. A stale digest or replaced agreement returns 409. An exact retry of acceptance leaves one event. Existing O1 acceptance requires an invite and a legal-identity submission. The new authenticated evidence record supports grandfathered Partners without fabricating either record.

New Hotel orders obtain self-delivery only when exact acceptance, independent readiness and availability are present. Without those requirements the checkout can use an independently configured Platform Only path when the restaurant policy explicitly authorizes it and the positive matching Rider rate and coverage qualify. That choice records a reason in the saved internal billing snapshot. An unavailable alternative yields a specific checkout conflict. Existing assignments and order totals are preserved.

**Web** · Partner dashboard → profile icon → **My Delivery Agreement**. **Mobile** · More → **Delivery agreement**. Neither surface treats generic onboarding consent as delivery acceptance.

Source [agreement endpoints](../../server/hybridDeliveryAgreementRoutes.ts) · [consent storage and identity checks](../../server/hybridDeliveryConsent.ts) · [enrollment](../../server/hybridDeliveryPolicyResolver.ts) · [H7 verification](H7_HYBRID_E2E_TEST_RESULTS.md).
