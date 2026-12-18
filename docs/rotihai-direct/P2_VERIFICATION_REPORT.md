# P2 verification before database installation

|Check|Observed|
|---|---|
|P1 checkpoint|36 regression and 21 Direct offline tests plus one approved PostgreSQL test passed in P1. See [acceptance](P1_ACCEPTANCE_REPORT.md).|
|TypeScript test runner|70 passed, zero failures or skips across direct-foundation, direct-journey and hosted-qa-policy via node --import tsx --test.|
|CommonJS runner|110 passed, zero failures or skips via node --test across billing-sync, billing-payment, billing-wallet, billing-web, hybrid-delivery-engine, hybrid-delivery-policy-resolver, phase3-pricing-compatibility, address-location and hotel-menu-pricing.|
|SQL|pglast parsed 11 and 7 statements respectively. No execution or schema certification.|
|Build|Server and local-target client builds passed. Vite warned about large chunks.|

The 180 offline checks include overlapping P1 coverage. The P1 database test was excluded from this run. Direct preview matches the ordinary guest bill, delivery, items, tax field and product savings for both delivery versions across variant and promotion fixtures with tampered client prices. The harness verifies scoped ownership, no payment token and no orders. Equality of optional fields does not demonstrate every tax configuration.

Security tests cover stale selections, foreign products, changed stock, invalid pins, scoped ciphertext, old prompts after serialization and owner/version checks. The fixtures do not exercise real concurrent PostgreSQL writes, connection membership joins, browser roles or transport timing.

Pending local verification includes real self-delivery and rider policy paths, address coverage, active offer and GST examples, backend restart, concurrent claims, application parity and Admin and Partner UI. Account address lookup and repeat orders remain deferred. No live credentials, payment, order, assignment or deployment. P2 acceptance pending.

TypeScript --noEmit --incremental false passed on the final source edits.

## P2 local acceptance result

[Acceptance](P2_ACCEPTANCE_REPORT.md) and [runtime evidence](P2_RUNTIME_TEST_EVIDENCE.md) supersede installation and runtime items above for P2 sections 4–19. Guest preview passed for both hotels, 180 offline and one PostgreSQL regression passed. Account address book and history remain deferred.
