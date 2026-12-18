import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Runtime } from "./store";

const id = z.string().regex(/^[1-9]\d{4,23}$/);
export const completion = z
  .object({
    nonce: z.string().uuid(),
    code: z.string().min(1).max(4096),
    phone: id,
    account: id,
    coexist: z.boolean(),
  })
  .strict();

export function options(rt: Runtime, connection: string, env = process.env) {
  if (rt.env === "local" && !rt.pilot) return { mode: "demo" as const };
  if (
    rt.env !== "qa" ||
    !rt.pilot?.connections.includes(connection) ||
    !rt.allowed() ||
    env.DIRECT_EMBEDDED_SIGNUP !== "true" ||
    !id.safeParse(env.DIRECT_META_APP_ID).success ||
    !id.safeParse(env.DIRECT_META_CONFIG_ID).success
  )
    return { mode: "disabled" as const };
  return {
    mode: "embedded" as const,
    app: env.DIRECT_META_APP_ID,
    config: env.DIRECT_META_CONFIG_ID,
    coexist: env.DIRECT_META_COEXISTENCE === "true",
  };
}

// Proof is bound to the server-provisioned tenant. No transferable bearer token in the response.
export async function verifyAssets(
  rt: Runtime,
  c: any,
  value: z.infer<typeof completion>,
  transport: typeof fetch = fetch,
  env = process.env,
) {
  const config = options(rt, c.id, env);
  if (
    config.mode !== "embedded" ||
    !env.DIRECT_META_APP_SECRET ||
    (value.coexist && !config.coexist) ||
    !rt.pilot?.matches(c.id, c.chef_id, value.account, value.phone) ||
    c.phone_number_id !== value.phone ||
    c.business_account_id !== value.account
  )
    throw Error("binding");
  const root = "https://graph.facebook.com/v25.0/";
  async function request(path: string, init: RequestInit) {
    const r = await transport(root + path, { ...init, redirect: "error", signal: AbortSignal.timeout(4500) });
    if (!r.ok) throw Error("provider");
    return r.json();
  }
  const result = await request("oauth/access_token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: config.app!,
      client_secret: env.DIRECT_META_APP_SECRET,
      code: value.code,
    }),
  });
  if (typeof result.access_token !== "string" || !result.access_token) throw Error("credential");
  const auth = { headers: { Authorization: "Bearer " + result.access_token } };
  const granted = await request("me/permissions", auth);
  if (
    !["whatsapp_business_management", "whatsapp_business_messaging"].every((permission) =>
      granted.data?.some((r: any) => r.permission === permission && r.status === "granted"),
    )
  )
    throw Error("permission");
  const phones = await request(
    value.account + "/phone_numbers?fields=id,display_phone_number,code_verification_status",
    auth,
  );
  const owned = phones.data?.find(
    (p: any) => p.id === value.phone && p.code_verification_status === "VERIFIED",
  );
  const number = owned?.display_phone_number?.replace(/[ ()+-]/g, "");
  if (!/^[1-9]\d{6,14}$/.test(number ?? "")) throw Error("ownership");
  return {
    number,
    expires: result.expires_in ? new Date(Date.now() + Number(result.expires_in) * 1000) : null,
  };
}

export const challenge = () => randomUUID();
