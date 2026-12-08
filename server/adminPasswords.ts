import { createHash, randomBytes } from "node:crypto";
import type { Express } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { hashPassword, verifyPassword } from "./adminAuth";
import { sendEmail } from "./emailService";
import { disconnectAdminClient } from "./websocket";

export const temporaryPrefix = "temporary:";
const newPassword = z.string().min(14).refine(value => Buffer.byteLength(value) <= 72);
const digest = (code:string) => createHash("sha256").update(code).digest("hex");

export function registerAdminPasswordRoutes(app:Express) {
  app.post("/api/admin/auth/forgot-password", async (req,res) => {
    const input = z.object({username:z.string().trim().min(1).max(50)}).safeParse(req.body);
    if (!input.success) return res.status(400).json({message:"Enter your Admin username."});
    if (!process.env.RESEND_API_KEY) return res.status(503).json({message:"Recovery email is unavailable. Contact your Super Admin."});
    try {
      const code = randomBytes(24).toString("base64url");
      const result = await db.execute<{email:string}>(sql`UPDATE public.admin_users SET reset_digest=${digest(code)},
        reset_expires_at=now()+interval '15 minutes' WHERE username=${input.data.username} AND access_disabled_at IS NULL
        AND role <> 'super_admin' AND (reset_expires_at IS NULL OR reset_expires_at <= now()+interval '13 minutes')
        RETURNING email`);
      const email = result.rows[0]?.email;
      if (email) void sendEmail({to:email,subject:"RotiHai Admin password recovery",
        html:"Enter this one-time code on the Admin password recovery page within 15 minutes. If you did not request it, you can ignore this email.<p><strong>"+code+"</strong></p>"}).catch(()=>console.error("Admin recovery email delivery failed"));
      return res.json({message:"If this account is eligible, a code will be sent to its registered email."});
    } catch { return res.status(503).json({message:"Password recovery is unavailable. Check the Admin recovery database setup."}); }
  });

  app.post("/api/admin/auth/finish-password", async (req,res) => {
    const input = z.discriminatedUnion("method",[
      z.object({method:z.literal("temporary"),username:z.string().max(50),currentPassword:z.string().min(1).max(72),newPassword}),
      z.object({method:z.literal("email"),code:z.string().regex(/^[A-Za-z0-9_-]{32}$/),newPassword}),
    ]).safeParse(req.body);
    if (!input.success) return res.status(400).json({message:"Check the code or temporary password. Use a new password of at least 14 characters and at most 72 bytes."});
    const data=input.data;
    try {
      const credential = data.method==="temporary" ? sql`username=${data.username} AND password_hash LIKE 'temporary:%'` :
        sql`reset_digest=${digest(data.code)} AND reset_expires_at > now()`;
      const result = await db.transaction(async tx=>{
        const account=(await tx.execute<{id:string;username:string;password_hash:string}>(sql`SELECT id,username,password_hash FROM public.admin_users
          WHERE ${credential} AND access_disabled_at IS NULL AND role <> 'super_admin' FOR UPDATE`)).rows[0];
        if (!account) return null;
        const hash=account.password_hash.replace(/^temporary:/,"");
        if (data.method==="temporary" && !await verifyPassword(data.currentPassword,hash)) return null;
        if (await verifyPassword(data.newPassword,hash)) return "reused" as const;
        const passwordHash=await hashPassword(data.newPassword);
        await tx.execute(sql`UPDATE public.admin_users SET password_hash=${passwordHash},
          session_version=session_version+1,access_revision=access_revision+1 WHERE id=${account.id}`);
        await tx.execute(sql`INSERT INTO public.admin_access_events(actor_id,actor_name,target_id,target_name,action,reason)
          VALUES(${account.id},${account.username},${account.id},${account.username},'password_changed',${data.method==="email"?"Verified email recovery":"Replaced temporary password"})`);
        return account;
      });
      if (!result) return res.status(400).json({message:"The credential is invalid or expired."});
      if (result==="reused") return res.status(400).json({message:"Choose a different password."});
      disconnectAdminClient(result.id);
      return res.json({message:"Password changed. Sign in with your new password."});
    } catch {return res.status(503).json({message:"Password change is unavailable. Check the Admin recovery database setup."});}
  });
}

