import { randomInt, randomUUID } from "node:crypto";
import { hostedFeatures } from "./hostedQaPolicy";
import { businessOn } from "./businessSwitchState";

type Grant = { phone: string; expires: number; code: string; nonce: string; scope?: string };
const grants = new Map<string, Grant>();
export function qaOtpAvailable() {
  return hostedFeatures() && businessOn("partnerCode", false);
}
function current(id: string) {
  const grant = grants.get(id);
  if (grant && grant.expires <= Date.now()) grants.delete(id);
  return grants.get(id);
}
export function qaTestContact(id: string) {
  return qaOtpAvailable() ? current(id)?.phone : undefined;
}
export function qaOtpExpiry(id: string) {
  return current(id)?.expires ?? 0;
}
// An explicit Super Admin selection authorizes one pending QA draft and its saved phone.
// No code is persisted, shared with the applicant endpoint or valid across restarts.
export function configureQaOtp(id: string, phone?: string) {
  if (!phone) { grants.delete(id); return { expires: 0 }; }
  if (!qaOtpAvailable()) throw Error("QA test codes unavailable");
  for (const key of grants.keys()) current(key);
  const code = String(randomInt(100000, 1000000));
  const expires = Date.now() + 300000;
  grants.set(id, { phone, expires, code, nonce: randomUUID() });
  return { expires, code };
}
export function startQaOtp(id: string, phone: string, scope: string) {
  const grant = current(id);
  if (!grant) return;
  if (!qaOtpAvailable() || grant.phone !== phone || (grant.scope && grant.scope !== scope)) return null;
  grant.scope = scope;
  grant.nonce = randomUUID();
  return { mode: "qaInvitation" as const, id, nonce: grant.nonce };
}
export function consumeQaOtp(id: string, phone: string, scope: string, nonce: string, code: unknown) {
  const grant = current(id);
  if (!grant || !qaOtpAvailable() || grant.phone !== phone || grant.scope !== scope ||
      grant.nonce !== nonce || grant.code !== code) return false;
  grants.delete(id);
  return true;
}
