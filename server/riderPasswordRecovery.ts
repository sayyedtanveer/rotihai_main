import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { hashPassword } from "./deliveryAuth";
import { OtpError } from "./services/customerOtp";
import { createWorkforceEmailCodes, emailChallengeId, workforceEmail } from "./services/workforceEmailCodes";
import { workforceEmailAvailable } from "./workforceEmailSignIn";
import { sendWorkforceSignInEmail } from "./emailService";
import { qaRecipientAllowed } from "./hostedQaPolicy";

const base = "/api/delivery/auth/password-recovery";
const requestBody = z.object({ email: workforceEmail }).strict();
const resetBody = z.object({
  challenge: emailChallengeId,
  code: z.string().regex(/^\d{6}$/),
  password: z.string().min(12).refine(value => Buffer.byteLength(value) <= 72),
}).strict();

async function recoveryAvailable() {
  if (!await workforceEmailAvailable("rider")) return false;
  const { rows } = await db.execute(sql`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.delivery_personnel'::regclass AND attname='password_reset_at' AND NOT attisdropped) AS ready`);
  return rows[0]?.ready === true;
}

export function registerRiderPasswordRecovery(app: Express) {
  const codes = createWorkforceEmailCodes<{ id: string; email: string; hash: string }>({ allowed: qaRecipientAllowed });
  function route(work: (req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
      res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
      try { await work(req, res); }
      catch (error) {
        if (error instanceof OtpError) return res.status(error.status).json({ message: error.message });
        if (error instanceof z.ZodError)
          return res.status(400).json({ message: "Check your email and code. Use a password of at least 12 characters and no more than 72 bytes." });
        return res.status(503).json({ message: "Password recovery is temporarily unavailable. Contact RotiHai for help." });
      }
    };
  }
  app.get(base, route(async (_req, res) => res.json({ available: await recoveryAvailable() })));
  app.post(base, route(async (req, res) => {
    if (!await recoveryAvailable()) throw new OtpError(503, "Password recovery is unavailable. Contact RotiHai for help.");
    const { email } = requestBody.parse(req.body);
    const { rows } = await db.execute(sql`SELECT id,password_hash FROM public.delivery_personnel
      WHERE lower(btrim(email))=${email} AND email_verified_at IS NOT NULL LIMIT 2`);
    const row = rows.length === 1 ? rows[0] : undefined;
    const account = row ? { id: String(row.id), email, hash: String(row.password_hash) } : null;
    return res.json(await codes.send(email, req.ip ?? "", account, true));
  }));
  app.post(base + "/reset", route(async (req, res) => {
    if (!await recoveryAvailable()) throw new OtpError(503, "Password recovery is unavailable. Contact RotiHai for help.");
    const { challenge, code, password } = resetBody.parse(req.body);
    const account = codes.confirm(challenge, code, req.ip ?? "");
    if (!qaRecipientAllowed("email", account.email)) throw new OtpError(400, "Request a new recovery code.");
    const hash = await hashPassword(password);
    const result = await db.execute(sql`UPDATE public.delivery_personnel
      SET password_hash=${hash},password_reset_at=clock_timestamp()
      WHERE id=${account.id} AND password_hash=${account.hash} AND lower(btrim(email))=${account.email}
        AND email_verified_at IS NOT NULL RETURNING id`);
    if (result.rows.length !== 1) throw new OtpError(409, "Your account details changed. Request a new code.");
    void sendWorkforceSignInEmail({
      to: account.email,
      subject: "Your RotiHai Rider password was changed",
      text: "Your Rider password was reset and prior sign-ins were ended. Contact your RotiHai administrator if you did not request this change.",
    }, "rider-password-reset:" + challenge).catch(() => {
      console.warn("Rider password reset notice could not be delivered");
    });
    return res.json({ reset: true });
  }));
}
