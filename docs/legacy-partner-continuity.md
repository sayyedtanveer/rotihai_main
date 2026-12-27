# Existing Partner onboarding and service continuity

The Admin profile picker offers an active existing Partner only when the database explicitly marks the record as predating managed onboarding. The server checks this again under a row lock when creating the application. It records the application and audit event without changing the kitchen or manufacturing verification evidence. Existing open cases remain unique. Managed and Rider rules are unchanged. New profiles start inactive with onboarding required. Approved activation adopts managed onboarding. Suspension continues to use the existing decision workflow.

## QA release checks

1. Run the read-only QA_LEGACY_PARTNER_INVENTORY.sql from database/manual-migrations/business-operations. Never infer eligibility solely from missing documents or an old order.
2. Compare the inventory with the owner's baseline. Active imported kitchens must retain their IDs, hours, availability, pricing and delivery coverage. Resolve misclassified imports separately with a reviewed environment-specific correction. Do not run a blanket activation.
3. Choose the active Partner in the existing application form. Resume any open application. Verify the active flag and customer listing during document collection. Check authenticated Partner access separately.
4. Confirm an eligible published product appears at a supported PIN. Verify a quote, approved QA payment and Partner receipt using the same order ID. A missing Partner account, unavailable item, closed schedule or missing tax rule remains an independent blocker.
5. Verify an unapproved new profile cannot be activated. Do not change verification flags, accept agreements or approve evidence for the test.

## Rollback

Revert the QA PR to remove active profile draft creation. Reverting code does not change records. Retain submitted evidence, audit history and completed approvals. Any correction to imported records requires a separate scoped database rollback after checking for subsequent changes and open orders.
