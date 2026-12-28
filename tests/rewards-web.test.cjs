const test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs');

function browser(){
 const store=new Map(),requests=[];
 const exports={};
 const localStorage={getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)};
 const window={location:{href:'https://example.test/?ref=abc&utm=campaign#menu'}};
 const history={replaceState(_,title,href){window.location.href=new URL(href,window.location.href).href;}};
 const api={post:async(url,body)=>{requests.push(url);return {data:{valid:body.referralCode!=='BAD',message:'Checked'}};}};
 const imports={react:{useEffect:effect=>effect()},'@tanstack/react-query':{useMutation:o=>o.mutationFn},'@/lib/apiClient':{default:api}};
 const source=fs.readFileSync('client/src/hooks/useApplyReferral.ts','utf8');
 new Function('exports','require','localStorage','window','history',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,key=>imports[key],localStorage,window,history);
 return {...exports,window,requests};
}
test('guest invitation survives account binding and refresh without crossing accounts',()=>{
 const h=browser();
 h.useInviteCapture(undefined,true);
 assert.equal(h.pendingInvite(),'');
 h.useInviteCapture();
 assert.equal(h.window.location.href,'https://example.test/?utm=campaign#menu');
 h.useInviteCapture('one');
 h.useInviteCapture('two');
 assert.equal(h.pendingInvite('one'),'ABC');
 assert.equal(h.pendingInvite('two'),'');
 assert.equal(h.pendingInvite(),'');
 h.window.location.href='https://example.test/?ref=other';
 h.useInviteCapture('one');
 assert.equal(h.pendingInvite('one'),'ABC');
});
test('only a validated invitation is saved by Apply and invalid replacement is rejected',async()=>{
 const h=browser();
 await h.useApplyReferral('buyer')(' abc ');
 await assert.rejects(h.useApplyReferral('buyer')('bad'));
 assert.equal(h.pendingInvite('buyer'),'ABC');
 assert.deepEqual(h.requests,['/api/referral/validate','/api/referral/validate']);
});
