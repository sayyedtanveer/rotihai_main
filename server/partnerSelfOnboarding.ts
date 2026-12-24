import { startQaOtp, consumeQaOtp } from "./qaInvitationOtp";
import { managedChoices, businessOn, onBusinessSetup } from "./businessSwitchState";
import { Router } from "express";
import { workforceEmailFlag } from "./emailService";
import { hostedFeatures, pilotRuntime, onboardingRuntimeEnabled } from "./hostedQaPolicy";
import { randomBytes, randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { onboardingRequirements } from "./businessOnboardingPolicy";
import { digest, sealEvidence } from "./onboardingPrivateData";
import { hashPassword, requirePartner, verifyPassword, type AuthenticatedPartnerRequest } from "./partnerAuth";
import { checkCustomerOtp, normalizeCustomerPhone, OtpError, sendCustomerOtp } from "./services/customerOtp";

import { directLoopbackOtpRequest } from "./services/sharedDevOtp";
import { createWorkforceEmailCodes, emailChallengeId, workforceEmail } from "./services/workforceEmailCodes";
import { registerWorkforceEmailSignIn, workforceEmailAvailable } from "./workforceEmailSignIn";

export const applicationPath = "/api/business-operations/application";
// The QA SPA and API are on different sites. Keep the application session
// HTTP-only and scope cross-site cookies to the embedding site.
function applicationCookieOptions(req: Request) {
  return hostedFeatures() ? { sameSite: "none" as const, secure: true, partitioned: true } :
    { sameSite: "strict" as const, secure: req.secure };
}
export const applicationCookie = "rh_partner_application";
export const riderApplicationCookie = "rh_rider_application";
export const riderProviderReviewer = "rider_phone_otp";
export const providerReviewer = "partner_phone_otp";
const codeWindow = 5 * 60 * 1000;
const requestWindow = 15 * 60 * 1000;
const token = () => randomBytes(32).toString("hex");
const tokenInput = z.string().regex(/^[0-9a-f]{64}$/);
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,50}$/);
const registration = z.object({
  proof: tokenInput,
  businessType: z.enum(["home", "restaurant"]),
  categoryId: z.string().trim().min(1).max(160),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(255),
  username,
  password: z.string().min(12).max(64).refine(value => Buffer.byteLength(value) <= 72),
}).strict();

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Owner = { id: string; chef_id: string; case_id: string };
type Challenge = {
  phone: string;
  scope?: string;
  provider: Awaited<ReturnType<typeof sendCustomerOtp>> | NonNullable<ReturnType<typeof startQaOtp>>;
  expires: number;
  attempts: number;
  verified: boolean;
  pending: boolean;
};

export function selfOnboardingEnabled(kind: "partner" | "rider" = "partner") {
  return pilotRuntime() && onboardingRuntimeEnabled(process.env) &&
    (managedChoices() || ((kind === "rider" ? process.env.ROTIHAI_RIDER_SELF_ONBOARDING_ENABLED : process.env.ROTIHAI_PARTNER_SELF_ONBOARDING_ENABLED) === "true" &&
    process.env.ROTIHAI_BUSINESS_ONBOARDING_DRAFTS_ENABLED === "true" &&
    process.env.ROTIHAI_BUSINESS_ONBOARDING_ENABLED === "true")) &&
    /^[A-Za-z0-9+/]{43}=$/.test(process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY ?? "") &&
    (process.env.JWT_SECRET?.trim().length ?? 0) >= 32;
}

function emailRegistrationEnabled() {
  return workforceEmailFlag(process.env.ROTIHAI_WORKFORCE_EMAIL_REGISTRATION_ENABLED) && pilotRuntime();
}

async function emailRegistrationAvailable(kind: "partner" | "rider") {
  if (!emailRegistrationEnabled() || !await workforceEmailAvailable(kind)) return false;
  if (kind === "partner") return true;
  const { rows } = await db.execute(sql`SELECT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid=to_regclass('public.delivery_personnel') AND conname='delivery_contact_required_for_operations'
      AND convalidated) AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.delivery_personnel')
      AND attname='phone' AND NOT attnotnull AND NOT attisdropped) AS ready`);
  return rows[0]?.ready === true;
}

