import { createServer } from "node:http";
import { Pool } from "pg";
import { validateHostedQa } from "./hostedQaPolicy";

validateHostedQa(process.env);
if (process.env.ROTIHAI_QA_SUPABASE_REF !== "sxbkqyuhmpvvnybvtttc") {
  throw new Error("Hosted QA: only the approved RotiHai QA project may start");
}
const port = Number(process.env.PORT ?? "10000");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Hosted QA: invalid listening port");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  max: 2,
});
pool.on("error", () => console.error("Hosted QA: idle database connection failed"));

function probeFailure(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  switch (code) {
    case "ENETUNREACH": case "EHOSTUNREACH": return "database network unreachable";
    case "ENOTFOUND": case "EAI_AGAIN": return "database DNS resolution failed";
    case "ETIMEDOUT": case "ECONNREFUSED": case "ECONNRESET": return "database transport failed";
    case "28P01": case "28000": return "database authentication rejected";
    case "3D000": return "database name rejected";
    case "42501": return "database permissions rejected";
    case "57014": return "database statement timed out";
    case "ERR_TLS_CERT_ALTNAME_INVALID": case "CERT_HAS_EXPIRED":
    case "SELF_SIGNED_CERT_IN_CHAIN": case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE": case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
      return "database TLS verification failed";
    default: return "database probe failed";
  }
}

async function checkDatabase() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const { rows } = await client.query(`SELECT
      current_database() = 'postgres' AS database_ok,
      current_setting('transaction_read_only') = 'on' AS readonly_ok,
      to_regclass('public.categories') IS NOT NULL
        AND to_regclass('public.chefs') IS NOT NULL
        AND to_regclass('public.products') IS NOT NULL
        AND to_regclass('public.product_variants') IS NOT NULL AS schema_ok`);
    if (rows[0]?.database_ok !== true) return "unexpected database identity";
    if (rows[0]?.readonly_ok !== true) return "read-only transaction could not be verified";
    if (rows[0]?.schema_ok !== true) return "required QA catalog tables were not found";
    return null;
  } finally {
    try {
      await client.query("ROLLBACK");
      client.release();
    } catch {
      client.release(true);
    }
  }
}

const startupFailure = await checkDatabase().catch(probeFailure);
if (startupFailure) {
  await pool.end();
  throw new Error(`Hosted QA: database read-only readiness check failed (${startupFailure})`);
}

createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" || req.url !== "/api/health") {
    res.writeHead(404).end(JSON.stringify({ error: "Not available in QA readiness mode" }));
    return;
  }
  const ok = await checkDatabase().catch(probeFailure) === null;
  res.writeHead(ok ? 200 : 503).end(JSON.stringify({ status: ok ? "ok" : "unavailable", mode: "qa-readiness" }));
}).listen(port, "0.0.0.0", () => console.log("Hosted QA readiness listener started"));
