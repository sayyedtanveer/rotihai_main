import {createHmac} from "node:crypto";
import type {PoolClient} from "pg";
import {z} from "zod";

const runSchema=z.object({
 run:z.string().regex(/^[0-9a-f]{16}$/),cluster:z.string().regex(/^\d{15,22}$/),
 role:z.string().min(1),secret:z.string().regex(/^[0-9a-f]{64}$/),
 until:z.number().int(),fixtures:z.array(z.object({
  chef:z.enum(["RH-DIRECT-TEST-HOTEL-A","RH-DIRECT-TEST-HOTEL-B"]),
  connection:z.string().uuid(),partner:z.enum(["p1synthetica","p1syntheticb"]),
  customer:z.string().min(1),sender:z.string().regex(/^test-p3-[a-f0-9]{16}-[ab]$/),
  phone:z.string().regex(/^90000000\d\d$/)
 }).strict()).length(2)
}).strict();
export type LocalRun=z.infer<typeof runSchema>;
function ensure(ok:unknown):asserts ok {if(!ok)throw Error("Direct verification denied");}
export function readRun(e:NodeJS.ProcessEnv=process.env){
 if(e.DIRECT_LOCAL_PAYMENT_VERIFICATION!=="true")return;
 const run=runSchema.parse(JSON.parse(e.DIRECT_LOCAL_PAYMENT_RUN??"{}"));
 const url=new URL(e.DATABASE_URL!);
 ensure(e.NODE_ENV==="development"&&e.PORT==="5002"&&e.ROTIHAI_LOCAL_QA_MODE==="acceptance"&&
  e.DIRECT_LOCAL_CHECKOUT==="true"&&e.CUSTOMER_OTP_PROVIDER==="mock"&&/^\d{6}$/.test(e.CUSTOMER_OTP_MOCK_CODE??"")&&
  !Object.keys(e).some(k=>/^(RENDER|ROTIHAI_HOSTED_QA|CASHFREE|ROTIHAI_PAYMENT_|ROTIHAI_ORDER_PAYMENT_PROVIDER|ROTIHAI_MOCK_WEBHOOK|ROTIHAI_DEV_STATIC|ROTIHAI_QA_|ALLOW_PROD|PGHOST|PGSERVICE|PGOPTIONS|PGPORT|FCM|FIREBASE|TWILIO|WHATSAPP|META_|RESEND|TWO_FACTOR|SMTP|EXPO_ACCESS|GOOGLE_APPLICATION|.*PRODUCTION.*|.*PROXY$)/i.test(k)));
 ensure(["postgres:","postgresql:"].includes(url.protocol)&&url.hostname==="127.0.0.1"&&url.port==="5432"&&
  url.pathname==="/rotihai"&&decodeURIComponent(url.username)===run.role&&!url.hash&&
  Array.from(url.searchParams).length===2&&url.searchParams.get("application_name")==="rotihai_local_qa"&&
  url.searchParams.get("options")==="-c search_path=public");
 ensure(run.until>Date.now()&&run.until<=Date.now()+3600000);
 const secrets=[e.JWT_SECRET,e.DIRECT_SUBJECT_KEY,e.DIRECT_MOCK_SIGNING_SECRET,e.DIRECT_MOCK_VERIFY_TOKEN,run.secret];
 ensure(secrets.every(s=>s&&s.length>=32)&&new Set(secrets).size===secrets.length);
 for(const k of ["chef","connection","customer","partner","sender","phone"] as const)
  ensure(run.fixtures[0][k]!==run.fixtures[1][k]);
 ensure(run.fixtures.map(f=>f.phone).join(",")===e.CUSTOMER_OTP_MOCK_PHONES);
 for(const f of run.fixtures){
  const suffix=f.chef.slice(-1).toLowerCase();
  ensure(f.sender==="test-p3-"+run.run+"-"+suffix&&f.partner==="p1synthetic"+suffix&&f.customer==="RH-DIRECT-TEST-"+run.run+"-"+suffix);
 }
 return run;
}
export async function attest(client:Pick<PoolClient,"query">,run:LocalRun){
 const {rows}=await client.query(`SELECT system_identifier::text AS cluster,current_user AS role
 FROM pg_control_system(),wa_settings WHERE environment='local' AND current_database()='rotihai'
 AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=5432 AND current_schema()='public'
 AND (SELECT count(*) FROM pg_constraint WHERE conrelid='public.wa_checkouts'::regclass AND convalidated
 AND conname IN ('wa_claim_pair','wa_order_consent'))=2`);
 ensure(rows.length===1&&rows[0].cluster===run.cluster&&rows[0].role===run.role&&run.until>Date.now());
}
export function matchBinding(run:LocalRun,key:string,connection:string,chef:string,senderKey:string,user:string,phone:string){
 return run.fixtures.some(f=>f.customer===user&&f.phone===phone&&f.connection===connection&&f.chef===chef&&
  createHmac("sha256",key).update(connection+":"+f.sender).digest("hex")===senderKey);
}
export function localRequest(req:{socket:{remoteAddress?:string};headers:Record<string,unknown>}){
 const h=req.headers;
 return req.socket.remoteAddress==="127.0.0.1"&&h.host==="127.0.0.1:5002"&&
  (!h.origin||h.origin==="http://127.0.0.1:5002")&&!Object.keys(h).some(k=>/^(forwarded|x-forwarded|x-real-ip)/i.test(k));
}
