# Public catalog eligibility

Customer Chef discovery and product list, offer, and detail reads use the same eligibility predicates. Partner Mobile, Admin and order-history reads retain their private operational access. Customer Web and Customer Mobile search, including Craving Buddy, consume the public Chef and product routes. Checkout quote also checks eligibility before accepting an item.

- For managed kitchens, public Chef and product reads require the Chef to be active. The O1 trigger requires an active approval record when a managed Chef changes to active.
- New private product IDs are excluded even when a caller requests unavailable products. A pending edit lives on the existing product record and leaves the old published values unchanged.
- Activation, suspension, attachment, catalog approval, and availability invalidate the relevant shared caches. Existing active legacy sellers and historical order records retain their current eligibility behavior.
- Attaching an inactive Chef as a Partner marks it managed in the same transaction. Manual SQL covers existing open cases and adds an order-insertion guard for managed inactive kitchens.

Detailed coverage of stale client-side offline snapshots, checkout races, all pricing versions, and subscription and search regressions remains a release check.
