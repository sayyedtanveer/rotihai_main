# Phase 12 feature flag review

| Control | Scope and release status |
| --- | --- |
| `ROTIHAI_ADMIN_HYBRID_DELIVERY_ENABLED` | Existing policy administration mutation opt-in. Confirm roles and review policy independently. Remains off. |
| `ROTIHAI_ORDINARY_DELIVERY_FEE_V2_ENABLED` | Exact V2 customer pricing opt-in. Saved order quotes retain version safeguards. Remains off. |
| `ROTIHAI_HYBRID_DELIVERY_RUNTIME_ENABLED` | New managed enrollment needs V2, verified prerequisites, saved approved policy, current eligible restaurant and capability guards. The current resolver allows development/test only. Remains off for production. |
| `ROTIHAI_HYBRID_DELIVERY_PREREQUISITES_VERIFIED` | Infrastructure attestation. Review and record the actual installed constraints and inspected schema first. |
| `ROTIHAI_HYBRID_DELIVERY_DRAIN_ENABLED` | Existing independent worker control in approved development. Explicit false pauses automatic processing. Existing authorized manual operations remain scoped. |
| `ROTIHAI_SUBSCRIPTION_RIDER_AGREEMENTS_ENABLED` | Opt-in for approving new funded subscription rider agreements, gated to development/test. Existing approved earnings are separate. |
| `DELIVERY_PUSH_ENABLED` and dedicated Expo UUID | Existing Rider provider path. Only an approved isolated enablement and finished device verification can qualify release. |
| Managed claim and financial routes | Existing role, order marker, revision, current assignment/offer/funding requirements. No separate general production activation flag was found. |

Future sequence is reviewed schema, verified fixtures/roles, approved scoped policy, pricing V2 validation on nonproduction, then only authorized trial. The current production enrollment and Rider release sign-in guards require separately reviewed release work. A future running pilot with enrollment requires the approved positive V2 pricing prerequisite. A wider V2 cutover is a separate reviewed decision. [Resolver](../../server/hybridDeliveryPolicyResolver.ts) · [Pricing flag](../../shared/deliveryUtils.ts) · [Rider service](../../server/deliveryClaimPush.ts)
