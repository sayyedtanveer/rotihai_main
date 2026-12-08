const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const source=fs.readFileSync('server/routes.ts','utf8'),tree=ts.createSourceFile('routes.ts',source,ts.ScriptTarget.Latest,true);let handler;
function visit(n){if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='post'&&ts.isStringLiteral(n.arguments[0])&&n.arguments[0].text==='/api/subscriptions/:id/renew')handler=n.arguments.at(-1).getText(tree);ts.forEachChild(n,visit);}visit(tree);assert.ok(handler);
for(const [frequency,days] of [['daily',1],['weekly',7],['monthly',30]])test('renewal uses '+frequency+' duration without changing price',async()=>{
 let created,countArgs,generated;
 const storage={getSubscription:async()=>({id:'old',userId:'owner',planId:'plan'}),getSubscriptionPlan:async()=>({id:'plan',frequency,price:120,deliveryDays:[]}),getUser:async()=>({id:'owner',name:'Fixture'}),createSubscription:async value=>(created={id:'new',...value}),getSubscriptionDeliveryLogs:async()=>[]};
 const code=ts.transpileModule('const handler='+handler+';',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return handler;';
 const fn=new Function('storage','calculateTotalDeliveries','generateSubscriptionDeliveryLogs','SUBSCRIPTION_STATUS','DEFAULT_DELIVERY_TIME','computeSlotCutoffInfo','console',code)(storage,(...args)=>(countArgs=args,args[2]),async(...args)=>{generated=args;},{PENDING:'pending'},'12:00',()=>{throw Error('unexpected slot');},{log(){},error(){}});
 let status;await fn({params:{id:'old'},authenticatedUser:{userId:'owner'}},{status(value){status=value;return this;},json(){}});
 assert.equal(status,201);assert.equal(countArgs[2],days);const expected=new Date(created.startDate);expected.setDate(expected.getDate()+days);assert.equal(created.endDate.getTime(),expected.getTime());assert.equal(created.finalAmount,120);assert.equal(created.isPaid,false);assert.equal(generated[3].getTime(),expected.getTime());
});

for(const scenario of ['inactive plan','missing slot','inactive slot'])test('renewal rejects '+scenario+' without creating a subscription',async()=>{
 let writes=0,status;
 const storage={getSubscription:async()=>({id:'old',userId:'owner',planId:'plan',deliverySlotId:scenario==='inactive plan'?null:'slot'}),getSubscriptionPlan:async()=>({id:'plan',frequency:'monthly',isActive:scenario!=='inactive plan'}),getUser:async()=>({id:'owner'}),getDeliveryTimeSlot:async()=>scenario==='missing slot'?undefined:{id:'slot',isActive:false},createSubscription:async()=>{writes++;}};
 const code=ts.transpileModule('const handler='+handler+';',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return handler;';
 const fn=new Function('storage','DEFAULT_DELIVERY_TIME','console',code)(storage,'12:00',{log(){},error(){}});
 await fn({params:{id:'old'},authenticatedUser:{userId:'owner'}},{status(value){status=value;return this;},json(){}});assert.equal(status,400);assert.equal(writes,0);
});
