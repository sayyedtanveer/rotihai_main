# H5 · Admin effective Hotel configuration

Open **People & Operations → Chefs → Edit Chef → Effective Hotel delivery**. The panel reads the resolver's selection of the current effective approved vendor policy and displays it separately from the latest draft and future approved revision. It shows business type, both delivery modes, timing, minimum, amounts, Rider fallback, customer pricing version, agreement status, readiness, availability and blockers. The existing **Hotel delivery policy** editor and global **Delivery Settings** panes retain their controls.

Current managed self-delivery support is limited to the Restaurant business type. Home Chef and unsupported types do not have a managed shipping lane. The shared policy validator rejects new self-delivery configuration on unsupported types. Custom classification can continue to represent a Platform Only kitchen.

Links lead to **Delivery Settings**, **Agreements & Approvals** and Partner onboarding. Super Admin actions publish commercial terms and approve or revoke readiness; the policy can be viewed by authorized Admin roles. Configuration remains gated by the existing Admin flag, with runtime enrollment additionally gated by the separate prerequisites, pricing and runtime settings.

Source [Chef editor](../../client/src/pages/admin/AdminChefs.tsx) · [effective panel](../../client/src/components/admin/EffectiveHotelDelivery.tsx) · [effective selector](../../server/hybridDeliveryPolicyResolver.ts) · [classification checks](../../shared/hybridDeliveryPolicy.ts).
