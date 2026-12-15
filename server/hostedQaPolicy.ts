import { managedChoices } from "./businessSwitchState";
type Environment = Readonly<Record<string, string | undefined>>;

export const HOSTED_QA_PROJECT_REF = "sxbkqyuhmpvvnybvtttc";
const QA_SESSION_POOLER_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";

export function hostedQaAgreementWritesEnabled(env: Environment): boolean {
  return verifiedHostedPilot(env, "ROTIHAI_QA_AGREEMENT_WRITES_ENABLED");
}

export function onboardingRuntimeEnabled(env: Environment): boolean {
  return ["development", "test"].includes(env.NODE_ENV ?? "") ||
    (env === process.env && managedChoices() && hostedFeatures(env)) ||
    verifiedHostedPilot(env, "ROTIHAI_QA_ONBOARDING_WRITES_ENABLED");
}

function verifiedHostedPilot(env: Environment, flag: string): boolean {
  if (env.RENDER !== "true" || env.NODE_ENV !== "production" ||
      env[flag] !== "true") return false;
  try {
    validateHostedQa(env);
    return true;
  } catch {
    return false;
  }
}

export function validateHostedQa(env: Environment): void {
  const reject = (reason: string): never => { throw new Error(`Hosted QA: ${reason}`); };
  if (env.ROTIHAI_HOSTED_QA !== "true") reject("explicit startup marker required");
  const ref = env.ROTIHAI_QA_SUPABASE_REF ?? "";
  const projectRef = /^[a-z0-9]{20}$/;
  const productionRefs = (env.ROTIHAI_PRODUCTION_SUPABASE_REFS ?? "").split(",").map(ref => ref.trim());
  if (ref !== HOSTED_QA_PROJECT_REF) reject("database project ref is not the approved QA project");
  if (productionRefs.some(value => !projectRef.test(value) || value === ref)) {
    reject("production project blocklist is missing, invalid, or overlaps QA");
  }
  const db = URL.parse(env.DATABASE_URL ?? "");
  if (!db || db.protocol !== "postgresql:") throw new Error("Hosted QA: expected a postgresql DATABASE_URL");
  const pooled = db.hostname === QA_SESSION_POOLER_HOST;
  if (!pooled && db.hostname !== `db.${ref}.supabase.co`) reject("database host is not approved");
  if (db.username !== (pooled ? `postgres.${ref}` : "postgres")) reject("database username does not match the approved endpoint");
  if (db.port !== "5432") reject("database port must be explicitly set to 5432");
  if (db.pathname !== "/postgres") reject("database name must be postgres");
  if (db.hash || db.searchParams.size !== 1 || db.searchParams.get("sslmode") !== "verify-full" ||
      env.NODE_TLS_REJECT_UNAUTHORIZED === "0") reject("database TLS must use verify-full with certificate verification enabled");
  if (!db.password) reject("database password is missing");
  try {
    decodeURIComponent(db.password);
  } catch {
    reject("database password has invalid URL encoding");
  }
  const jwt = env.JWT_SECRET ?? "";
  if (jwt.length < 32 || new Set(jwt).size < 12 || /placeholder|changeme|example|mysecret/i.test(jwt)) {
    reject("independent high-entropy JWT secret required");
  }
  const origins = (env.ROTIHAI_QA_FRONTEND_ORIGINS ?? "").split(",");
  if (origins.some(value => {
    const origin = URL.parse(value);
    return !origin || origin.protocol !== "https:" || origin.origin !== value ||
      origin.hostname === "rotihai.com" || origin.hostname.endsWith(".rotihai.com") || value.includes("*");
  })) reject("explicit HTTPS QA frontend origins required");
  if (env.ROTIHAI_QA_FEATURES_ENABLED === "true") {
    if (env.RENDER !== "true" || env.NODE_ENV !== "production" || env.ENABLE_VITE !== "false" ||
        env.ALLOW_PROD_DB_IN_DEV || env.ROTIHAI_LOCAL_QA_MODE || env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true" ||
        env.ROTIHAI_PAYMENT_PRODUCTION_DATABASE_URL || env.ROTIHAI_MOCK_WEBHOOK_SECRET ||
        Object.entries(env).some(([key,value]) => value && key.startsWith("CASHFREE_") &&
          !/^CASHFREE_(ENV|SANDBOX_(CLIENT_ID|CLIENT_SECRET|RETURN_ORIGIN|NOTIFY_URL))$/.test(key))) {
      reject("invalid hosted feature configuration");
    }
    const mode = env.ROTIHAI_ORDER_PAYMENT_PROVIDER;
    if (mode === "cashfree_sandbox" && env.ROTIHAI_QA_GPAY_SIMULATOR_ENABLED === "true") reject("disable GPay simulation for Cashfree sandbox");
    if (mode && mode !== "cashfree_sandbox" && mode !== "manual") reject("only sandbox payments supported");
    if (env.CASHFREE_ENV && env.CASHFREE_ENV !== "sandbox") reject("invalid gateway environment");
    if (mode === "cashfree_sandbox") {
      const webhook = env.CASHFREE_SANDBOX_NOTIFY_URL;
      if (env.CASHFREE_ENV !== "sandbox" || !env.CASHFREE_SANDBOX_CLIENT_ID?.trim() ||
          !env.CASHFREE_SANDBOX_CLIENT_SECRET?.trim() || !origins.includes(env.CASHFREE_SANDBOX_RETURN_ORIGIN ?? "") ||
          (webhook && (!env.RENDER_EXTERNAL_URL?.startsWith("https://") ||
            webhook !== env.RENDER_EXTERNAL_URL + "/api/payments/gateway/webhook"))) {
        reject("incomplete sandbox credentials or invalid QA return/webhook destination");
      }
    }
    return;
  }
  if (env.ENABLE_VITE !== "false" || env.ROTIHAI_LOCAL_QA_MODE ||
      env.ALLOW_PROD_DB_IN_DEV || env.ROTIHAI_ORDER_PAYMENT_PROVIDER || env.CASHFREE_ENV ||
      Object.entries(env).some(([key, value]) => value &&
        /^(?:CASHFREE|RESEND|VAPID|CLOUDINARY|TWILIO|MSG91|FIREBASE|FCM|EXPO|SMTP|RAZORPAY|WHATSAPP|EVOLUTION_GO)_/.test(key))) {
    reject("live or unreviewed provider configuration is forbidden");
  }
}

