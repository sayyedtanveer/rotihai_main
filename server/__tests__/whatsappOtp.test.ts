import { replaceChoices } from "../businessSwitchState";
import axios from "axios";
import express from "express";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import { HOSTED_QA_PROJECT_REF as ref } from "../hostedQaPolicy";
import { checkCustomerOtp, sendCustomerOtp } from "../services/customerOtp";

const original = process.env;
const phone = "9000000001";
const send = () => sendCustomerOtp(phone, false, "customer", "whatsapp");
beforeEach(() => {
  process.env = {
    NODE_ENV:"production", RENDER:"true", ENABLE_VITE:"false",
    ROTIHAI_HOSTED_QA:"true", ROTIHAI_QA_FEATURES_ENABLED:"true",
    ROTIHAI_QA_SUPABASE_REF:ref, ROTIHAI_PRODUCTION_SUPABASE_REFS:"a".repeat(20),
    DATABASE_URL:"postgresql://postgres:fake@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full",
    ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.invalid", JWT_SECRET:"synthetic-0123456789-abcdefghijklmnopqrstuvwxyz",
    ROTIHAI_QA_TEST_PHONES:phone+",9000000002", WHATSAPP_CUSTOMER_OTP_ENABLED:"true",
    WHATSAPP_PHONE_NUMBER_ID:"123456789", WHATSAPP_API_TOKEN:"fake"
  };
  replaceChoices(new Map([["customerCode",true],["whatsapp",true]]));
  jest.spyOn(global, "fetch").mockImplementation(async () => Response.json({messages:[{id:"wamid.fake"}]}));
});
afterEach(() => { process.env = original; jest.restoreAllMocks(); });

