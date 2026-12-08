import assert from "node:assert/strict";
import { db, pool, sql } from "../shared/db";
import { sendOperationsEmail } from "../server/emailService";
import { deliverOnboardingEmail } from "../server/onboardingNotifications";

async function main() {
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.username, "rotihai_ops_fixture");
  assert.equal(target.pathname, "/rotihai_ops_combined");
  const recipient = "reviewer@example.test";
  const settings = {
    recipients: [recipient], sender: "onboarding@example.test",
    start: "2026-01-01T00:00:00Z", adminOrigin: "https://admin.example.test",
  };
  const keys: string[] = [];
  const kinds = new Set<string>();
  process.env.RESEND_API_KEY = "isolated-provider-only";
  const nativeFetch = globalThis.fetch;
  let failNext = true;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://api.resend.com/emails");
    const key = new Headers(init?.headers).get("Idempotency-Key");
    assert.match(key ?? "", /^[a-f0-9]{64}$/);
    const message = JSON.parse(String(init?.body));
    const match = message.text.match(/https:\/\/admin\.example\.test\/admin\/onboarding-drafts\?view=(partner|rider)-readiness&case=([a-f0-9-]{36})/);
    assert.ok(match);
    assert.equal(message.to, recipient);
    assert.match(message.subject, /Application$/);
    keys.push(key!);
    if (failNext) {
      failNext = false;
      return new Response("synthetic outage", { status: 503 });
    }
    kinds.add(match[1]);
    return Response.json({ id: "isolated-provider-" + key });
  };
  try {
    await deliverOnboardingEmail(settings, sendOperationsEmail);
    const failed = (await db.execute(sql`SELECT case_id,revision,attempts,accepted_at,next_attempt_at>now() AS delayed
      FROM public.business_onboarding_email_deliveries WHERE recipient=${recipient} AND attempts=1`)).rows;
    assert.equal(failed.length, 1);
    assert.equal(failed[0].delayed, true);
    assert.equal(failed[0].accepted_at, null);
    await db.execute(sql`UPDATE public.business_onboarding_email_deliveries SET next_attempt_at=now()-interval '1 hour'
      WHERE recipient=${recipient} AND case_id=${failed[0].case_id} AND revision=${failed[0].revision}`);
    for (let attempt = 0; attempt < 12; attempt++) await deliverOnboardingEmail(settings, sendOperationsEmail);
    assert.equal(keys[1], keys[0]);
    assert.deepEqual([...kinds].sort(), ["partner", "rider"]);
    const accepted = (await db.execute(sql`SELECT count(*)::int AS sent,count(DISTINCT provider_id)::int AS unique_ids
      FROM public.business_onboarding_email_deliveries WHERE accepted_at IS NOT NULL`)).rows[0];
    assert.ok(Number(accepted.sent) >= 6);
    assert.equal(accepted.sent, accepted.unique_ids);
    assert.equal((await db.execute(sql`SELECT count(*)::int AS pending FROM public.business_onboarding_email_deliveries
      WHERE accepted_at IS NULL`)).rows[0].pending, 0);
    console.log("PASS isolated onboarding email failure, retry, stable idempotency, distinct Partner/Rider links and provider acceptance");
  } finally { globalThis.fetch = nativeFetch; }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
