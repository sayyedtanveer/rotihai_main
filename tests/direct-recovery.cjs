// Invoked only by the signed, rollback-only local A/B harness.
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
module.exports = async ({rt, fixtures, jobs, q, run, log}) => {
  const ids = [];
  const pair = fixtures.slice().sort((a,b)=>a.connection.localeCompare(b.connection));
  for (const f of [pair[0],pair[0],pair[1]]) {
    const [row] = await q("SELECT business_account_id account,phone_number_id phone FROM wa_connections WHERE id=$1",[f.connection]);
    const id = randomUUID();
    const event = {...row, sender:f.sender, message:run+"-test-"+ids.length, input:{text:"Hi"}, kind:"text", at:new Date()};
    assert.equal(await jobs.accept(rt,[event],id),1);
    assert.equal(await jobs.accept(rt,[event],id),0);
    ids.push(id);
  }
  assert(await jobs.consume(rt));
  assert(await jobs.consume(rt));
  const done=await q("SELECT correlation FROM wa_inbox_events WHERE correlation=ANY($1::uuid[]) AND state='done'",[ids]);
  assert.deepEqual(done.map(r=>r.correlation).sort(),[ids[0],ids[2]].sort());
  let sends=0;
  const unavailable={send:async()=>{sends++;return {kind:"transient"};}};
  assert(await jobs.dispatch(rt,unavailable));
  assert.equal(sends,1);
  const [retry]=await q("SELECT id,attempts,state,next_attempt_at>now() delayed FROM wa_outbox WHERE correlation=ANY($1::uuid[]) AND error_code='transient'",[ids]);
  assert(retry.delayed && retry.attempts===1 && retry.state==="pending");
  assert(await jobs.dispatch(rt,{send:async()=>({kind:"uncertain"})}));
  assert.equal(await jobs.dispatch(rt,unavailable),false);
  assert.equal(sends,1);
  // Advance only this fixture's retry deadline, never its result or attempt count.
  const due=()=>q("UPDATE wa_outbox SET next_attempt_at=now() WHERE id=$1 AND state='pending'",[retry.id]);
  await q("SAVEPOINT recovered");
  await due();
  assert(await jobs.dispatch(rt));
  assert.equal((await q("SELECT state FROM wa_outbox WHERE id=$1",[retry.id]))[0].state,"sent");
  await q("ROLLBACK TO SAVEPOINT recovered");
  for(let i=1;i<5;i++){await due();assert(await jobs.dispatch(rt,unavailable));}
  assert.equal(sends,5);
  assert.equal(await jobs.dispatch(rt,unavailable),false);
  const final=await q("SELECT state,attempts FROM wa_outbox WHERE correlation=ANY($1::uuid[]) ORDER BY attempts",[ids]);
  assert.deepEqual(final,[{state:"uncertain",attempts:1},{state:"dead",attempts:5}]);
  log("P6 two-hotel scheduling, outage recovery, ambiguous delivery hold and retry exhaustion verified");
};
