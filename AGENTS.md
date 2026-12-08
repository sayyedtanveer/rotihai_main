# Repository instructions

Before modifying pricing, menu price, customer selling price, markup, commission, GST, checkout totals, Partner payout or settlement, read `docs/business/ROTIHAI_PRICING_MODEL.md` and inspect the relevant impacted code.

Treat the document as a maintained architecture reference, not as proof that the current code is unchanged.

After implementing any related change, update the relevant sections and append an entry to `docs/business/ROTIHAI_PRICING_CHANGELOG.md` in the same task.

Revalidate only impacted components and dependencies rather than repeating a full architecture audit unnecessarily.

If the document conflicts with actual code, code and verified runtime evidence take precedence. Correct the document.

Never silently change existing commercial or tax rules.

Before changing payments, checkout or refunds, read `docs/payments/ROTIHAI_CASHFREE_INTEGRATION.md` and inspect the affected code. Update that document with the implementation and verification evidence in the same task.

Before modifying RotiHai deployment, environment separation, QA release configuration, Git deployment branches or hosting setup, read `docs/deployment/ROTIHAI_QA_ENVIRONMENT.md`.

After making related changes, update the document in the same task.

Never modify production-connected main or production resources during QA preparation without explicit authorization.

Documentation must reflect actual verified configuration, not hypothetical deployment success.
