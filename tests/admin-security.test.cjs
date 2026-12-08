const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript'),jwt=require('jsonwebtoken');
const secret='fixture-only-secret-with-at-least-32-characters';
function harness(account={id:'a',username:'Admin',email:'fixture@example.invalid',role:'super_admin'}, dependencies={}){
 const m={exports:{}};let unavailable=false;const env={JWT_SECRET:secret};const process={env};
 const code=ts.transpileModule(fs.readFileSync('server/adminAuth.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports','process',code)(n=>n==='./storage'?{storage:{getAdminById:async()=>{if(unavailable)throw Error('fixture');return account;}}}:Object.hasOwn(dependencies,n)?dependencies[n]:require(n),m,m.exports,process);
 const token=()=>jwt.sign({adminId:'a',role:'super_admin'},secret,{expiresIn:'1h'});
 return {api:m.exports,env,token,setAccount:v=>account=v,fail:()=>unavailable=true,request:async(t=token(),roles=['super_admin'],path='/api/admin/products',method='GET')=>{let status=200,passed=false;const req={headers:{authorization:'Bearer '+t},method,baseUrl:'',route:{path}},res={status(v){status=v;return this;},json(v){return v;}};await m.exports.requireAdmin(roles)(req,res,()=>passed=true);return {status,passed,req};}};
}
test('current role overrides old token; deleted and disabled accounts fail closed',async()=>{const h=harness();assert.equal((await h.request()).passed,true);h.setAccount({id:'a',username:'Admin',email:'fixture',role:'manager'});assert.equal((await h.request()).status,403);assert.equal((await h.request(h.token(),['manager'])).passed,true);for(const account of [null,{role:'super_admin',isActive:false},{role:'super_admin',disabled:true},{role:'super_admin',disabledAt:'today'}]){h.setAccount(account);assert.equal((await h.request()).status,401);}});
test('missing/default/short secrets cannot authorize or sign',async()=>{for(const value of [undefined,'admin-jwt-secret-change-in-production','short']){const h=harness();h.env.JWT_SECRET=value;assert.equal((await h.request()).status,503);assert.throws(()=>h.api.generateAccessToken({id:'a'}));assert.equal(h.api.verifyToken(h.token()),null);}});
test('forged expired malformed tokens and account outage fail safely',async()=>{const h=harness();for(const t of ['bad',jwt.sign({adminId:'a'},'wrong'),jwt.sign({adminId:'a'},secret,{expiresIn:-1}),jwt.sign({role:'super_admin'},secret)])assert.equal((await h.request(t)).status,401);h.fail();assert.equal((await h.request()).status,503);});
test('existing token format/expiry retained; bypass routes require super admin',()=>{const h=harness(),t=h.api.generateAccessToken({id:'a',username:'Admin',email:'fixture',role:'super_admin'});assert.equal(h.api.verifyToken(t).adminId,'a');const p=jwt.verify(t,secret);assert.equal(p.exp-p.iat,90*24*3600);const s=fs.readFileSync('server/adminRoutes.ts','utf8');for(const r of ['test-login','reset-password'])assert.ok(s.includes('app.post("/api/admin/auth/'+r+'", requireSuperAdmin()'));});
test('Admin stream authorization resolves current account independently of token role',async()=>{const h=harness();assert.equal((await h.api.authorizeAdminToken(h.token())).role,'super_admin');h.setAccount({id:'a',role:'manager',username:'Current',email:'fixture'});assert.equal((await h.api.authorizeAdminToken(h.token())).role,'manager');h.setAccount(null);assert.equal(await h.api.authorizeAdminToken(h.token()),null);const s=fs.readFileSync('server/websocket.ts','utf8');assert.ok(s.includes('await authorizeAdminToken(token)'));assert.ok(s.includes('ws.readyState !== WebSocket.OPEN'));});
test('role/deletion disconnect affects only the account Admin stream',()=>{const s=fs.readFileSync('server/websocket.ts','utf8'),start=s.indexOf('export function disconnectAdminClient'),end=s.indexOf('\n}',start)+2;const code=ts.transpileModule(s.slice(start,end).replace('export ',''),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return disconnectAdminClient;';let closed=0;const clients=new Map([['a',{id:'a',type:'admin',ws:{close:()=>closed++}}],['c',{type:'customer',ws:{close:()=>closed++}}]]);const disconnect=new Function('clients',code)(clients);disconnect('c');assert.equal(closed,0);disconnect('a');assert.equal(closed,1);assert.equal(clients.has('a'),false);const routes=fs.readFileSync('server/adminAccessRoutes.ts','utf8');assert.equal(routes.match(/disconnectAdminClient\(adminId\)/g)?.length,2);});

test('session revocation invalidates both token classes and refresh tokens cannot authorize a request',async()=>{
  const h=harness();
  const account={id:'a',username:'Admin',email:'fixture',role:'super_admin',sessionVersion:2};
  h.setAccount(account);
  assert.equal((await h.request()).status,401);
  const access=h.api.generateAccessToken(account);
  const refresh=h.api.generateRefreshToken(account);
  assert.equal((await h.request(access)).passed,true);
  assert.equal((await h.request(refresh)).status,401);
  assert.equal(h.api.adminSessionCurrent(account,h.api.verifyToken(refresh),'refresh'),true);
  h.setAccount({...account,sessionVersion:3});
  assert.equal(await h.api.authorizeAdminToken(access),null);
});

test('managed Admins authorize known grants on direct requests and fail closed otherwise', async () => {
  require('tsx/cjs');
  const registry=require('../shared/adminCapabilities.ts');
  const grants={'catalog.view':['Catalog Reader']};
  const account={id:'a',username:'Reader',email:'fixture',role:'managed',managed:true,sessionVersion:1};
  const h=harness(account,{
    '../shared/adminCapabilities':registry,
    './adminAccessPolicy':{managedAccess:async()=>grants,hasCapability:(_actor,key,access)=>Object.hasOwn(access,key)},
    '@shared/db':{db:{}},
  });
  const token=h.api.generateAccessToken(account);
  assert.equal((await h.request(token,[], '/api/admin/products')).passed,true);
  assert.equal((await h.request(token,[], '/api/admin/products','POST')).status,403);
  assert.equal((await h.request(token,['super_admin'],'/api/admin/access')).status,403);
  assert.equal((await h.request(token,[], '/api/admin/unknown')).status,403);
  delete grants['catalog.view'];
  assert.equal((await h.request(token,[], '/api/admin/products')).status,403);
});
