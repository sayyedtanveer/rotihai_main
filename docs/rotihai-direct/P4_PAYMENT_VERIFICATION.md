# P4 payment concurrency verification · 18 December 2026

The previously skipped Web guest and verified Mobile API case ran against a disposable SCRAM-authenticated PostgreSQL 17 cluster on 127.0.0.1:55497. Only public schema definitions came from the verified local rotihai database. No application rows were copied. The temporary server was stopped after each run.

## Defect and correction

Two simultaneous session requests could race on the unique merchant_order_id. The insert handled only the order_id conflict. PostgreSQL rejected the competing insert and the API returned 503. The shared gateway now tolerates either insert conflict and locks the saved attempt for the requested order. A missing attempt, merchant mismatch, provider mismatch or disagreement with the original and locked bill amounts rejects reuse before provider access.

## Verification

The original API suite passed 6/6 after the fix. A browser attempt against the port-5002 build timed out because the fixture uses a dynamic port and disallows other origins. Two subsequent runs using a same-origin client build passed 6/6 each with zero skips. The final run also asserted one persisted attempt for each order and merchant ID, matching the returned amount. These are overlapping reruns.

Chrome exercised guest retry after abandonment, refresh, signed mock settlement and disappearance of the Pay action. Both guest and authenticated mobile API paths exercised ownership checks, duplicate sessions, receipt verification and refunds. The mobile wallet debit was checked. No native checkout acceptance, live provider verification or complete Direct settlement is inferred.

## Reproduction in a disposable fixture only

Use a fresh loopback-only PostgreSQL 17 instance with role fixture and database postgres on 55497. Verify the cluster data directory before loading anything. Enable pg_trgm and load a schema-only public export without ownership or privileges. The following data belongs exclusively to that empty test cluster. Never seed the development, QA or production database with it.

```sql
insert into wallet_settings(max_usage_per_order,min_order_amount,is_active) values(10,0,true);
insert into categories(id,name) values('test','Test');
insert into chefs(id,name,category_id,is_active,onboarding_required,latitude,longitude,service_pincodes,opening_time,closing_time) values('chef-roti-2','Test Kitchen','test',true,false,19.0728,72.8826,ARRAY['400070'],'00:00','23:59');
insert into products(id,name,description,price,hotel_price,partner_catalog_state,is_available,stock_quantity,chef_id,category_id) values('e2177844-df45-47f7-a136-5632d9a1fdb8','Test meal','Synthetic',240,180,'published',true,100,'chef-roti-2','test');
insert into delivery_settings(name,min_distance,max_distance,price,pincode,is_active) values('Test',0,12,30,'400070',true);
insert into delivery_areas(name,pincodes,latitude,longitude) values('Test',ARRAY['400070'],19.0728,72.8826);
```

Use a clean test environment without hosted settings or credentials. Set DATABASE_URL and ROTIHAI_PAYMENT_TEST_DATABASE_URL to postgresql://fixture@127.0.0.1:55497/postgres and provide the random disposable password via PGPASSWORD. Set ROTIHAI_RUN_PAYMENT_FIXTURE=1 and NODE_ENV=test. Build the client into a new temporary directory with VITE_API_URL unset and ROTIHAI_LOCAL_QA_MODE=acceptance. Set ROTIHAI_PAYMENT_WEB_BUILD to that directory and make the Customer repository's Playwright package resolvable through NODE_PATH. Run the following command and check for the Chrome success marker and zero skips.

```text
node --import tsx --test --test-force-exit tests/order-gateway.test.ts
```

Stop the temporary cluster after testing.