const {Pool}=require('pg'),fs=require('fs'),crypto=require('crypto'),assert=require('assert/strict'),{spawn}=require('child_process'),bcrypt=require('bcryptjs');
const write=process.argv[2]==="--create-test-pair";
assert(write||process.argv[2]==="--check");
assert(fs.existsSync("dist/public/index.html"));
const config=process.argv[3]||".env";
const e=require('dotenv').parse(fs.readFileSync(config)),u=new URL(e.DATABASE_URL);
assert(['localhost','127.0.0.1'].includes(u.hostname)&&u.pathname==='/rotihai'&&(u.port||'5432')==='5432'&&!e.RENDER&&!e.ROTIHAI_HOSTED_QA&&!process.env.RENDER&&!process.env.ROTIHAI_HOSTED_QA&&(!e.NODE_ENV||e.NODE_ENV==='development'));
assert(!u.searchParams.has("host")&&!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.PGOPTIONS);
u.hostname="127.0.0.1";u.port="5432";u.search="";u.searchParams.set("application_name","rotihai_local_qa");u.searchParams.set("options","-c search_path=public");
const base='http://127.0.0.1:5002',random=()=>crypto.randomBytes(32).toString('hex'),sign=random(),key=random();
const env={NODE_ENV:'development',PORT:'5002',ROTIHAI_LOCAL_QA_MODE:'acceptance',DATABASE_URL:u.href,JWT_SECRET:random(),DIRECT_MOCK_SIGNING_SECRET:sign,DIRECT_MOCK_VERIFY_TOKEN:random(),DIRECT_SUBJECT_KEY:key,ENABLE_VITE:'false',VITE_API_URL:base};
for(const k of ['Path','PATH','SYSTEMROOT','USERPROFILE','TEMP','TMP','APPDATA','LOCALAPPDATA','ComSpec'])if(process.env[k])env[k]=process.env[k];
const pool=new Pool({connectionString:u.href,connectionTimeoutMillis:4000,max:1});
const q=async(s,a)=>(await pool.query(s,a)).rows;
const hotel=h=>"RH-DIRECT-TEST-HOTEL-"+h;
async function main(){
 const [db]=await q("select current_database() db,host(inet_server_addr()) addr,inet_server_port() port");
 assert.deepEqual(db,{db:'rotihai',addr:'127.0.0.1',port:5432});
 const [s]=await q('select * from wa_settings');assert.equal(s.environment,'local');
 // Other local mock connections remain outside the signed pair. Reject any other provider or environment.
 assert.equal((await q("select id from wa_connections where environment is distinct from 'local' or provider is distinct from 'mock'")).length,0);
const run=crypto.randomBytes(8).toString("hex"),fixtures=[],secret=random()
const cluster=require("child_process").execFileSync("C:/Program Files/PostgreSQL/17/bin/pg_controldata.exe",["C:/Program Files/PostgreSQL/17/data"],{encoding:'utf8',windowsHide:true}).match(/system identifier:\s*(\d+)/i)[1]
const role=decodeURIComponent(u.username)
const [verified]=await q("select system_identifier::text=$1 and current_user=$2 ok from pg_control_system()",[cluster,role])
assert(verified.ok)
const [{n}]=await q("select count(*)::int n from pg_constraint where conrelid='public.wa_checkouts'::regclass and convalidated and conname in ('wa_claim_pair','wa_order_consent')")
assert.equal(n,2,"schema")
if(write){ assert(!await fetch(base+'/api/health').catch(()=>null));
 await q("BEGIN");
}
try{
for(const h of ['A','B']){
 const j=h.toLowerCase(),customer='RH-DIRECT-TEST-'+run+'-'+j,chef=hotel(h)
 const [l]=await q("select * from wa_connections where chef_id=$1 and status='active' and provider='mock' and environment='local'",[chef]);assert(l)
 const [f]=await q("select '90000000'||lpad(x::text,2,'0') as phone from generate_series(10,99) x where not exists(select 1 from users where right(regexp_replace(phone,'[^0-9]','','g'),10)='90000000'||lpad(x::text,2,'0')) and not (\x2790000000\x27||lpad(x::text,2,\x270\x27)=any($1::text[])) limit 1",[fixtures.map(f=>f.phone)])
 const partner='p1synthetic'+j
 assert.equal((await q("select id from partner_users where id=$1 and chef_id=$2 and username=$1",[partner,chef])).length,1);
 assert(f);
 if(write) await q("insert into users(id,name,phone,password_hash) values($1,$1,$2,$3)",[customer,f.phone,await bcrypt.hash(random(),10)])
 fixtures.push({chef,connection:l.id,customer,phone:f.phone,sender:'test-p3-'+run+'-'+j,partner})
}
Object.assign(env,{DIRECT_LOCAL_PAYMENT_VERIFICATION:"true",DIRECT_LOCAL_PAYMENT_RUN:JSON.stringify({run,fixtures,secret,role,cluster,until:Date.now()+3400000}),DIRECT_LOCAL_CHECKOUT:"true",CUSTOMER_OTP_PROVIDER:"mock",CUSTOMER_OTP_MOCK_CODE:String(crypto.randomInt(100000,999999)),CUSTOMER_OTP_MOCK_PHONES:fixtures.map(f=>f.phone).join(',')})
if(!write){console.log("Local preflight passed. No rows created.");return;}
await q("COMMIT");
}catch(e){if(write)await q("ROLLBACK");throw e;}
const child=spawn(process.execPath,["--require","./scripts/direct-loopback.cjs","--import","tsx","server/index.ts"],{env,windowsHide:true,stdio:"ignore"});
console.log("Starting local test server. Open "+base+"/admin/direct after startup. Profile expires in 56 minutes.");
const timer=setTimeout(()=>child.kill(),3400000);
child.once("exit",code=>{clearTimeout(timer);process.exitCode=code||0;});
process.on("SIGINT",()=>child.kill());
}
main().catch(()=>{console.error("Local simulator preflight or launch failed. Check local fixtures, database, port and build.");process.exitCode=1}).finally(()=>pool.end());
