# H3 · Suspension and in-flight safety

| Order stage | Enforced result |
|---|---|
| Before food acceptance | General suspension blocks new food acceptance and prevents new hotel commitment. |
| Food accepted, hotel not confirmed | Pause, readiness revocation, suspension or absent verified agreement blocks a new hotel commitment. The food acceptance remains recorded. Existing fallback or exception controls remain available as permitted. |
| Hotel committed, before pickup | Preserve the active assignment unless Support records an authorized revision-safe change with a reason. A move to an authorized platform offer ends the unearned hotel entitlement. |
| After pickup | Existing assignment and evidence survive. Route-switch attempts conflict. Admin may verify Hotel proof and complete the order. |

Every committed transition uses an expected revision and stable operation ID, actor and database timestamp. Admin transfer and readiness decisions also capture a reason. Concurrent updates serialize on the relevant order and kitchen rows. Activated policy revisions do not reprice previously enrolled orders. A pre-migration managed order lacking a frozen agreement can keep an existing assignment, but it cannot create a new hotel commitment automatically.

Isolated PostgreSQL scenarios verified suspension before acceptance, after food acceptance, after Hotel commitment and after pickup. A concurrent fallback scenario produced one winning claim and one earning, with a stale assignment rejected.

Source [order transition adapter](../../server/hybridDeliveryEngine.ts) · [state machine](../../shared/hybridDeliveryExecution.ts) · [readiness and identity audit](../../server/hybridDeliveryConsent.ts) · [H7 verification](H7_HYBRID_E2E_TEST_RESULTS.md).
