const {Pool}=require('pg'),fs=require('fs'),crypto=require('crypto'),assert=require('assert/strict');
// Supplementary local test only. Never mutate a business table or reuse a live connection.
assert(process.argv[2]==="--check");
const config=process.argv[3]||".env";
const e=require('dotenv').parse(fs.readFileSync(config)),u=new URL(e.DATABASE_URL);
assert(['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname==='/rotihai'&&(u.port||'5432')==='5432'&&!e.RENDER&&!e.ROTIHAI_HOSTED_QA&&!process.env.RENDER&&!process.env.ROTIHAI_HOSTED_QA&&(!e.NODE_ENV||e.NODE_ENV==='development'));
assert(!u.searchParams.has("host")&&!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.PGOPTIONS);
u.hostname="127.0.0.1";u.port="5432";u.search="";u.searchParams.set("application_name","rotihai_local_qa");u.searchParams.set("options","-c search_path=public");
const pool=new Pool({connectionString:u.href,connectionTimeoutMillis:4000,max:1});
const q=async(s,a)=>(await pool.query(s,a)).rows;
async function main(){
 const [db]=await q("select current_database() db,host(inet_server_addr()) addr,inet_server_port() port");
 assert.deepEqual(db,{db:'rotihai',addr:'127.0.0.1',port:5432});
 const [s]=await q("select enabled from wa_settings where environment='local'");assert(s);
const cluster=require("child_process").execFileSync("C:/Program Files/PostgreSQL/17/bin/pg_controldata.exe",["C:/Program Files/PostgreSQL/17/data"],{encoding:'utf8',windowsHide:true}).match(/system identifier:\s*(\d+)/i)[1]
const role=decodeURIComponent(u.username)
const [verified]=await q("select system_identifier::text=$1 and current_user=$2 ok from pg_control_system()",[cluster,role])
assert(verified.ok)
const [{n}]=await q("select count(*)::int n from pg_constraint where conrelid='public.wa_checkouts'::regclass and convalidated and conname in ('wa_claim_pair','wa_order_consent')")
assert.equal(n,2,"schema")
assert.equal(s.enabled,false);
const c=await pool.connect();
try{
 const {transaction}=require("tsx/cjs/api").require("../server/direct/store.ts",__filename);
 const txPool={connect:async()=>({query:c.query.bind(c),release:()=>{}})};
 await c.query("CREATE TEMP TABLE checkout_fault (LIKE public.wa_checkouts INCLUDING CONSTRAINTS INCLUDING INDEXES INCLUDING DEFAULTS)");
 await c.query("CREATE TEMP TABLE order_fault AS SELECT id,billing_quote_id,billing_idempotency_key FROM public.orders WITH NO DATA");
 await c.query("CREATE UNIQUE INDEX ON order_fault(billing_idempotency_key)");
 const token=crypto.randomBytes(32).toString("hex"),cart=crypto.randomUUID(),connection=crypto.randomUUID(),quote=crypto.randomUUID(),id=crypto.randomUUID();
 await c.query("INSERT INTO pg_temp.checkout_fault(connection_id,conversation_id,cart_revision,session_version,capability_hash,expires_at,review_id,customer_id) VALUES($1,$2,1,2,$3,now()+interval '5 minutes',$4,'RH-DIRECT-TEST-ROLLBACK')",[connection,cart,token,quote]);
 const attempt=where=>transaction(txPool,async db=>{
  const {rows:[w]}=await db.query("SELECT * FROM pg_temp.checkout_fault WHERE capability_hash=$1 FOR UPDATE",[token]);
  if(w.order_id)return w.order_id;
  await db.query("INSERT INTO pg_temp.order_fault VALUES($1,$2,$3)",[id,w.review_id,"direct:"+w.id]);
  if(where===1)throw Error("after insert");
  await db.query("UPDATE pg_temp.checkout_fault SET order_id=$1,consent_at=now() WHERE id=$2",[id,w.id]);
  if(where===2)throw Error("after mapping");
  return id;
 });
 for(const point of [1,2]){
  await assert.rejects(attempt(point),point===1?/after insert/:/after mapping/);
  assert.equal((await c.query("SELECT * FROM pg_temp.order_fault")).rowCount,0);
  assert.equal((await c.query("SELECT * FROM pg_temp.checkout_fault WHERE order_id IS NULL AND consent_at IS NULL")).rowCount,1);
 }
 assert.equal(await attempt(0),id);assert.equal(await attempt(0),id);
 assert.equal((await c.query("SELECT * FROM pg_temp.order_fault")).rowCount,1);
 console.log("PASS: 2 rollbacks, retry and replay, one temporary order");
}finally{c.release(true)}
}
main().catch(e=>{console.log(e.code,e.name,e.stack.split("\n").filter(l=>l.includes("direct-rollback.cjs")).slice(0,2));process.exitCode=1}).finally(()=>pool.end())
