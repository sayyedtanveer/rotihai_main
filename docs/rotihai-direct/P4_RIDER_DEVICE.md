# Physical Rider verification

The installed Android debug application loaded a local bundle through the Expo development client. The fixture API ran on 127.0.0.1:5128 with test data. No production login, external push or real delivery took place.

|Verification|Evidence|
|---|---|
|Sign-in|Synthetic Rider sign-in reached My deliveries.|
|Claim gate|The confirmed order was unavailable for claim. After the fixture kitchen accepted, the Rider claimed the order and the details showed Kitchen accepted.|
|Acceptance|The UI showed Driver accepted and waited for kitchen readiness. Pickup was unavailable.|
|Pickup|The fixture marked the order prepared. Mark as Picked Up led to Out for delivery.|
|Handoff|The initial run failed to observe the confirmation dialog after tapping the partially visible label. The [18 December retry](evidence/P4-rider-android.json) scrolled to the action, confirmed delivery, returned to the queue and checked delivered status through the fixture API. This verifies fixture state only.|

The emulator attempt failed to load the ARM64-only React Native library on the x86_64 AVD. Physical evidence is reported separately. The Rider fixture exercises the shared order lifecycle without creating a full Direct checkout. Audio, remote push and reconciliation require independent verification.
