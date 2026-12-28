// Disposable loopback cluster only. This process never reads an application DSN.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const bin='C:/Program Files/PostgreSQL/17/bin';
test('Rewards lifecycle on disposable PostgreSQL',{
 skip:!fs.existsSync(path.join(bin,'initdb.exe')),timeout:360000
},async t=>{
 assert.ok(!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.RENDER&&!process.env.ROTIHAI_HOSTED_QA);
 const prefix=path.join(require('node:os').tmpdir(),'rewards-');
 const probe=require("node:net").createServer();
 await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
 const port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const run=(name,args,timeout=45000)=>require("node:child_process").execFileSync(path.join(bin,name+'.exe'),args,{windowsHide:true,stdio:'ignore',timeout});
 const pw=crypto.randomBytes(24).toString("hex");
 // Windows can stall during cold cluster initialization. Never reuse a partial
 // cluster or retry a running database, a SQL statement or a test assertion.
 let data;
 for(const timeout of [45000,120000]){
   data=fs.mkdtempSync(prefix);
   const file=data+'.pw';
   fs.writeFileSync(file,pw,{flag:'wx',mode:0o600});
   try{
     run('initdb',['-D',data,'-U','fixture','-A','scram-sha-256','--pwfile='+file,'--no-locale','--no-sync','-E','UTF8'],timeout);
     break;
   }catch(error){
     if(error.code!=='ETIMEDOUT'||timeout!==45000)throw error;
     t.diagnostic('initdb timed out. Retrying once with a fresh disposable directory.');
   }finally{fs.unlinkSync(file)}
 }
 run('pg_ctl',['-D',data,'-l',path.join(data,'test.log'),'-o','-h 127.0.0.1 -p '+port,'-w','start']);
 let pool;
 t.after(async()=>{try{await pool?.end()}finally{run('pg_ctl',['-D',data,'-m','fast','-w','stop'])}});
 process.env.DATABASE_URL='postgresql://fixture:'+pw+'@127.0.0.1:'+port+'/postgres';
 const load=p=>require('tsx/cjs/api').require('../'+p+'.ts',__filename);
 const shared=load('shared/db'),orm=require('drizzle-orm'),schema=load('shared/schema');
 pool=shared.pool;
 assert.equal((await pool.query('show data_directory')).rows[0].data_directory.replaceAll('\\','/').toLowerCase(),data.replaceAll('\\','/').toLowerCase());

 const q=async sql=>(await pool.query(sql)).rows;
 await q(`CREATE TABLE referrals(id text primary key);
 CREATE TABLE orders(id text primary key, payment_status text default 'pending',status text default 'pending',expires_at timestamptz,coupon_code text default 'SAVE',total numeric default 155,wallet_amount_used numeric default 0);
 CREATE TABLE coupons(id text primary key,used_count integer default 0);
 CREATE TABLE coupon_usages(id text primary key,coupon_id text,user_id text not null,order_id text);
 CREATE TABLE order_gateway_attempts(order_id text,last_payment_state text);
 CREATE TABLE order_gateway_refunds(order_id text,state text,amount_paise integer);
 INSERT INTO coupons VALUES ('save',0);
 INSERT INTO coupon_usages VALUES ('old','save','buyer','prior');`);
 const migration=fs.readFileSync(path.join(__dirname,'../database/manual-migrations/rewards/01_rewards.sql'),'utf8');
 await q(migration);
 await q(migration);
 const state=async id=>(await q(`SELECT state FROM coupon_usages WHERE id='${id}'`))[0].state;
 const count=async ()=>(await q('SELECT used_count FROM coupons WHERE id=\'save\''))[0].used_count;
 assert.equal(await state('old'),'legacy');
 const {storage}=load('server/storage');
 await t.test('public selection omits private coupons and preserves Admin timestamps',async()=>{
   await q("INSERT INTO coupons(id,is_public) VALUES ('public',true)");
   const visible=await shared.db.select({id:schema.coupons.id}).from(schema.coupons).where(orm.eq(schema.coupons.isPublic,true));
   assert.deepEqual(visible,[{id:'public'}]);
   const parsed=schema.insertCouponSchema.parse({code:'PUBLIC',description:'Test',discountType:'fixed',discountValue:5,validFrom:'2026-01-01',validUntil:'2026-12-31',isPublic:true});
   assert.equal(parsed.isPublic,true);
   assert.equal(parsed.validUntil.toISOString(),'2026-12-31T18:29:59.999Z');
 });
 const coupon={id:'save',isActive:true,code:'SAVE',minOrderAmount:0,discountType:'percentage',discountValue:10,validFrom:new Date(0),validUntil:new Date(Date.now()+60000),usedCount:0};
 for(const [name,changes,expected] of [
   ['precision',{},15.5],['cap',{maxDiscount:9},9],['fixed',{discountType:'fixed'},10],
   ['zero',{discountValue:0},/no savings/],['minimum',{minOrderAmount:156},/Minimum/],
   ['expiry',{validUntil:new Date(0)},/expired/],['guest',{perUserLimit:1},/Verify/]
 ])await t.test(name,async()=>{
   const result=storage.evaluateCoupon({...coupon,...changes},155);
   if(typeof expected==='number')assert.equal((await result).discountAmount,expected);
   else await assert.rejects(result,expected);
 });
 const reserve=(id,limits={},user='test')=>shared.db.transaction(async tx=>{
   const [row]=await tx.select({usedCount:schema.coupons.usedCount}).from(schema.coupons).where(orm.eq(schema.coupons.id,'save')).for('update');
   await storage.evaluateCoupon({...coupon,...row,...limits},155,user,tx);
   await tx.execute(orm.sql`INSERT INTO orders(id) VALUES(${id})`);
   await tx.execute(orm.sql`INSERT INTO coupon_usages(id,order_id,coupon_id,user_id,state) VALUES(${id},${id},'save',${user},'reserved')`);
 });
 for(const limits of [{usageLimit:1},{perUserLimit:1}])await t.test('race '+JSON.stringify(limits),async()=>{
   const a=Object.keys(limits)[0],b=a+'2';
   const results=await Promise.allSettled([reserve(a,limits),reserve(b,limits,limits.usageLimit?'other':'test')]);
   assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
   assert.match(results.find(r=>r.status==='rejected').reason.message,/usage limit/);
   await q("UPDATE orders SET status='cancelled'");
   assert.equal(await state(results[0].status==='fulfilled'?a:b),'released');
 });
 for(const reason of ['failed','abandoned','expired'])await t.test(reason+' releases and delayed capture is rejected',async()=>{
   await reserve(reason);
   await q(reason==='expired'?"UPDATE orders SET status='expired' WHERE id='expired'":`INSERT INTO order_gateway_attempts VALUES('${reason}','${reason}')`);
   assert.equal(await state(reason),'released');
   await assert.rejects(q(`UPDATE orders SET payment_status='paid' WHERE id='${reason}'`),/payment review/);
 });
 await t.test('manual verification in progress keeps the reservation during review',async()=>{
   await reserve('manual');
   await q("UPDATE orders SET payment_status='pending_verification', expires_at=now()-interval '1 minute' WHERE id='manual'");
   assert.equal(await state('manual'),'reserved');
   await q("UPDATE orders SET payment_status='paid' WHERE id='manual'");
   assert.equal(await state('manual'),'consumed');
   await q("UPDATE orders SET status='cancelled' WHERE id='manual';INSERT INTO order_gateway_refunds VALUES ('manual','success',15500)");
   assert.equal(await state('manual'),'restored');
 });
 await t.test('confirmation replay, partial, full and duplicate refunds',async()=>{
   await reserve('ok');
   assert.equal(await count(),0);
   await Promise.all(['paid','confirmed'].map(p=>q(`UPDATE orders SET payment_status='${p}' WHERE id='ok'`)));
   assert.equal(await count(),1);
   await q("UPDATE orders SET status='delivered' WHERE id='ok';INSERT INTO order_gateway_refunds VALUES ('ok','success',500)");
   assert.equal(await state('ok'),'consumed');
   await q("UPDATE orders SET status='cancelled' WHERE id='ok'");
   assert.equal(await count(),1);
   await q("INSERT INTO order_gateway_refunds VALUES ('ok','success',15000);UPDATE order_gateway_refunds SET state='success'");
   assert.equal(await state('ok'),'restored');
   assert.equal(await count(),0);
 });
});

test('IST date-only boundary and explicit timestamps',()=>{
 const dates=require('tsx/cjs/api').require('../shared/couponDates.ts',__filename);
 assert.equal(dates.couponTimestamp('2026-12-31',true).toISOString(),'2026-12-31T18:29:59.999Z');
 assert.equal(dates.couponTimestamp('2027-01-01',false).toISOString(),'2026-12-31T18:30:00.000Z');
 assert.equal(dates.couponTimestamp('2027-01-01T00:01:00Z',true).toISOString(),'2027-01-01T00:01:00.000Z');
 assert.ok(Number.isNaN(dates.couponTimestamp('2027-02-29',true).getTime()));
});
