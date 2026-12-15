import { build, loadEnv } from "vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function qaLiveUpdates(settings) {
  const api = settings.VITE_API_URL;
  if (api !== "https://rotihai-main-uzjl.onrender.com") {
    throw new Error("This build is only for the approved QA service.");
  }
  if (settings.VITE_WS_URL !== undefined) {
    if (!settings.VITE_WS_URL.trim()) throw new Error("Check the empty live update address before switching builds.");
    return settings.VITE_WS_URL;
  }
  return api.replace(/^https:/,"wss:");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const settings = loadEnv("production",resolve("client"),"VITE_");
  const address = qaLiveUpdates(settings);
  await build({define:{"import.meta.env.VITE_WS_URL":JSON.stringify(address)}});
}
