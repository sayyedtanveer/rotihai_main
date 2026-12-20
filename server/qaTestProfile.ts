import { createHmac, randomInt } from "node:crypto";
import jwt from "jsonwebtoken";
import { hostedFeatures } from "./hostedQaPolicy";

const audience = "rotihai-qa-test-customer";
const origin = "https://rotihai-main-uzjl.onrender.com";

// This window is opt-in, bound to the QA deployment and checked on every use.
export function testWindow(env = process.env, now = Date.now()) {
  if (env.RENDER_GIT_BRANCH !== "qa" || env.RENDER_EXTERNAL_URL !== origin || !hostedFeatures(env)) return 0;
  if (env.WHATSAPP_CUSTOMER_OTP_ENABLED === "true" &&
      env.ROTIHAI_QA_KEEP_SYNTHETIC_LOGIN_WITH_OTP !== "true") return 0;
  try {
    const config = JSON.parse(env.QA_ANDROID_BUILDS || "{}").customer;
    const until = Math.min(Date.parse(config.testProfileUntil), Date.parse(config.expiry));
    return until > now && until <= now + 15*86400000 ? until : 0;
  } catch { return 0; }
}

function testKey(env: NodeJS.ProcessEnv) {
  return createHmac("sha256", env.JWT_SECRET!).update(audience).digest();
}

export function newTestNumber() {
  return "699" + String(randomInt(10000000)).padStart(7,"0");
}

export function issueTestSession(user:{id:string;phone:string;name:string}, env=process.env) {
  const until = testWindow(env);
  if (!until || !/^699\d{7}$/.test(user.phone)) throw Error("Test session unavailable");
  return "qat." + jwt.sign({ userId:user.id, phone:user.phone, name:user.name,
    exp:Math.floor(Math.min(until,Date.now()+7*86400000)/1000) },
    testKey(env), {algorithm:"HS256", audience});
}

export function readTestSession(token:string, env=process.env) {
  if (!token.startsWith("qat.") || !testWindow(env)) return null;
  try {
    const claims = jwt.verify(token.slice(4),testKey(env),{algorithms:["HS256"],audience});
    if (typeof claims==="string" || !claims.exp || !claims.userId || !/^699\d{7}$/.test(claims.phone)) return null;
    return {userId:claims.userId as string, phone:claims.phone as string, name:claims.name as string,
      qaTest:true as const, phoneVerified:true as const, referralSignup:true as const};
  } catch { return null; }
}

// A QA return pass can only be exchanged for a new test session. It is never
// accepted by verifyToken, by the OTP endpoints or outside this release window.
const returnAudience = "rotihai-qa-return";
export function issueReturnPass(user:{id:string;phone:string},env=process.env) {
  const until=testWindow(env);
  if(!until || !/^699\d{7}$/.test(user.phone))throw Error("Test profile unavailable");
  return "qar."+jwt.sign({userId:user.id,phone:user.phone,exp:Math.floor(until/1000)},
    testKey(env),{algorithm:"HS256",audience:returnAudience});
}

export function readReturnPass(pass:string,env=process.env) {
  if(!pass.startsWith("qar.") || !testWindow(env))return null;
  try {
    const claims=jwt.verify(pass.slice(4),testKey(env),{algorithms:["HS256"],audience:returnAudience});
    if(typeof claims==="string" || !claims.exp || typeof claims.userId!=="string" ||
      !claims.userId || !/^699\d{7}$/.test(claims.phone)) return null;
    return {userId:claims.userId as string,phone:claims.phone as string};
  } catch {return null;}
}