test("free QA sender uses its approved English Copy Code template only for allowed recipients", async () => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = "1487363457788833";
  await expect(sendCustomerOtp("9000000003",false,"customer","whatsapp")).rejects.toMatchObject({status:503});
  expect(fetch).not.toHaveBeenCalled();
  await send();
  const [url, options] = jest.mocked(fetch).mock.calls[0];
  expect(url).toBe("https://graph.facebook.com/v25.0/1487363457788833/messages");
  const {template} = JSON.parse(String(options?.body));
  expect(template.name).toBe("rotihai_login_otp0");
  expect(template.language.code).toBe("en");
  expect(template.components[1].parameters).toEqual(template.components[0].parameters);
});
test("uses one copy code, bound to customer phone and session", async () => {
  const c = await send();
  const [url,options] = jest.mocked(fetch).mock.calls[0];
  expect(url).toBe("https://graph.facebook.com/v25.0/123456789/messages");
  const payload = JSON.parse(String(options?.body));
  expect(payload.to).toBe("91"+phone);
  expect(payload.template.name).toBe("rotihai_login_otp");
  const [body,button] = payload.template.components;
  const code = body.parameters[0].text;
  expect(code).toMatch(/^\d{6}$/);
  expect(button).toEqual({type:"button",sub_type:"url",index:"0",parameters:body.parameters});
  expect(c).not.toHaveProperty("code");
  await expect(checkCustomerOtp("9000000002",code,c,false)).rejects.toMatchObject({status:400});
  await expect(checkCustomerOtp(phone,code,{...c,session:randomUUID()},false)).rejects.toMatchObject({status:400});
  await expect(checkCustomerOtp(phone,code,c,false,"partner")).rejects.toMatchObject({status:400});
  await expect(checkCustomerOtp(phone,code,c,false)).resolves.toBeUndefined();
});
test("rejects non-QA, paused, unapproved and non-customer delivery", async () => {
  await expect(sendCustomerOtp("9000000003",false,"customer","whatsapp")).rejects.toMatchObject({status:503});
  await expect(sendCustomerOtp(phone,false,"rider","whatsapp")).rejects.toMatchObject({status:503});
  delete process.env.ROTIHAI_HOSTED_QA;
  await expect(send()).rejects.toMatchObject({status:503});
  process.env.ROTIHAI_HOSTED_QA="true";
  replaceChoices(new Map([["customerCode",true]]));
  await expect(send()).rejects.toMatchObject({status:503});
  expect(fetch).not.toHaveBeenCalled();
});
test("ambiguous delivery cannot create a challenge or cause duplicate sends", async () => {
  jest.mocked(fetch).mockResolvedValueOnce(Response.json({}));
  await expect(send()).rejects.toMatchObject({status:502});
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("real HTTP login, fallback requires admin, cooldown and current WhatsApp challenge", async () => {
  const realFetch = jest.requireActual<typeof import("node:http")>("node:http").request;
  const app = express();
  app.use(express.json());
  registerCustomerOtpRoutes(app);
  const server = app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const port = (server.address() as AddressInfo).port;
  function post(action:string, body:object = {}) {
    return new Promise<{status:number; data:any}>((resolve,reject)=>{
      const req = realFetch({host:"127.0.0.1",port,path:"/api/user/otp/"+action,method:"POST",
        headers:{"content-type":"application/json"}},res=>{
        let raw="";
        res.on("data",part=>{raw+=part;});
        res.on("end",()=>resolve({status:res.statusCode!,data:JSON.parse(raw)}));
      });
      req.on("error",reject);
      req.end(JSON.stringify(body));
    });
  }
  try {
    let now = Date.now();
    jest.spyOn(Date,"now").mockImplementation(()=>now);
    process.env.TWO_FACTOR_API_KEY="synthetic-sms-key-0123456789";
    process.env.TWO_FACTOR_OTP_TEMPLATE="test-template";
    const sms=jest.spyOn(axios,"get").mockResolvedValueOnce({data:{Status:"Success",Details:randomUUID()}})
      .mockResolvedValueOnce({data:{Status:"Success",Details:"OTP Matched"}});
    expect((await post("options")).data).toEqual({preferred:"whatsapp",smsFallback:false});
    expect((await post("send",{phone,channel:"unexpected"})).status).toBe(400);
    expect((await post("send",{phone,channel:"default"})).status).toBe(409);
    const first=await post("send",{phone,channel:"whatsapp"});
    expect(first.status).toBe(200);
    const args={phone,channel:"sms",challengeId:first.data.challengeId};
    expect((await post("send",args)).status).toBe(403);
    const enable=()=>replaceChoices(new Map([["whatsapp",true],["customerCode",true],["customerSms",true]]));
    enable();
    expect((await post("options")).data.smsFallback).toBe(true);
    expect((await post("send",args)).status).toBe(429);
    now+=60000;
    expect((await post("options")).data.preferred).toBe("paused");
    enable();
    expect((await post("send",{...args,phone:"9000000002"})).status).toBe(403);
    expect((await post("send",{...args,challengeId:randomUUID()})).status).toBe(403);
    expect(sms).not.toHaveBeenCalled();
    const second=await post("send",args);
    expect(second.status).toBe(200);
    expect(second.data.challengeId).not.toEqual(args.challengeId);
    expect(sms).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    const verify={phone,code:"000001",challengeId:second.data.challengeId};
    expect((await post("verify",{...verify,challengeId:args.challengeId})).status).toBe(400);
    expect((await post("verify",verify)).data.user.id).toEqual("test-user");
    expect((await post("verify",verify)).status).toBe(400);
    // Start the provider-outage scenario in the next IP rate-limit window.
    now+=10*60_000;
    enable();
    jest.mocked(fetch).mockResolvedValueOnce(Response.json({}));
    const secondPhone="9000000002";
    const failed=await post("send",{phone:secondPhone,channel:"whatsapp",offerSms:true});
    expect(failed.status).toBe(502);
    expect(failed.data).not.toHaveProperty("challengeId");
    expect(failed.data.fallbackId).toEqual(expect.any(String));
    const ticket={phone:secondPhone,challengeId:failed.data.fallbackId};
    expect((await post("verify",{...ticket,code:"000001"})).status).toBe(400);
    expect((await post("send",{...ticket,channel:"sms"})).status).toBe(429);
    now+=60000;
    enable();
    sms.mockResolvedValueOnce({data:{Status:"Success",Details:randomUUID()}});
    expect((await post("send",{...ticket,channel:"sms"})).status).toBe(200);
    expect((await post("send",{...ticket,channel:"sms"})).status).toBe(403);
  } finally {
    server.close();
  }
});

import { randomUUID } from "node:crypto";
import { registerCustomerOtpRoutes } from "../customerOtpRoutes";
jest.mock("../storage", () => ({storage:{resolveVerifiedCustomer:async (value:string) =>
  ({user:{id:"test-user",phone:value,name:"test"},isNewUser:false})}}));

test("route accepts explicit WhatsApp selection and consumes a challenge exactly once", async () => {
  const handlers:Record<string,Function> = {};
  registerCustomerOtpRoutes({post:(path:string,handler:Function)=>{handlers[path]=handler}} as any);
  async function request(action:string, body:object) {
    const res = {json:jest.fn(),status:jest.fn(),setHeader:jest.fn()};
    res.status.mockReturnValue(res);
    await handlers["/api/user/otp/"+action]({ip:"::1",headers:{},get:()=>undefined,body},res);
    return res;
  }
  const result = await request("send",{phone,channel:"whatsapp"});
  const challenge = result.json.mock.calls[0][0];
  expect(Object.keys(challenge).sort()).toEqual(["challengeId","codeLength","retryAfterSeconds"]);
  const code = JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body)).template.components[0].parameters[0].text;
  const args = {phone,code,challengeId:challenge.challengeId};
  expect((await request("verify",args)).json.mock.calls[0][0].user.id).toBe("test-user");
  expect((await request("verify",args)).status).toHaveBeenCalledWith(400);
});

