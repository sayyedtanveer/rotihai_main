const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(file,mocks={}){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(n=>mocks[n]||require(n),m,m.exports);return m.exports;}
const rules=load('server/mobilePushRules.ts');
test('mobile token rejects browser endpoints and malformed input',()=>{assert.equal(rules.validMobileToken('ExpoPushToken[1234567890abc]'),true);for(const value of ['',null,'https://browser-push','ExpoPushToken[x]'])assert.equal(rules.validMobileToken(value),false);});
test('order messages have scoped IDs and no private address/phone',()=>{const message=rules.mobileOrderMessage({id:'order-1',userId:'owner-1',status:'out_for_delivery',phone:'private',address:'private'});assert.equal(message.channelId,'orders');assert.deepEqual(message.data,{eventId:'order:order-1:owner-1:OUT_FOR_DELIVERY',event:'OUT_FOR_DELIVERY',orderId:'order-1',userId:'owner-1',status:'out_for_delivery'});assert.equal(JSON.stringify(message).includes('private'),false);assert.equal(rules.mobileOrderMessage({id:'1',status:'preparing'}),null);assert.equal(rules.mobileOrderMessage({id:'1',userId:'u',status:'unknown'}),null);});
test('mobile routes authenticate and derive device owner from token, not body',async()=>{
 const calls=[],routes={};const pool={query:async(sql,params)=>{calls.push({sql,params});return {rows:[]};}};
 const server=load('server/mobilePush.ts',{'@shared/db':{pool},'./userAuth':{requireUser:()=>function auth(){}},'./mobilePushRules':rules});
 const old=process.env.MOBILE_PUSH_ENABLED;delete process.env.MOBILE_PUSH_ENABLED;
 server.registerMobilePushRoutes({get:(p,...handlers)=>routes['GET '+p]=handlers,post:(p,...handlers)=>routes['POST '+p]=handlers,delete:(p,...handlers)=>routes['DELETE '+p]=handlers});
 const response={code:200,status(c){this.code=c;return this;},json(){return this;},end(){}};
 const handlers=routes['POST /api/mobile/push/devices'];assert.equal(handlers[0].name,'auth');
 const req={body:{token:'ExpoPushToken[1234567890abc]',platform:'android',userId:'attacker-selected'},authenticatedUser:{userId:'actual-owner',exp:Math.floor(Date.now()/1000)+3600}};
 await handlers.at(-1)(req,response);assert.equal(response.code,503);assert.equal(calls.length,0);
 process.env.MOBILE_PUSH_ENABLED='true';await handlers.at(-1)(req,response);assert.equal(calls[0].params[1],'actual-owner');
 await routes['DELETE /api/mobile/push/devices'].at(-1)(req,response);assert.equal(calls[1].params[1],'actual-owner');assert.match(calls[1].sql,/user_id=\$2/);
 if(old===undefined)delete process.env.MOBILE_PUSH_ENABLED;else process.env.MOBILE_PUSH_ENABLED=old;
});

test('all requested native statuses have stable event identity and safe visible messages',()=>{
 const expected={pending:'ORDER_PLACED',confirmed:'ORDER_CONFIRMED',accepted_by_chef:'CHEF_ACCEPTED',preparing:'PREPARING',prepared:'FOOD_READY',out_for_delivery:'OUT_FOR_DELIVERY',delivered:'DELIVERED',cancelled:'CANCELLED',rejected:'REJECTED'};
 for(const [status,event] of Object.entries(expected)){const m=rules.mobileOrderMessage({id:'o',userId:'u',status});assert.equal(m.data.event,event);assert.ok(m.title&&m.body);assert.equal(m.ttl,3600);assert.equal(m.priority,'high');}
 assert.equal(rules.mobileOrderMessage({id:'o',userId:'u',status:'completed'}).data.eventId,rules.mobileOrderMessage({id:'o',userId:'u',status:'delivered'}).data.eventId);
});
