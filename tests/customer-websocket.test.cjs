const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const source=fs.readFileSync('server/websocket.ts','utf8');
const start=source.indexOf('      if (type === "browser")'),end=source.indexOf('      } else if (type === "admin")',start);
const branch=source.slice(start,end)+'      }';
const code=ts.transpileModule(branch,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const connect=new Function('type','token','userId','orderId','verifyCustomerToken','ws','let clientId,customerUserId,customerOrderId;'+code+';return {clientId,customerUserId,customerOrderId};');
for(const type of ['browser','customer'])test(type+' stream derives identity from token, never supplied order ID',()=>{
 const verify=t=>t==='valid'?{userId:'owner'}:null;let closed=false;const ws={close(){closed=true;}};
 const valid=connect(type,'valid','owner','someone-elses-order',verify,ws);assert.equal(valid.customerUserId,'owner');assert.equal(valid.customerOrderId,undefined);
 const invalid=connect(type,null,'victim','victim-order',verify,ws);if(type==='customer'){assert.equal(closed,true);assert.equal(invalid,undefined);}else assert.equal(invalid.customerUserId,undefined);
});
test('order broadcast authorizes both existing channels by verified owner',()=>{
 const a=source.indexOf('      } else if (client.type === "customer" || client.type === "browser")'),b=source.indexOf('      } else if (client.type === "chef"',a);assert.ok(a>0);
 const body=source.slice(a,b).replace(/^      } else /,'')+'}';const js=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const send=new Function('client','order','message','console','let customerNotified=false,clientId="fixture";'+js);
 for(const type of ['browser','customer'])for(const userId of ['owner','other',undefined]){let count=0;send({type,userId,orderId:'order',ws:{send(){count++;}}},{id:'order',userId:'owner'},'event',{log(){}});assert.equal(count,userId==='owner'?1:0);}
});
