import { createSecureContext } from "node:tls";
import type { Pool, PoolConfig } from "pg";
import { validateHostedQa } from "./hostedQaPolicy";

export function hostedQaPoolConfig(env = process.env): PoolConfig {
  validateHostedQa(env);
  // pg replaces explicit SSL options when sslmode is present in the URI.
  const databaseUrl = new URL(env.DATABASE_URL!);
  databaseUrl.search = "";
  const ca = env.ROTIHAI_QA_DB_CA_PEM?.trim();
  const ssl = { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
  try {
    createSecureContext(ssl);
  } catch {
    throw new Error("Hosted QA: invalid database CA certificate configuration");
  }
  return {
    connectionString: databaseUrl.href,
    ssl,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
    query_timeout: 6000,
  };
}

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

async function checkDatabase(pool: Pool) {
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

export function checkHostedQaDatabase(pool: Pool) {
  return checkDatabase(pool).catch(probeFailure);
}
