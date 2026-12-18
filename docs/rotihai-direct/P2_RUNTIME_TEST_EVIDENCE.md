# Local P2 runtime evidence

Verified PostgreSQL rotihai on 127.0.0.1 port 5432 in read-only mode. Checked the result of the owner's installation against 03 and 04. Found 16 additions, 4 indexes, no invalid wa indexes, 9 validated conversation constraints including partner and quote references, no configured journeys and global off at entry. No migration executed.

Started Express on loopback port 5002 with connected health probe and local acceptance header. Served the P2 client build in Edge. Owner signed in to Super Admin. External browser destinations blocked. Reused RH-DIRECT-TEST-HOTEL-A/B, retained revoked B and registered a new mock mapping. Added tagged P2 products and Full variants. Synthetic partner passwords were randomized for this run.

|Exercise|Observed|
|---|---|
|Same test sender on two connections|Hi → language → browse → category → product → Full → quantity 2. Each sealed cart contained only its own hotel's product. Concurrent duplicate webhook produced one change.|
|Restart|Stopped and restarted the actual process with the same ephemeral secrets. Both encrypted sessions decoded with quantity 2. Invalid address stayed in capture. Structured input, shared pin and confirmation reached checkout.|
|Guest quote API|A at ₹110 × 2 plus ₹21 delivery gave ₹241. B at ₹135 × 2 qualified for free delivery at ₹100 and gave ₹270. Different radius and free thresholds. Browser guest quote bills matched.|
|Price change|Changed A variant to ₹119. Old acceptance returned another review for ₹259. B reached ready unchanged. A required another acceptance. Actual customer repository billingQuote.ts input builder, query and validator against local guest HTTP returned identical full bills ₹259 and ₹270. An initial harness request with a malformed bearer was denied 401.|
|Concurrency|Two distinct concurrent events using the same cart action advanced two versions, second action stale, quantity still 2. Reused the confirmed pin and returned to ready.|
|Browser and support|Super Admin and partner dashboard displayed ready. Partner A view excluded B. Both API lists scoped correctly. Foreign selector 403, foreign claim 404. Separate sender requested assistance, owner claimed, inbound text generated no bot reply, staff replied and resumed automation.|
|Expiry|Advanced only the support fixture's cart deadline. Worker cleared ciphertext and marked SESSION_EXPIRED.|
|Regression|70 TS and 110 CommonJS checks passed. With worker stopped the approved P1 PostgreSQL duplicate and status test passed. Restarted, turned Direct off, checked disabled and stopped server and browser.|

Preserved tagged records subject to standard retention. Hybrid self vs platform policy paths were covered in offline regressions. Runtime varied actual kitchen delivery terms without creating any delivery jobs.
