const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const source=fs.readFileSync('server/chefPushRules.ts','utf8'),moduleResult={exports:{}};
new Function('require','module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(require,moduleResult,moduleResult.exports);
const {chefPushMessage}=moduleResult.exports;
for(const kind of ['new','assigned','cancelled','refresh','subscription_assigned'])test(kind+' native chef alert retains scoped identity, audible sound and high delivery priority',()=>{
 const message=chefPushMessage({event_id:'event-1',chef_id:'chef-1',source_id:'order-1',kind});
 assert.equal(message.sound,'default');assert.equal(message.priority,'high');assert.equal(message.channelId,'kitchen');
 assert.equal(message.data.chefId,'chef-1');assert.equal(message.data.eventId,'chef:event-1');
 assert.equal(message.data.orderId,['new','assigned','cancelled'].includes(kind)?'order-1':undefined);
 assert.equal(message.ttl,900);assert.ok(!JSON.stringify(message).includes('accessToken'));
});

test('only actionable incoming kitchen pushes use the versioned urgent sound', () => {
 const base = {event_id:'event-1',chef_id:'chef-1',source_id:'order-1'};
 const urgent = chefPushMessage({...base,kind:'new'}, 45);
 assert.equal(urgent.data.kind,'incoming_order');
 assert.equal(urgent.channelId,'kitchen-incoming-v1');
 assert.equal(chefPushMessage({...base,kind:'new'},45,true,true).channelId,'kitchen-incoming-v2');
 assert.equal(chefPushMessage({...base,kind:'new'},45,false,true).channelId,'kitchen');
 assert.equal(chefPushMessage({...base,kind:'cancelled'},45,true,true).channelId,'kitchen');
 assert.equal(urgent.sound,'rotihai_kitchen_order.wav');
 assert.equal(urgent.ttl,45);
 assert.ok(Date.parse(urgent.data.expiresAt)>Date.now());
 assert.equal(chefPushMessage({...base,kind:'new'},45,false).channelId,'kitchen');
 assert.equal(chefPushMessage({...base,kind:'cancelled'},45).data.kind,undefined);
 assert.equal(chefPushMessage({...base,kind:'driver_accepted'},45).channelId,'kitchen');
});
