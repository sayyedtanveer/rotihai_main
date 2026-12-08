import dotenv from "dotenv";
import { validateHostedQa } from "./hostedQaPolicy";

// Hosted QA is quarantined until database and outbound-provider isolation is verified.
// The hosting service must set this marker before starting Node, not in a dotenv file.
if (Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA")) {
  validateHostedQa(process.env);
  throw new Error(
    "Hosted QA startup is blocked pending database, dispatch and provider isolation verification.",
  );
}

export const localQaMode = process.env.ROTIHAI_LOCAL_QA_MODE;
if (localQaMode) {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const expectedOptions = localQaMode === "preflight" ? "-c default_transaction_read_only=on -c search_path=public" : "-c search_path=public";
  if (process.env.NODE_ENV !== "development" || process.env.PORT !== "5002" ||
      !["preflight", "acceptance"].includes(localQaMode) ||
      !["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
      url.port !== "5432" || url.pathname !== "/rotihai" ||
      url.searchParams.get("options") !== expectedOptions ||
      url.searchParams.get("application_name") !== "rotihai_local_qa") {
    throw new Error("The local QA profile requires the verified RotiHai development database.");
  }
} else {
  dotenv.config();
}