export function applicationOriginAllowed(req: Request) {
  const origin = req.get("Origin");
  if (!origin) return true;
  try {
    const candidate = new URL(origin);
    const configuredOrigin=(req.path.includes("/rider/") || req.query.kind==="rider") ? process.env.ROTIHAI_RIDER_APPLICATION_ORIGIN : process.env.ROTIHAI_PARTNER_APPLICATION_ORIGIN;
    if(!configuredOrigin && managedChoices() && hostedFeatures() &&
        process.env.ROTIHAI_QA_FRONTEND_ORIGINS?.split(",").map(v=>v.trim()).includes(candidate.origin)) return true;
    return candidate.origin === (req.path.includes("/rider/") || req.query.kind === "rider" ? process.env.ROTIHAI_RIDER_APPLICATION_ORIGIN : process.env.ROTIHAI_PARTNER_APPLICATION_ORIGIN) ||
      candidate.host === req.get("Host") && ["http:", "https:"].includes(candidate.protocol);
  } catch { return false; }
}

async function requireRegistrationSchema(connection: Pick<typeof db, "execute">) {
  const result = await connection.execute(sql`SELECT
    EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.products'::regclass
      AND attname='partner_catalog_pending' AND NOT attisdropped)
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.chefs'::regclass
      AND tgname='business_chef_guard_activation' AND tgenabled <> 'D')
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.chefs'::regclass
      AND tgname='partner_pickup_revision_guard' AND tgenabled <> 'D')
    AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.orders'::regclass
      AND tgname='partner_managed_kitchen_order_guard' AND tgenabled <> 'D') AS ready`);
  if (result.rows[0]?.ready !== true) throw new OtpError(503, "New registration is temporarily unavailable.");
}

function endpoint(work: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
    try {
      if (!applicationOriginAllowed(req)) throw new OtpError(403, "Open the application from the RotiHai application website.");
      await work(req, res);
    } catch (error) {
      if (error instanceof OtpError) return res.status(error.status).json({ message: error.message });
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Check the highlighted fields.", fields: error.issues.map(issue => String(issue.path[0])) });
      }
      const databaseError = error as { code?: string; cause?: { code?: string } };
      if ((databaseError.cause?.code ?? databaseError.code) === "23505") {
        return res.status(409).json({ message: "These account details are already in use. Continue your existing application or choose different sign-in details." });
      }
      return res.status(503).json({ message: "Application service is temporarily unavailable. Please try again." });
    }
  };
}

