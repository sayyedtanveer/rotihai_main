import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {replaceChoices} from "../server/businessSwitchState";
import {HOSTED_QA_PROJECT_REF as ref} from "../server/hostedQaPolicy";
import {qaTestContact,configureQaOtp, startQaOtp, consumeQaOtp, qaOtpAvailable, qaOtpExpiry} from "../server/qaInvitationOtp";

test("only verified QA, scoped to saved contact and one invitation, expiring and revocable", t => {
  const before=process.env;
  t.after(()=>{process.env=before});
  process.env={NODE_ENV:"production",RENDER:"true",ENABLE_VITE:"false",ROTIHAI_HOSTED_QA:"true",
    ROTIHAI_QA_FEATURES_ENABLED:"true",ROTIHAI_QA_SUPABASE_REF:ref,ROTIHAI_PRODUCTION_SUPABASE_REFS:"x".repeat(20),
    ROTIHAI_QA_FRONTEND_ORIGINS:"https://qa.example.org",JWT_SECRET:randomBytes(40).toString("base64"),
    DATABASE_URL:"postgresql://postgres:fixture@db."+ref+".supabase.co:5432/postgres?sslmode=verify-full"};
  assert.equal(qaOtpAvailable(),false);
  replaceChoices(new Map([["partnerCode",true]]));
  assert.equal(startQaOtp("a","p","s"),undefined);
  const {code}=configureQaOtp("a","p");
  assert.equal(qaTestContact("a"),"p");
  assert.equal(qaTestContact("b"),undefined);
  assert.match(code!,/^\d{6}$/);
  assert.equal(startQaOtp("b","p","s"),undefined);
  assert.equal(startQaOtp("a","other","s"),null);
  const first=startQaOtp("a","p","s")!;
  assert.equal(startQaOtp("a","p","other"),null);
  const next=startQaOtp("a","p","s")!;
  assert.equal(consumeQaOtp("a","p","s",first.nonce,code),false);
  assert.equal(consumeQaOtp("a","p","s",next.nonce,"000000"),false);
  assert.equal(consumeQaOtp("a","p","s",next.nonce,code),true);
  assert.equal(consumeQaOtp("a","p","s",next.nonce,code),false);
  const again=configureQaOtp("a","p");
  const pending=startQaOtp("a","p","s")!;
  configureQaOtp("a");
  assert.equal(qaTestContact("a"),undefined);
  assert.equal(consumeQaOtp("a","p","s",pending.nonce,again.code),false);
  const expires=configureQaOtp("a","p").expires;
  const clock=t.mock.method(Date,"now",()=>expires);
  assert.equal(qaOtpExpiry("a"),0);
  clock.mock.restore();
  process.env.ROTIHAI_HOSTED_QA="false";
  assert.throws(()=>configureQaOtp("a","p"));
});
