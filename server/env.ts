import dotenv from "dotenv";
import { validateHostedQa } from "./hostedQaPolicy";

// This QA branch must fail closed on Render if its QA marker is missing.
export const hostedQaMode = process.env.RENDER === "true" || Object.hasOwn(process.env, "ROTIHAI_HOSTED_QA");
if (hostedQaMode) {
  validateHostedQa(process.env);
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
} else if (!hostedQaMode) {
  dotenv.config();
}