function loopback(req: Request) {
  if (process.env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true") return directLoopbackOtpRequest(req);
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") &&
    ["127.0.0.1", "localhost", "::1", "[::1]"].includes(req.hostname);
}

async function owner(tx: Tx, chefId: string, partnerId: string) {
  const { rows } = await tx.execute(sql`SELECT p.id,p.chef_id,c.id AS case_id
    FROM public.partner_users p JOIN public.business_onboarding_cases c ON p.chef_id=c.chef_id
    WHERE p.id=${partnerId} AND p.chef_id=${chefId}
    ORDER BY (c.state <> 'rejected') DESC,c.updated_at DESC,c.id DESC LIMIT 1`);
  if (!rows[0]) throw new OtpError(404, "There is no open application for this account.");
  return rows[0] as Owner;
}

async function issue(tx: Tx, record: Owner, handoff = false) {
  const value = token();
  const audience = (handoff ? "handoff:" : "partner:") + record.id;
  await tx.execute(sql`INSERT INTO public.business_onboarding_invites(token_digest,case_id,issued_by,expires_at)
    VALUES(${digest(value)},${record.case_id},${audience},now()+ make_interval(secs => ${handoff ? 120 : 86400}))`);
  return value;
}

function session(req: Request, res: Response, value: string, rider = false) {
  res.cookie(rider ? riderApplicationCookie : applicationCookie, value, {
    httpOnly: true, ...applicationCookieOptions(req),
    path: applicationPath, maxAge: 24 * 60 * 60 * 1000,
  });
  return res.json({ signedIn: true });
}

type RegistrationProof = { phone?: string; email?: string; state: { expires: number; pending: boolean } };
type ClaimProof = (proof: string) => RegistrationProof;
type PhoneTarget = { phone: string; scope: string };
type OwnerPhoneOtp = {
  target: (req: Request, phone: string) => Promise<PhoneTarget>;
  verified: (req: Request, phone: string, scope: string) => Promise<void>;
};

type AssistedOtp = {
  target: (req: Request) => Promise<{ phone: string; scope: string; caseId?: string; testOnly?: boolean }>;
  verified: (req: Request, phone: string, scope: string, test: boolean) => Promise<void>;
};

export function registerPartnerSelfOnboarding(app: Express, kind: "partner" | "rider" = "partner", assisted?: AssistedOtp, ownerPhone?: OwnerPhoneOtp) {
  const selfService = selfOnboardingEnabled(kind);
  if (!selfService && process.env.ROTIHAI_HOSTED_QA === "true" && !managedChoices()) {
    const late = Router();
    app.use(late);
    onBusinessSetup(() => registerPartnerSelfOnboarding(late as unknown as Express, kind, undefined, ownerPhone));
  }
  if (!selfService && !assisted) return;
  const rider = kind === "rider";
  const path = applicationPath + (rider ? "/rider" : "");
  const requireSchema = rider ? requireRiderSchema : requireRegistrationSchema;
  const challenges = new Map<string, Challenge>();
  const emailCodes = createWorkforceEmailCodes<string>({ partnerPurpose: rider ? undefined : "registration" });
  const emailProofs = new Map<string, { email: string; pending: boolean; expires: number }>();
  const claimProof: ClaimProof = proof => {
    const mobile = challenges.get(proof);
    const email = emailProofs.get(proof);
    const state = mobile?.verified && !mobile.scope ? mobile : email;
    if (!state || state.pending || state.expires <= Date.now() || (email && !emailRegistrationEnabled())) {
      throw new OtpError(401, "Verify your email or mobile number again to continue.");
    }
    state.pending = true;
    return { state, phone: mobile?.phone, email: email?.email };
  };
  const limits = new Map<string, { count: number; until: number }>();

  function limit(key: string, maximum: number, window = requestWindow) {
    const now = Date.now();
    for (const [id, item] of limits) if (item.until <= now) limits.delete(id);
    const item = limits.get(key) ?? { count: 0, until: now + window };
    if (item.count >= maximum || (!limits.has(key) && limits.size >= 4096)) {
      throw new OtpError(429, "Too many attempts. Please wait and try again.");
    }
    limits.set(key, { count: item.count + 1, until: item.until });
  }

  async function send(req: Request, phone: string, scope?: string, caseId?: string, testOnly = false) {
    if (rider || process.env.ROTIHAI_DEV_STATIC_OTP_ENABLED === "true") limit("resend:" + phone, 1, 30_000);
    limit("send-phone:" + phone, 3);
    const now = Date.now();
    for (const [id, item] of challenges) if (item.expires <= now) challenges.delete(id);
    if (challenges.size >= 1024) throw new OtpError(429, "Please wait and try again.");
    const id = token();
    const test = !rider && caseId && scope ? startQaOtp(caseId, phone, scope) : undefined;
    if (test === null || (testOnly && !test)) throw new OtpError(409, "Ask the QA administrator for a fresh test code.");
    const provider = test ?? await sendCustomerOtp(phone, loopback(req), kind);
    challenges.set(id, { phone, scope, provider, expires: Date.now() + codeWindow, verified: false, pending: false, attempts: 0 });
    return { challenge: id, ...(provider.mode === "whatsapp" ? { channel: "whatsapp" } : {}), ...(test ? { qaTest: true } : {}), expiresIn: codeWindow / 1000 };
  }

  async function verify(req: Request, complete: (item: Challenge) => Promise<unknown>, target?: { phone: string; scope: string }) {
    const key = tokenInput.parse(req.body?.challenge);
    const item = challenges.get(key);
    if (!item || item.scope !== target?.scope || (target && item.phone !== target.phone) ||
        item.expires <= Date.now() || item.attempts >= 5 || item.pending || item.verified) {
      throw new OtpError(400, "Request a fresh verification code.");
    }
    item.attempts++;
    item.pending = true;
    try {
      if (item.provider.mode === "qaInvitation") {
        if (rider || !target || !consumeQaOtp(item.provider.id, item.phone, target.scope, item.provider.nonce, req.body?.code))
          throw new OtpError(400, "Incorrect or expired QA code. Check with the QA administrator.");
      } else await checkCustomerOtp(item.phone, req.body?.code, item.provider, loopback(req), kind);
      if (item.expires <= Date.now()) throw new OtpError(400, "Request a fresh verification code.");
      const result = await complete(item);
      challenges.delete(key);
      return result;
    } finally {
      item.pending = false;
    }
  }

  if (assisted) {
    app.post(path + "/assisted/otp/send", endpoint(async (req, res) => {
      limit("send:" + req.ip, 8);
      const { phone, scope, caseId, testOnly } = await assisted.target(req);
      return res.json(await send(req, phone, scope, caseId, testOnly));
    }));
    app.post(path + "/assisted/otp/verify", endpoint(async (req, res) => {
      limit("verify:" + req.ip, 20);
      const target = await assisted.target(req);
      return res.json(await verify(req, async item => {
        await assisted.verified(req, item.phone, item.scope!, item.provider.mode === "qaInvitation");
        return { verified: true };
      }, target));
    }));
  }

  if (!selfService) return;

  if (ownerPhone) {
    app.post(path + "/contact/phone/send", endpoint(async (req, res) => {
      limit("send:" + req.ip, 8);
      const target = await ownerPhone.target(req, normalizeCustomerPhone(req.body?.phone));
      return res.json(await send(req, target.phone, target.scope));
    }));
    app.post(path + "/contact/phone/verify", endpoint(async (req, res) => {
      limit("verify:" + req.ip, 20);
      const target = await ownerPhone.target(req, normalizeCustomerPhone(req.body?.phone));
      return res.json(await verify(req, async item => {
        await ownerPhone.verified(req, item.phone, item.scope!);
        return { verified: true };
      }, target));
    }));
  }

  app.get(path + "/otp/email", endpoint(async (_req, res) => {
    return res.json({ available: await emailRegistrationAvailable(kind) });
  }));
  app.post(path + "/otp/email/send", endpoint(async (req, res) => {
    if (!businessOn(rider ? "riderJoin" : "partnerJoin")) throw new OtpError(403, "New registrations are paused.");
    if (!await emailRegistrationAvailable(kind)) throw new OtpError(503, "Email verification is currently unavailable.");
    await requireSchema(db);
    const email = workforceEmail.parse(req.body?.email);
    return res.json(await emailCodes.send(email, req.ip ?? "", email));
  }));
  app.post(path + "/otp/email/verify", endpoint(async (req, res) => {
    if (!emailRegistrationEnabled()) throw new OtpError(503, "Email registration is currently unavailable.");
    const id = emailChallengeId.parse(req.body?.challenge);
    const code = z.string().regex(/^\d{6}$/).parse(req.body?.code);
    const now = Date.now();
    for (const [key, record] of emailProofs) if (record.expires <= now) emailProofs.delete(key);
    if (emailProofs.size >= 1024) throw new OtpError(429, "Please wait and try again.");
    const email = emailCodes.confirm(id, code, req.ip ?? "");
    const proof = token();
    emailProofs.set(proof, { email, pending: false, expires: now + requestWindow });
    return res.json({ proof, email });
  }));

  registerWorkforceEmailSignIn(app, path + "/session/email-code", kind, async (req, res, id) => {
    const value = await db.transaction(async tx => {
      if (rider) return riderSession(tx, id);
      const account = (await tx.execute(sql`SELECT chef_id FROM public.partner_users WHERE id=${id}`)).rows[0];
      if (!account) throw new OtpError(401, "We could not verify those sign-in details.");
      return issue(tx, await owner(tx, String(account.chef_id), id));
    });
    return session(req, res, value, rider);
  }, { originAllowed: applicationOriginAllowed, allowSetup: true });

  app.get(path + "/start", endpoint(async (_req, res) => {
    if (!businessOn(rider ? "riderJoin" : "partnerJoin")) throw new OtpError(403, "New registrations are paused.");
    await requireSchema(db);
    if (rider) return res.json({ categories: [] });
    const { rows } = await db.execute(sql`SELECT id,name FROM public.categories ORDER BY display_order,name LIMIT 50`);
    return res.json({ categories: rows });
  }));
  app.post(path + "/otp/send", endpoint(async (req, res) => {
    if (!businessOn(rider ? "riderJoin" : "partnerJoin")) throw new OtpError(403, "New registrations are paused.");
    limit("send:" + req.ip, 8);
    await requireSchema(db);
    return res.json(await send(req, normalizeCustomerPhone(req.body?.phone)));
  }));
  app.post(path + "/otp/verify", endpoint(async (req, res) => {
    limit("verify:" + req.ip, 20);
    return res.json(await verify(req, async item => {
      const proof = token();
      challenges.set(proof, { ...item, pending: false, verified: true, expires: Date.now() + requestWindow });
      return { proof };
    }));
  }));

  if (rider) {
    registerRiderAccountRoutes(app, path, claimProof, proof => emailProofs.delete(proof), limit);
    return;
  }

  app.post(path + "/register", endpoint(async (req, res) => {
    if (!businessOn(path.endsWith("/rider")?"riderJoin":"partnerJoin")) throw new OtpError(403,"New registrations are paused.");
    limit("register:" + req.ip, 12);
    const input = registration.parse(req.body);
    const { state, phone, email } = claimProof(input.proof);
    try {
      if (email && email !== input.email) throw new OtpError(400, "Use the email address you just verified.");
      const passwordHash = await hashPassword(input.password);
      const value = await db.transaction(async tx => {
        await requireRegistrationSchema(tx);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:partner:" + (phone ?? email)},0))`);
        if (email && (await tx.execute(sql`SELECT id FROM public.partner_users WHERE lower(btrim(email))=${email} LIMIT 1`)).rows.length) {
          throw new OtpError(409, "This email already belongs to a Partner account. Continue your application or contact RotiHai.");
        }
        const known = (await tx.execute(sql`SELECT chef.id, p.id AS partner_id,p.username,p.password_hash,p.email
          FROM public.chefs chef LEFT JOIN public.partner_users p ON p.chef_id=chef.id
          WHERE regexp_replace(chef.phone,'[^0-9]','','g') IN (${phone ?? null},${phone ? "91" + phone : null}) LIMIT 2`)).rows;
        if (known.length) {
          const candidate = known[0];
          if (known.length === 1 && candidate.username === input.username && candidate.email === input.email &&
              typeof candidate.password_hash === "string" && await verifyPassword(input.password, candidate.password_hash)) {
            return issue(tx, await owner(tx, String(candidate.id), String(candidate.partner_id)));
          }
          throw new OtpError(409, "This number already belongs to a kitchen. Sign in to continue or contact RotiHai for an invitation.");
        }
        if (!(await tx.execute(sql`SELECT id FROM public.categories WHERE id=${input.categoryId} FOR SHARE`)).rows.length) {
          throw new OtpError(400, "Choose an existing food category.");
        }
        const id = randomUUID();
        const partnerId = randomUUID();
        await tx.execute(sql`INSERT INTO public.chefs
          (id,name,phone,description,image,rating,review_count,category_id,chef_type,is_active,onboarding_required)
          VALUES(${id},${input.name},${phone ?? null},'','','0',0,${input.categoryId},${input.businessType},false,true)`);
        await tx.execute(sql`INSERT INTO public.partner_users (id,chef_id,username,email,password_hash)
          VALUES(${partnerId},${id},${input.username},${input.email},${passwordHash})`);
        if (email) await tx.execute(sql`UPDATE public.partner_users SET email_verified_at=now() WHERE id=${partnerId}`);
        const requirements = onboardingRequirements({ kind: "partner", subjectId: id });
        await tx.execute(sql`INSERT INTO public.business_onboarding_cases(id,chef_id,requirements)
          VALUES(${id},${id},${JSON.stringify(requirements)}::jsonb)`);
        await tx.execute(sql`INSERT INTO public.business_onboarding_events(case_id,revision,action,to_state,actor_id)
          VALUES(${id},1,'create','draft',${partnerId})`);
        if (phone) await recordVerifiedMobile(tx, id, phone, partnerId, input.proof, providerReviewer);
        return issue(tx, { id: partnerId, chef_id: id, case_id: id });
      });
      if (email) emailProofs.delete(input.proof);
      return session(req, res, value);
    } finally {
      state.pending = false;
    }
  }));

  app.post(path + "/session", endpoint(async (req, res) => {
    limit("login:" + req.ip, 16);
    const input = z.object({ username, password: z.string().min(1).max(128) }).strict().parse(req.body);
    limit("login-user:" + input.username, 8);
    const value = await db.transaction(async tx => {
      const account = (await tx.execute(sql`SELECT id,chef_id,password_hash FROM public.partner_users
        WHERE username=${input.username}`)).rows[0];
      if (!account || !await verifyPassword(input.password, String(account.password_hash))) {
        throw new OtpError(401, "Check your username and password.");
      }
      return issue(tx, await owner(tx, String(account.chef_id), String(account.id)));
    });
    return session(req, res, value);
  }));

  app.post("/api/partner/onboarding/handoff", requirePartner(), endpoint(async (req, res) => {
    const { chefId, partnerId } = (req as AuthenticatedPartnerRequest).partner!;
    limit("handoff:" + partnerId, 12);
    const value = await db.transaction(async tx => issue(tx, await owner(tx, chefId, partnerId), true));
    return res.json({ handoff: value });
  }));

  app.post(path + "/session/handoff", endpoint(async (req, res) => {
    limit("exchange:" + req.ip, 16);
    const value = tokenInput.parse(req.body?.handoff);
    const issued = await db.transaction(async tx => {
      const row = (await tx.execute(sql`UPDATE public.business_onboarding_invites i SET revoked_at=now()
        FROM public.business_onboarding_cases c
        WHERE i.case_id=c.id AND i.token_digest=${digest(value)} AND i.issued_by LIKE 'handoff:%'
          AND i.revoked_at IS NULL AND i.expires_at>now()
        RETURNING i.issued_by,c.chef_id`)).rows[0];
      if (!row) throw new OtpError(401, "This app link expired. Open the application from your Partner app again.");
      return issue(tx, await owner(tx, String(row.chef_id), String(row.issued_by).slice("handoff:".length)));
    });
    return session(req, res, issued);
  }));
}


const riderRegistration = z.object({
  proof: tokenInput,
  name: z.string().trim().min(2).max(120),
  mode: z.enum(["bicycle", "motor_vehicle"]),
  password: registration.shape.password,
}).strict();

async function requireRiderSchema(connection: Pick<typeof db, "execute">) {
  const result = await connection.execute(sql`SELECT COUNT(*) = 3 AS ready
    FROM pg_trigger WHERE tgenabled IN ('O','A') AND (
      (tgrelid='public.delivery_personnel'::regclass AND tgname='business_rider_guard_activation')
      OR (tgrelid='public.orders'::regclass AND tgname='business_guard_order_dispatch')
      OR (tgrelid='public.subscription_delivery_logs'::regclass AND tgname='business_guard_subscription_dispatch')
    )`);
  if (result.rows[0]?.ready !== true) throw new OtpError(503, "Rider registration is temporarily unavailable.");
}

async function riderSession(tx: Tx, riderId: string) {
  const { rows } = await tx.execute(sql`SELECT id FROM public.business_onboarding_cases
    WHERE rider_id=${riderId} ORDER BY (state <> 'rejected') DESC,updated_at DESC,id DESC LIMIT 1`);
  if (!rows[0]) throw new OtpError(404, "There is no application for this delivery account.");
  const value = token();
  await tx.execute(sql`INSERT INTO public.business_onboarding_invites(token_digest,case_id,issued_by,expires_at)
    VALUES(${digest(value)},${rows[0].id},${"rider:" + riderId},now()+interval '1 day')`);
  return value;
}

async function riderAccounts(tx: Tx, phone: string) {
  return (await tx.execute(sql`SELECT id,password_hash FROM public.delivery_personnel
    WHERE regexp_replace(phone,'[^0-9]','','g') IN (${phone},${"91" + phone}) LIMIT 2`)).rows;
}

async function recordVerifiedMobile(tx: Tx, id: string, phone: string, actor: string, proof: string, reviewer: string) {
  const data = JSON.stringify(sealEvidence(Buffer.from(JSON.stringify({ mobile: phone })), `step:${id}:verified_mobile:1`));
  await tx.execute(sql`INSERT INTO public.business_onboarding_submissions(case_id,requirement,revision,sealed_data,submitted_by)
    VALUES(${id},'verified_mobile',1,${data}::jsonb,${actor})`);
  await tx.execute(sql`INSERT INTO public.business_onboarding_reviews
    (case_id,requirement,revision,outcome,provenance,reference_digest,reviewer_id)
    VALUES(${id},'verified_mobile',1,'verified','operational_review',${digest(proof)},${reviewer})`);
}

function registerRiderAccountRoutes(
  app: Express, path: string, claimProof: ClaimProof, consumeEmailProof: (proof: string) => void,
  limit: (key: string, maximum: number) => void,
) {
  app.post(path + "/register", endpoint(async (req, res) => {
    if (!businessOn(path.endsWith("/rider")?"riderJoin":"partnerJoin")) throw new OtpError(403,"New registrations are paused.");
    limit("register:" + req.ip, 12);
    const input = riderRegistration.parse(req.body);
    const { state, phone, email } = claimProof(input.proof);
    try {
      const value = await db.transaction(async tx => {
        await requireRiderSchema(tx);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"onboarding:rider:" + (phone ?? email)},0))`);
        if (email && (await tx.execute(sql`SELECT id FROM public.delivery_personnel WHERE lower(btrim(email))=${email} LIMIT 1`)).rows.length) {
          throw new OtpError(409, "This email already belongs to a delivery account. Continue your application or contact RotiHai.");
        }
        const accounts = phone ? await riderAccounts(tx, phone) : [];
        if (accounts.length) {
          if (accounts.length === 1 && await verifyPassword(input.password, String(accounts[0].password_hash))) {
            return riderSession(tx, String(accounts[0].id));
          }
          throw new OtpError(409, "This number already has a delivery account. Continue your application or contact RotiHai.");
        }
        const id = randomUUID();
        const passwordHash = await hashPassword(input.password);
        const requirements = onboardingRequirements({ kind: "rider", subjectId: id, mode: input.mode });
        await tx.execute(sql`INSERT INTO public.delivery_personnel
          (id,name,phone,email,password_hash,status,is_active,onboarding_required)
          VALUES(${id},${input.name},${phone ?? null},${email ?? null},${passwordHash},'offline',false,true)`);
        if (email) await tx.execute(sql`UPDATE public.delivery_personnel SET email_verified_at=now() WHERE id=${id}`);
        await tx.execute(sql`INSERT INTO public.business_onboarding_cases(id,rider_id,rider_mode,requirements)
          VALUES(${id},${id},${input.mode},${JSON.stringify(requirements)}::jsonb)`);
        await tx.execute(sql`INSERT INTO public.business_onboarding_events(case_id,revision,action,to_state,actor_id)
          VALUES(${id},1,'create','draft',${id})`);
        if (phone) await recordVerifiedMobile(tx, id, phone, id, input.proof, riderProviderReviewer);
        return riderSession(tx, id);
      });
      if (email) consumeEmailProof(input.proof);
      return session(req, res, value, true);
    } finally { state.pending = false; }
  }));

  app.post(path + "/session", endpoint(async (req, res) => {
    limit("login:" + req.ip, 16);
    const input = z.object({ phone: z.string(), password: z.string().min(1).max(128) }).strict().parse(req.body);
    const phone = normalizeCustomerPhone(input.phone);
    limit("login-phone:" + phone, 8);
    const value = await db.transaction(async tx => {
      const accounts = await riderAccounts(tx, phone);
      if (accounts.length !== 1 || !await verifyPassword(input.password, String(accounts[0].password_hash))) {
        throw new OtpError(401, "Check your mobile number and password.");
      }
      return riderSession(tx, String(accounts[0].id));
    });
    return session(req, res, value, true);
  }));

  app.delete(path + "/session", endpoint(async (req, res) => {
    const value = tokenInput.safeParse(req.cookies?.[riderApplicationCookie]);
    if (value.success) await db.execute(sql`UPDATE public.business_onboarding_invites SET revoked_at=now()
      WHERE token_digest=${digest(value.data)} AND issued_by LIKE 'rider:%' AND revoked_at IS NULL`);
    res.clearCookie(riderApplicationCookie, { path: applicationPath, httpOnly: true, ...applicationCookieOptions(req) });
    return res.json({ signedIn: false });
  }));
}