export function hostedFeatures(env: Environment = process.env) {
  return verifiedHostedPilot(env, "ROTIHAI_QA_FEATURES_ENABLED");
}

export function pilotRuntime(env: Environment = process.env) {
  return Object.hasOwn(env, "ROTIHAI_HOSTED_QA") ? hostedFeatures(env) :
    ["development","test"].includes(env.NODE_ENV ?? "");
}

export function hostedRestricted(env: Environment = process.env) {
  return Object.hasOwn(env, "ROTIHAI_HOSTED_QA") && !hostedFeatures(env);
}

export function qaRecipientAllowed(kind: "phone" | "email", recipient: string, env: Environment = process.env) {
  if (!Object.hasOwn(env, "ROTIHAI_HOSTED_QA")) return true;
  if (!hostedFeatures(env) || typeof recipient !== "string" || !recipient) return false;
  const list = kind === "phone" ? env.ROTIHAI_QA_TEST_PHONES : env.ROTIHAI_QA_TEST_EMAILS;
  const value = kind === "phone" ? recipient.replace(/[ ()+-]/g,"").replace(/^91(?=[0-9]{10}$)/,"") :
    recipient.trim().toLowerCase();
  if (kind === "phone" ? !/^[6-9][0-9]{9}$/.test(value) : !/^[^@,;<>\s]+@[^@,;<>\s]+$/.test(value)) return false;
  return !!list?.split(",").some(entry => entry.trim().toLowerCase() === value);
}

export function qaGpaySimulator(env: Environment = process.env) {
  return hostedFeatures(env) && env.ROTIHAI_QA_GPAY_SIMULATOR_ENABLED === "true" &&
    (!env.ROTIHAI_ORDER_PAYMENT_PROVIDER || env.ROTIHAI_ORDER_PAYMENT_PROVIDER === "manual");
}
