# Existing Admin gap analysis

The detailed repository audit is [Phase O0 gap analysis](00_EXISTING_ADMIN_GAP_ANALYSIS.md). Three findings determine release order.

1. Public customer chef payloads currently spread full vendor records, including possible residential address and precise location. Customer checkout and Rider kitchen lookup consume this payload. Stage a private, assignment-scoped Rider pickup read and server-computed public distance before removing location dependencies. Keep registered and kitchen evidence out of public projections.
2. Operational activation and financial approval are broader than the proposed compliance model. Existing chef status mutations can set the live flag, Rider administration accepts direct updates, and legacy payout mark-paid routes accept a broad Admin role. Test all write paths before activating managed gates.
3. Phase 7 already produces managed food and rider liabilities, including prepaid subscription drops. Tax snapshots, documents, period statements and payout workflow should consume those events. Legacy reconciliation requires disjoint routing by source.

[Existing integration map](00_SYSTEM_INTEGRATION_MAP.md) · [Database change plan](00_DATABASE_CHANGE_PLAN.md) · [Test results](BUSINESS_OPERATIONS_TEST_RESULTS.md)
