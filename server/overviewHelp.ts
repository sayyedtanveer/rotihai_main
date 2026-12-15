import type { Express, RequestHandler, Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import type { AuthenticatedAdminRequest } from "./adminAuth";
import { validateHostedQa } from "./hostedQaPolicy";


const input = z.object({
  expectedRevision: z.number().int().min(0).max(2147483646),
  action: z.enum(["hide","inherit"]),
  reason: z.enum(["compact-review","restore-default"]),
}).strict();
const publishingInput = input.extend({
  action:z.enum(["pause","inherit"]),
  reason:z.enum(["catalog-review","review-complete"]),
}).strict();

function verified(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== "production" || env.RENDER !== "true" || env.ROTIHAI_HOSTED_QA !== "true") return false;
  try { validateHostedQa(env); return true; } catch { return false; }
}

// Fixed path and fixed reason codes. No arbitrary settings, text, scope or actor inputs.
export function registerOverviewHelp(app: Express, pool: Pool, guard: RequestHandler, env = process.env) {
  if (!verified(env)) return;
  registerPreference(app,pool,guard,env,"overview-help");
  registerPreference(app,pool,guard,env,"vocabulary-publishing");
}

function registerPreference(app:Express, pool:Pool, guard:RequestHandler, env:NodeJS.ProcessEnv,
  feature:"overview-help"|"vocabulary-publishing") {
  const publishing = feature === "vocabulary-publishing";
  // SQL identifiers and literals below are fixed at registration, never supplied by clients.
  const schema = publishing ? "qa_vocabulary" : "qa_presentation";
  const route = "/api/admin/features/" + feature;
  const where = "scope='qa' AND feature='" + feature + "'";
  async function handle(req: AuthenticatedAdminRequest, res: Response) {
    res.set("Cache-Control","private, no-store");
    if (!verified(env)) return res.sendStatus(404);
    const actor = req.admin;
    if (!actor?.adminId || actor.role !== "super_admin" || actor.managed) return res.sendStatus(403);
    const write = req.method === "PATCH";
    const body = write ? (publishing ? publishingInput : input).safeParse(req.body) : null;
    const request = z.string().uuid().safeParse(req.get("Idempotency-Key"));
    if (Object.keys(req.query).length || (write && (!req.is("application/json") ||
        !body?.success || !request.success ||
        (body.data.action === "inherit") !== (body.data.reason === (publishing ? "review-complete" : "restore-default"))))) {
      return res.sendStatus(400);
    }
    try {
      const db = await pool.connect();
      let discard = false;
      try {
        await db.query("BEGIN");
        await db.query("SET LOCAL statement_timeout = '2500ms'");
        // Serialize first insert as well as updates, then recheck the session under lock.
        if (write && !publishing) await db.query("SELECT pg_advisory_xact_lock(732019, 3)");
        const authorized = await db.query(`SELECT 1 FROM public.admin_users a
          WHERE id=$1 AND role='super_admin' AND password_hash NOT LIKE 'temporary:%'
          AND to_jsonb(a)->>'access_disabled_at' IS NULL
          AND NOT coalesce((to_jsonb(a)->>'access_managed')::boolean,false)
          AND coalesce((to_jsonb(a)->>'session_version')::integer,0)=$2 FOR SHARE`,
          [actor.adminId,actor.sessionVersion ?? 0]);
        if (!authorized.rowCount) {
          await db.query("ROLLBACK");
          return res.sendStatus(403);
        }
        if (publishing) {
          const guardStatus = await db.query(`SELECT 1 FROM pg_trigger
            WHERE tgrelid='public.admin_settings'::regclass AND tgname='qa_vocabulary_publish'
            AND tgfoid='qa_vocabulary.guard_publish()'::regprocedure AND tgenabled IN ('O','A')`);
          if (!guardStatus.rowCount) throw Error("Guard unavailable");
        }
        const stored = (await db.query(
          `SELECT state,revision FROM ${schema}.preferences WHERE ${where} ${publishing && write ? "FOR UPDATE" : ""}`
        )).rows[0];
        if (publishing && !stored) throw Error("Missing publishing state");
        let current = stored ?? {state:"inherit",revision:0};
        if (write && body?.success && request.success) {
          const {action,reason,expectedRevision} = body.data;
          const prior = (await db.query(`SELECT actor,revision,new_state,reason
            FROM ${schema}.history WHERE ${where} AND request_id=$1`,[request.data])).rows[0];
          if (prior) {
            if (prior.actor !== actor.adminId || prior.revision !== expectedRevision+1 ||
                prior.new_state !== action || prior.reason !== reason) {
              await db.query("ROLLBACK");
              return res.sendStatus(409);
            }
          } else {
            if (current.revision !== expectedRevision || current.state === action) {
              await db.query("ROLLBACK");
              return res.sendStatus(409);
            }
            const values = [action,expectedRevision+1,actor.adminId,reason];
            await db.query(`INSERT INTO ${schema}.preferences
              (scope,feature,state,revision,actor,reason) VALUES ('qa','${feature}',$1,$2,$3,$4)
              ON CONFLICT (scope,feature) DO UPDATE SET state=$1,revision=$2,actor=$3,reason=$4,changed_at=now()`,values);
            await db.query(`INSERT INTO ${schema}.history
              (scope,feature,new_state,revision,actor,reason,old_state,request_id)
              VALUES ('qa','${feature}',$1,$2,$3,$4,$5,$6)`,[...values,current.state,request.data]);
            current = {state:action,revision:expectedRevision+1};
          }
        }
        const history = (await db.query(`SELECT revision,old_state,new_state,reason,changed_at
          FROM ${schema}.history WHERE ${where} ORDER BY revision DESC LIMIT 5`)).rows;
        const latest = history[0];
        if ((latest?.revision ?? 0) !== current.revision || (latest?.new_state ?? "inherit") !== current.state) throw Error("History unavailable");
        await db.query("COMMIT");
        return res.json({state:latest?.new_state ?? "inherit",revision:latest?.revision ?? 0,history});
      } catch {
        try { await db.query("ROLLBACK"); } catch { discard = true; }
        return res.sendStatus(503);
      } finally { db.release(discard); }
    } catch { return res.sendStatus(503); }
  }
  app.get(route,guard,handle);
  app.patch(route,guard,handle);
}
