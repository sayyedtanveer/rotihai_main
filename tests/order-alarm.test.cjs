const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

for (const fixture of [
  { app:'rotihai-delivery', folder:'src', name:'rotihai_rider_offer.wav', cap:10_000 },
  { app:'RotiHaiMobileApp', folder:'src/core/notifications', name:'rotihai_kitchen_order.wav', cap:7_000 },
]) {
  const root = path.resolve('..', fixture.app);
  const result = {exports:{}};
  const source = fs.readFileSync(path.join(root, fixture.folder, 'alarmController.ts'),'utf8');
  const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('module','exports',code)(result,result.exports);
  const {createOrderAlarm} = result.exports;

  test(fixture.app + ' alarm deduplicates, stops on cap and clamps to expiry', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:100_000});
    let starts=0, stops=0, releases=0;
    const alarm = createOrderAlarm(fixture.cap, async () => () => {
      starts++;
      return {pause(){stops++;},remove(){releases++;}};
    }, () => true);
    await alarm.play('order');
    await alarm.play('order');
    assert.equal(starts,1);
    t.mock.timers.tick(fixture.cap-1);
    assert.equal(stops,0);
    t.mock.timers.tick(1);
    assert.equal(stops,1);
    assert.equal(releases,1);
    await alarm.play('expired',Date.now());
    assert.equal(starts,1);
    await alarm.play('offer',Date.now()+1000);
    t.mock.timers.tick(1000);
    assert.equal(starts,2);
    assert.equal(stops,2);
  });

  test(fixture.app + ' never starts after dismissal or background during preparation', async () => {
    let resume, foreground=true, starts=0;
    const alarm=createOrderAlarm(fixture.cap, () => new Promise(resolve => {resume=resolve;}), () => foreground);
    const launch = () => {starts++; return {pause(){},remove(){}};};
    const preparing=alarm.play('incoming');
    alarm.stop('other-order');
    assert.equal(alarm.current(),'incoming');
    alarm.stop('incoming');
    resume(launch);
    await preparing;
    const leaving=alarm.play('another');
    foreground=false;
    resume(launch);
    await leaving;
    assert.equal(starts,0);
    assert.equal(alarm.current(),undefined);
  });

  test(fixture.app + ' bundles a short, original PCM WAV through its Expo config', () => {
    const file = fs.readFileSync(path.join(root,'assets',fixture.name));
    const config=fs.readFileSync(path.join(root,'app.config.js'),'utf8');
    assert.ok(config.includes(fixture.name));
    assert.equal(file.toString('ascii',0,4),'RIFF');
    assert.equal(file.toString('ascii',8,12),'WAVE');
    assert.equal(file.readUInt16LE(20),1);
    assert.equal(file.readUInt16LE(22),1);
    assert.equal(file.readUInt32LE(24),44100);
    assert.equal(file.readUInt16LE(34),16);
    const seconds=(file.length-44)/(2*44100);
    assert.ok(seconds>=1&&seconds<2);
    const foreground=fs.readFileSync(path.join(root,'assets',fixture.name.replace('.wav','_foreground.wav')));
    const foregroundSeconds=(foreground.length-44)/(2*44100);
    assert.ok(foregroundSeconds>seconds&&foregroundSeconds<=fixture.cap/1000);
  });
}