test.each(["rider","partner"] as const)("QA %s default onboarding uses the free sender only and binds the role", async purpose => {
  replaceChoices(new Map([["riderCode",true],["partnerCode",true],["whatsapp",true]]));
  process.env.WHATSAPP_PHONE_NUMBER_ID="1487363457788833";
  await expect(sendCustomerOtp("9000000003",false,purpose)).rejects.toMatchObject({status:503});
  expect(fetch).not.toHaveBeenCalled();
  const c=await sendCustomerOtp(phone,false,purpose);
  expect(c.mode).toBe("whatsapp");
  const payload=JSON.parse(String(jest.mocked(fetch).mock.calls[0][1]?.body));
  expect(payload.template.name).toBe("rotihai_login_otp0");
  const code=payload.template.components[0].parameters[0].text;
  await checkCustomerOtp(phone,code,c,false,purpose);
  for (const other of ["customer","partner","rider"] as const)
    if(other!==purpose) await expect(checkCustomerOtp(phone,code,c,false,other)).rejects.toMatchObject({status:400});
  process.env.WHATSAPP_PHONE_NUMBER_ID="123456789";
  await expect(sendCustomerOtp(phone,false,purpose)).rejects.toMatchObject({status:503});
  process.env.WHATSAPP_PHONE_NUMBER_ID="1487363457788833";
  replaceChoices(new Map([["riderCode",true],["partnerCode",true]]));
  await expect(sendCustomerOtp(phone,false,purpose)).rejects.toMatchObject({status:503});
  expect(fetch).toHaveBeenCalledTimes(1);
});
test.each(["customer","partner","rider"] as const)("all five synthetic QA recipients can verify as %s", async purpose => {
  const recipients=Array.from({length:5},(_,i)=>String(9000000010+i));
  process.env.ROTIHAI_QA_TEST_PHONES=recipients.join(",");
  process.env.WHATSAPP_PHONE_NUMBER_ID="1487363457788833";
  replaceChoices(new Map([["customerCode",true],["riderCode",true],["partnerCode",true],["whatsapp",true]]));
  for(const recipient of recipients) {
    const challenge=await sendCustomerOtp(recipient,false,purpose,purpose==="customer"?"whatsapp":"default");
    const message=JSON.parse(String(jest.mocked(fetch).mock.calls.at(-1)?.[1]?.body));
    expect(message.to).toBe("91"+recipient);
    await checkCustomerOtp(recipient,message.template.components[0].parameters[0].text,challenge,false,purpose);
  }
  expect(fetch).toHaveBeenCalledTimes(5);
});
