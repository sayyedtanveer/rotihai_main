const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const {sql}=require("drizzle-orm");
function fixture(account) {
  const handlers={}, writes=[], deliveries=[];
  const db={execute:async()=>({rows:account?[{email:"fixture@example.test"}]:[]}),transaction:async work=>work({
    execute:async query=>{writes.push(query);return {rows:account?[account]:[]};}
  })};
  const mocks={"@shared/db":{db,sql},"./adminAuth":{hashPassword:async()=>"hash",verifyPassword:async(value,hash)=>value===hash},
    "./emailService":{sendEmail:async message=>deliveries.push(message)},"./websocket":{disconnectAdminClient:()=>{}}};
  const output=ts.transpileModule(fs.readFileSync("server/adminPasswords.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m={exports:{}};
  new Function("require","exports","process",output)(name=>mocks[name]??require(name),m.exports,{env:{RESEND_API_KEY:"fixture"}});
  m.exports.registerAdminPasswordRoutes({post:(path,handler)=>handlers[path]=handler});
  return {writes,deliveries,request:async(path,body)=>{
    const res={code:200,status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
    await handlers["/api/admin/auth/"+path]({body},res);return res;
  }};
}
test("temporary password requires the current credential and a different replacement",async()=>{
 const f=fixture({id:"u",username:"u",password_hash:"temporary:temporary-password"});
 const body={method:"temporary",username:"u",currentPassword:"wrong",newPassword:"replacement-password"};
 assert.equal((await f.request("finish-password",body)).code,400);
 assert.equal((await f.request("finish-password",{...body,currentPassword:"temporary-password",newPassword:"temporary-password"})).code,400);
 assert.equal((await f.request("finish-password",{...body,currentPassword:"temporary-password"})).code,200);
 assert.equal(f.writes.length,5);
});
test("forgot password returns the same public response for eligible and unknown usernames",async()=>{
 const found=fixture({}),missing=fixture(null);
 assert.deepEqual((await found.request("forgot-password",{username:"eligible"})).data,(await missing.request("forgot-password",{username:"unknown"})).data);
 assert.equal(found.deliveries.length,1);
 assert.equal(missing.deliveries.length,0);
 assert.equal((await missing.request("finish-password",{method:"email",code:"A".repeat(32),newPassword:"replacement-password"})).code,400);
});

