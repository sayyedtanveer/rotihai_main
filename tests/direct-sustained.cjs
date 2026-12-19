// Real inbox, conversation and mock outbox. Roll back each 100 events so
// subtransaction and row-version costs do not accumulate in one test transaction.
// Measure the application service boundary, excluding HTTP and provider latency.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");

module.exports = async ({rt, fixtures, jobs, q, run, log}) => {
  const sources = [];
  for (const f of fixtures) {
    const [source] = await q("SELECT business_account_id account,phone_number_id phone FROM wa_connections WHERE id=$1", [f.connection]);
    sources.push({...source, sender:f.sender});
  }
  const n = process.argv.includes("--smoke") ? 20 : 6000;
  const accepted = [], processed = [], ids = [];
  let done = 0;
  const started = performance.now();
  for (let i=0; i<n; i++) {
    if (i%100===0) {
      await q("ROLLBACK");
      await q("BEGIN ISOLATION LEVEL SERIALIZABLE");
      await q("SET LOCAL lock_timeout='2s'");
      const enabled=await q("UPDATE wa_settings SET enabled=true WHERE environment='local' AND enabled=false RETURNING environment");
      assert.equal(enabled.length,1);
    }
    const due = started + i * 100;
    if (due > performance.now()) await wait(due - performance.now());
    const id = randomUUID();
    ids.push(id);
    // Match the webhook decoder's whole-second provider timestamp. Several
    // unique messages can legitimately have the same event time.
    const e = {...sources[i%2], kind:"text", input:{text:"Hi"}, message:run+"-"+i,
      at:new Date(Math.floor(Date.now()/1000)*1000)};
    const t = performance.now();
    assert.equal(await jobs.accept(rt, [e], id), 1);
    accepted.push(performance.now()-t);
    if (i%50===0) assert.equal(await jobs.accept(rt,[e],id),0);
    const consumed=await jobs.consume(rt);
    const sent=consumed && await jobs.dispatch(rt);
    if(!sent) {
      const status=await q(`SELECT i.state AS inbox,i.error_code AS processing,o.state AS outbox,
        o.error_code AS delivery,i.attempts FROM wa_inbox_events i
        LEFT JOIN wa_outbox o ON i.connection_id=o.connection_id AND i.correlation=o.correlation
        WHERE i.correlation=$1`,[id]);
      log("Sustained failure",JSON.stringify({index:i,consumed,status,elapsedMs:Math.round(performance.now()-started)}));
      assert.fail("Expected one processed inbound and outbound at index "+i);
    }
    processed.push(performance.now()-t);
    if (ids.length===100 || i===n-1) {
      const rows = await q(`SELECT count(*)::int n, count(*) FILTER(WHERE state='done')::int done
        FROM wa_inbox_events WHERE correlation=ANY($1::uuid[]) GROUP BY connection_id`, [ids]);
      const half = ids.length/2;
      assert.deepEqual(rows,[{n:half,done:half},{n:half,done:half}]);
      const [sent]=await q("SELECT count(*)::int n FROM wa_outbox WHERE correlation=ANY($1::uuid[]) AND state='sent'",[ids]);
      assert.equal(sent.n,ids.length);
      done+=ids.length;
      ids.length=0;
    }
    if (i%600===599) log("Sustained events", i+1);
  }
  const seconds = (performance.now()-started)/1000;
  assert.equal(done,n);
  const p95 = a => Math.ceil(a.sort((x,y)=>x-y)[Math.ceil(.95*n)-1]);
  log("SUSTAINED",JSON.stringify({n, seconds,acceptP95ms:p95(accepted),processP95ms:p95(processed),done}));
  assert(p95(accepted)<=2000,"Inbox p95 exceeded 2 seconds");
  assert(p95(processed)<=5000,"Processing p95 exceeded 5 seconds");
  assert(seconds<=n/10+2,"Sustained processing missed the target event rate");
};
