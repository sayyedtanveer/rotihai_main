type Environment = Readonly<Record<string, string | undefined>>;

export function validateHostedQa(env: Environment): void {
  const reject = (reason: string): never => { throw new Error(`Hosted QA: ${reason}`); };
  if (env.ROTIHAI_HOSTED_QA !== "true") reject("explicit startup marker required");
  const ref = env.ROTIHAI_QA_SUPABASE_REF ?? "";
  const projectRef = /^[a-z0-9]{20}$/;
  const productionRefs = (env.ROTIHAI_PRODUCTION_SUPABASE_REFS ?? "").split(",").map(ref => ref.trim());
  if (!projectRef.test(ref) || productionRefs.some(value => !projectRef.test(value) || value === ref)) {
    reject("database project isolation is not configured");
  }
  const db = URL.parse(env.DATABASE_URL ?? "");
  if (!db || db.protocol !== "postgresql:" || db.hostname !== `db.${ref}.supabase.co` ||
      (db.port && db.port !== "5432") || db.pathname !== "/postgres" || !db.username || !db.password ||
      db.hash || db.searchParams.size !== 1 || db.searchParams.get("sslmode") !== "verify-full") {
    reject("database connection does not match the approved QA project and TLS policy");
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
  if (env.ENABLE_VITE !== "false" || env.ROTIHAI_LOCAL_QA_MODE ||
      env.ALLOW_PROD_DB_IN_DEV || env.ROTIHAI_ORDER_PAYMENT_PROVIDER || env.CASHFREE_ENV ||
      Object.entries(env).some(([key, value]) => value &&
        /^(?:CASHFREE|RESEND|VAPID|CLOUDINARY|TWILIO|MSG91|FIREBASE|FCM|EXPO|SMTP|RAZORPAY|WHATSAPP)_/.test(key))) {
    reject("live or unreviewed provider configuration is forbidden");
  }
}
