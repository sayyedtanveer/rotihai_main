import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { businessOn } from "./businessSwitchState";
import { verifyPassword } from "./partnerAuth";
import { normalizeCustomerPhone, OtpError } from "./services/customerOtp";
import { createWorkforceEmailCodes, emailChallengeId, workforceEmail, workforceEmailEnabled } from "./services/workforceEmailCodes";

type Role = "partner" | "rider";
type EmailAccount = { id: string; email: string | null; password_hash: string };

export function workforceCodeAllowed(kind: Role) {
  return workforceEmailEnabled() && businessOn(kind === "partner" ? "partnerCode" : "riderCode");
}

export async function workforceEmailAvailable(kind: Role) {
  if (!workforceCodeAllowed(kind)) return false;
  const table = kind === "partner" ? "public.partner_users" : "public.delivery_personnel";
  const { rows } = await db.execute(sql`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass(${table}) AND attname='email_verified_at' AND NOT attisdropped) AS ready`);
  return rows[0]?.ready === true;
}

async function verifiedAccount(kind: Role, email: string) {
  const { rows } = await db.execute(kind === "partner"
    ? sql`SELECT id FROM public.partner_users WHERE lower(btrim(email))=${email} AND email_verified_at IS NOT NULL`
    : sql`SELECT id FROM public.delivery_personnel WHERE lower(btrim(email))=${email} AND email_verified_at IS NOT NULL`);
  return rows.length === 1 ? String(rows[0].id) : undefined;
}

const requestCode = z.object({
  email: workforceEmail,
  setup: z.object({ identifier: z.string().trim().min(1).max(50), password: z.string().min(1).max(128) }).strict().optional(),
}).strict();
const verifyCode = z.object({ challenge: emailChallengeId, code: z.string().regex(/^\d{6}$/) }).strict();
const unrecognized = () => new OtpError(401, "We could not verify those sign-in details.");

async function accountForSetup(kind: Role, identifier: string, password: string, email: string) {
  const { rows } = await db.execute(kind === "partner"
    ? sql`SELECT id,email,password_hash FROM public.partner_users WHERE username=${identifier.toLowerCase()}`
    : sql`SELECT id,email,password_hash FROM public.delivery_personnel
        WHERE regexp_replace(phone,'[^0-9]','','g') IN (${identifier},${"91" + identifier}) LIMIT 2`);
  const account = rows.length === 1 ? rows[0] as EmailAccount : undefined;
  if (!account || !await verifyPassword(password, account.password_hash) ||
      (account.email && account.email.trim().toLowerCase() !== email)) throw unrecognized();
  return account;
}

async function finishSetup(kind: Role, account: EmailAccount, email: string) {
  // The credential and email snapshot must still match when the code is used.
  await db.transaction(async tx => {
    const table = kind === "partner" ? sql`public.partner_users` : sql`public.delivery_personnel`;
    const updated = await tx.execute(sql`UPDATE ${table} SET email=${email}
      WHERE id=${account.id} AND password_hash=${account.password_hash} AND email IS NOT DISTINCT FROM ${account.email}
      RETURNING id`);
    if (!updated.rows.length) throw unrecognized();
    await tx.execute(sql`UPDATE ${table} SET email_verified_at=now() WHERE id=${account.id}`);
  });
}

export function registerWorkforceEmailSignIn(
  app: Express,
  path: string,
  kind: Role,
  signedIn: (req: Request, res: Response, id: string) => Promise<unknown>,
  options: { allowSetup?: boolean; originAllowed?: (req: Request) => boolean } = {},
) {
  const codes = createWorkforceEmailCodes<{ id: string; email: string; setup?: EmailAccount }>();
  const setupAttempts = new Map<string, { count: number; reset: number }>();

  function route(work: (req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
      res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
      try {
        if (options.originAllowed && !options.originAllowed(req)) throw new OtpError(403, "Open sign-in from the RotiHai website.");
        await work(req, res);
      } catch (error) {
        if (error instanceof OtpError) return res.status(error.status).json({ message: error.message });
        if (error instanceof z.ZodError) return res.status(400).json({ message: "Check your email address and verification code." });
        const databaseError = error as { code?: string; cause?: { code?: string } };
        if ((databaseError.cause?.code ?? databaseError.code) === "23505")
          return res.status(409).json({ message: "This email could not be linked. Contact RotiHai to check your registered email." });
        return res.status(503).json({ message: "Email sign-in is temporarily unavailable." });
      }
    };
  }

  app.get(path, route(async (_req, res) => res.json({ available: await workforceEmailAvailable(kind) })));
  app.post(path, route(async (req, res) => {
    if (!await workforceEmailAvailable(kind)) throw new OtpError(503, "Email sign-in is currently unavailable.");
    const input = requestCode.parse(req.body);
    const ip = req.ip ?? "";
    if (input.setup) {
      if (!options.allowSetup) throw new OtpError(400, "Set up email sign-in from your RotiHai dashboard login page.");
      const now = Date.now();
      for (const [key, record] of setupAttempts) if (record.reset <= now) setupAttempts.delete(key);
      const identifier = kind === "partner" ? input.setup.identifier.toLowerCase() : normalizeCustomerPhone(input.setup.identifier);
      for (const key of ["ip:" + ip, "account:" + identifier]) {
        const record = setupAttempts.get(key) ?? { count: 0, reset: now + 15 * 60_000 };
        if (record.count >= 8 || (!setupAttempts.has(key) && setupAttempts.size >= 4096))
          throw new OtpError(429, "Too many attempts. Wait a few minutes and try again.");
        setupAttempts.set(key, { ...record, count: record.count + 1 });
      }
      const setup = await accountForSetup(kind, identifier, input.setup.password, input.email);
      return res.json(await codes.send(input.email, ip, { id: setup.id, email: input.email, setup }));
    }
    const id = await verifiedAccount(kind, input.email);
    return res.json(await codes.send(input.email, ip, id ? { id, email: input.email } : null, true));
  }));
  app.post(path + "/verify", route(async (req, res) => {
    if (!workforceCodeAllowed(kind)) throw new OtpError(503, "Email sign-in is currently unavailable.");
    const input = verifyCode.parse(req.body);
    const result = codes.confirm(input.challenge, input.code, req.ip ?? "");
    if (result.setup) {
      await finishSetup(kind, result.setup, result.email);
    }
    if (await verifiedAccount(kind, result.email) !== result.id) throw unrecognized();
    return signedIn(req, res, result.id);
  }));
}
