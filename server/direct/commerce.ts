import type { Express, RequestHandler } from "express";
import type { AuthenticatedPartnerRequest } from "../partnerAuth";
import type { AuthenticatedAdminRequest } from "../adminAuth";
import { z } from "zod";
import { transaction, type Runtime } from "./store";
import {syncStatus,catalogEnabled,canInspectCatalog} from "./catalogWorker";
import {inspectCatalog,graph} from "./nativeCatalog";
import { digest } from "./protocol";
import { configSchema } from "./journey";
import { storefrontPath } from "../../shared/storefront";
import { options, completion, challenge, verifyAssets } from "./signup";
import { statement, statementReview, month, plan } from "./meter";
import { assignDefault, defaultState } from "./defaultPlan";

const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const prefs = z
  .object({
    opens: hour,
    closes: hour,
    supportFrom: hour,
    supportUntil: hour,
    notifications: z.boolean(),
    printColor: z.enum(["green","indigo","maroon"]).optional(),
    greeting: z
      .string()
      .trim()
      .regex(/^(Hi|Hello|Namaste|नमस्ते)$/),
    payment: z.literal("online"),
    delivery: z.literal("hotel-policy"),
  })
  .strict();
const command = z.discriminatedUnion("action", [
  z.object({action:z.literal("meta"),period:z.string().regex(/^20\d\d-(0[1-9]|1[012])$/),
    paise:z.number().int().min(0).max(100000000),reference:z.string().regex(/^[A-Za-z0-9_.-]{5,80}$/)}).strict(),
  z.object({ action: z.literal("begin"), authorization: z.literal(true) }).strict(),
  z.object({ action: z.literal("finish"), proof: completion }).strict(),
  z
    .object({
      action: z.literal("profile"),
      config: configSchema,
      preferences: prefs,
      version: z.number().int().nonnegative(),
    })
    .strict(),
  z.object({ action: z.literal("lifecycle"), status: z.enum(["paused", "active", "revoked"]) }).strict(),
  z.object({ action: z.literal("plan"), terms: plan }).strict(),
  z
    .object({
      action: z.literal("entry"),
      period: z.string().regex(/^20\d\d-(0[1-9]|1[012])$/),
      kind: z.enum(["payment", "credit", "refund", "cost"]),
      paise: z.number().int().positive().max(100000000),
    })
    .strict(),
]);
export function commerce(app: Express, rt: Runtime, admins: RequestHandler[], partners: RequestHandler[]) {
  app.get("/api/admin/whatsapp/commerce/:id/catalog",...admins,async(req,res)=>{
    res.set("Cache-Control","no-store");
    if(!canInspectCatalog(rt)||!(req as AuthenticatedAdminRequest).admin?.adminId||
      !z.string().uuid().safeParse(req.params.id).success)return res.sendStatus(403);
    try{
      const {rows:[c]}=await rt.pool.query(`SELECT id,chef_id,business_account_id,phone_number_id FROM wa_connections
        WHERE id=$1 AND environment='qa' AND provider='meta_qa' AND shared_qa AND status='active' AND revoked_at IS NULL`,[req.params.id]);
      if(!c||!rt.pilot?.matches(c.id,c.chef_id,c.business_account_id,c.phone_number_id))return res.sendStatus(403);
      const token=process.env.DIRECT_CATALOG_TOKEN||"";
      const check=await inspectCatalog(c.business_account_id,c.phone_number_id,graph(token),graph(token,fetch,"v27.0"));
      return res.json({...check,connection:c.id,phone:c.phone_number_id,waba:c.business_account_id});
    }catch{return res.sendStatus(503);}
  });
  app.post("/api/admin/whatsapp/commerce/default", ...admins, async(req,res)=>{
    const actor=(req as AuthenticatedAdminRequest).admin?.adminId;
    if(!actor||!rt.allowed())return res.sendStatus(403);
    const input=z.object({enabled:z.boolean(),revision:z.string().uuid().nullable()}).strict().safeParse(req.body);
    const key=z.string().uuid().safeParse(req.get("Idempotency-Key"));
    if(!input.success||!key.success)return res.sendStatus(400);
    try {
      const status=await transaction(rt.pool,async db=>{
        const lock=await db.query("SELECT 1 FROM wa_settings WHERE environment=$1 FOR UPDATE",[rt.env]);
        if(!lock.rowCount)return 503;
        const current=await defaultState(db,rt.env);
        const hash=digest(rt.key,JSON.stringify(input.data));
        const prior=(await db.query("SELECT request_hash,actor FROM wa_audit WHERE correlation=$1",[key.data])).rows[0];
        if(prior)return prior.actor===actor && prior.request_hash===hash ? 200 : 409;
        if(current.revision!==input.data.revision)return 409;
        await db.query(`INSERT INTO wa_audit(actor,action,correlation,before_state,after_state,request_hash)
          VALUES($1,$2,$3,$4,$5,$6)`,[actor,"direct_default_india_"+rt.env,key.data,
          current.enabled?"india_v1":"off",input.data.enabled?"india_v1":"off",hash]);
        return 200;
      });
      return res.sendStatus(status);
    }catch{return res.sendStatus(503)}
  });
  for (const staff of [true, false]) {
    const root = "/api/" + (staff ? "partner" : "admin") + "/whatsapp/commerce";
    const guards = staff ? partners : admins;
    const handle =
      (write: boolean): RequestHandler =>
      async (req, res) => {
        res.set("Cache-Control", "no-store");
        const p = staff ? (req as AuthenticatedPartnerRequest).partner : undefined;
        const actor = staff ? p?.partnerId : (req as AuthenticatedAdminRequest).admin?.adminId;
        if (!actor || (staff && !p?.chefId) || !rt.allowed()) return res.sendStatus(403);
        if (
          rt.verification &&
          staff &&
          !rt.verification.fixtures.some((f) => f.partner === actor && f.chef === p?.chefId)
        )
          return res.sendStatus(403);
        const period = req.query.period ?? month();
        const connection = req.params.id;
        if (
          typeof period !== "string" ||
          (req.query.after !== undefined && req.query.after !== "" && !z.string().uuid().safeParse(req.query.after).success) ||
          !/^20\d\d-(0[1-9]|1[012])$/.test(period) ||
          (connection && !z.string().uuid().safeParse(connection).success)
        )
          return res.sendStatus(400);
        const parsed = command.safeParse(req.body),
          rid = req.get("Idempotency-Key");
        if (write && (!parsed.success || !z.string().uuid().safeParse(rid).success))
          return res.sendStatus(400);
        const input = write ? parsed.data : undefined;
        if (
          input &&
          (staff ? ["plan", "entry","meta"].includes(input.action) : ["begin", "finish"].includes(input.action))
        )
          return res.sendStatus(403);
        try {
          const result = await transaction(rt.pool, async (db) => {
            const scope = rt.pilot?.connections ?? rt.verification?.fixtures.map((f) => f.connection) ?? null;
            const data = await db.query(
              `SELECT c.id,c.chef_id,c.status,c.phone_number_id,c.business_account_id,c.journey_config,
        c.journey_revision,h.name,x.preferences,x.verified_number,x.validated_at,x.expires_at,x.demo,
        x.nonce,x.nonce_actor,x.nonce_until FROM wa_connections c JOIN chefs h ON h.id=c.chef_id
        LEFT JOIN wa_commerce_profiles x ON x.connection_id=c.id
        WHERE c.environment=$1 AND c.provider=$2 AND h.is_active AND h.is_verified
          AND ($3::uuid IS NULL OR c.id=$3) AND ($4::text IS NULL OR c.chef_id=$4)
          AND ($5::uuid[] IS NULL OR c.id=ANY($5)) AND EXISTS
          (SELECT 1 FROM partner_users p WHERE p.chef_id=c.chef_id AND ($6::text IS NULL OR p.id=$6))
          AND ($7::uuid IS NULL OR c.id>$7) ORDER BY c.id LIMIT 21 ${write ? "FOR UPDATE OF c" : ""}`,
              [
                rt.env,
                rt.pilot ? "meta_qa" : "mock",
                connection ?? null,
                p?.chefId ?? null,
                scope,
                p?.partnerId ?? null,
                !write && z.string().uuid().safeParse(req.query.after).success ? req.query.after : null,
              ],
            );
            if (!write) {
              const hotels = [];
              const showSync=catalogEnabled(rt) && !!(await db.query("SELECT to_regclass('public.wa_catalog_bindings') AS ref")).rows[0]?.ref;
              const visible = data.rows.slice(0,20);
              const queues = staff ? {rows: []} : await db.query(
                `SELECT connection_id, count(*) FILTER (WHERE state='pending')::int pending,
                  count(*) FILTER (WHERE state='dead')::int dead,
                  count(*) FILTER (WHERE state='uncertain')::int uncertain,
                  count(*) FILTER (WHERE state='pending' AND attempts>0)::int retrying,
                  coalesce(max(greatest(0,floor(extract(epoch from now()-next_attempt_at))))
                    FILTER (WHERE state='pending'),0)::int lag
                 FROM (
                   SELECT connection_id,state,attempts,next_attempt_at FROM wa_inbox_events
                     WHERE connection_id=ANY($1::uuid[]) AND state IN ('pending','dead')
                   UNION ALL
                   SELECT connection_id,state,attempts,next_attempt_at FROM wa_outbox
                     WHERE connection_id=ANY($1::uuid[]) AND state IN ('pending','dead','uncertain')
                 ) q GROUP BY connection_id`, [visible.map(row=>row.id)]);
              for (const c of visible) {
                const verified =
                  !!c.validated_at && (!c.expires_at || +c.expires_at > Date.now()) && c.status !== "revoked";
                const number =
                  verified &&
                  !c.demo &&
                  c.status === "active" &&
                  rt.pilot?.matches(c.id, c.chef_id, c.business_account_id, c.phone_number_id)
                    ? c.verified_number
                    : null;
                const url = number
                  ? "https://wa.me/" + number + "?text=" + encodeURIComponent(c.preferences.greeting ?? "Hi")
                  : null;
                hotels.push({
                  menuSync:showSync?await syncStatus(db,rt,c.id):undefined,
                  canInspectCatalog:!staff&&canInspectCatalog(rt),
                  canSetOrderingMode:!staff&&rt.env==="qa"&&!!rt.shared,
                  storefront:rt.env==="qa" && c.status==="active" && /^[a-zA-Z0-9_-]{1,128}$/.test(c.chef_id)
                    ? storefrontPath(c.chef_id,c.name) : undefined,
                  invoices:(await db.query(`SELECT id,created_at,snapshot->'total' AS total,
                    snapshot->'fees' AS fees,snapshot->'supplyDay' AS day FROM wa_invoice_previews
                    WHERE connection_id=$1 AND snapshot->>'period'=$2 AND snapshot->>'mode'='simulation'
                    ORDER BY created_at DESC LIMIT 10`,[c.id,period])).rows,
                  id: c.id,
                  name: c.name,
                  status: c.status,
                  verified,
                  provider: rt.pilot ? "meta_qa" : "mock",
                  displayNumber: rt.pilot?.matches(c.id,c.chef_id,c.business_account_id,c.phone_number_id)
                    ? rt.pilot.hotels.find(h=>h.connection===c.id)?.displayNumber ?? null : null,
                  expires: c.expires_at,
                  demo: c.demo,
                  url,
                  options: options(rt, c.id),
                  preferences: c.preferences,
                  config: c.journey_config,
                  version: c.journey_revision,
                  queue: staff ? undefined : queues.rows.find(x=>x.connection_id===c.id) ?? {pending:0,dead:0,uncertain:0,retrying:0,lag:0},
                  statement: await statement(db, c.id, period),
                  review: await statementReview(db,c.id,period),
                });
              }
              return { hotels, next: data.rows.length > 20 ? hotels.at(-1)?.id : null, period,
                metaEnrollment:staff && !!p && !!rt.pilot?.enabled() &&
                  rt.pilot.hotels.some(h=>h.hotel===p.chefId && !!h.displayNumber),
                mockEnrollment:staff&&rt.env==="qa"&&!rt.pilot,
                defaultPlan:staff?undefined:await defaultState(db,rt.env) };
            }
            const c = data.rows[0];
            if (!c || !input || c.status === "revoked") return 404;
            if (rt.pilot && !rt.pilot.matches(c.id, c.chef_id, c.business_account_id, c.phone_number_id))
              return 403;
            if (input.action === "finish" && (!c.nonce || c.nonce_actor !== actor)) return 403;
            const fingerprint = digest(rt.key, JSON.stringify(input));
            const last = (
              await db.query("SELECT actor,request_hash,connection_id FROM wa_audit WHERE correlation=$1", [
                rid,
              ])
            ).rows[0];
            if (last)
              return last.actor === actor && last.request_hash === fingerprint && last.connection_id === c.id
                ? { ok: true, replayed: true }
                : 409;
            let response: any = { ok: true };
            const update = async (sql: string, args: unknown[] = []) => db.query(sql, [c.id, ...args]);
            if (input.action === "begin") {
              if (options(rt, c.id).mode === "disabled") return 403;
              response = { nonce: challenge() };
              await update(
                `INSERT INTO wa_commerce_profiles(connection_id,nonce,nonce_actor,nonce_until)
         VALUES($1,$2,$3,now()+interval '5 minutes') ON CONFLICT(connection_id) DO UPDATE
         SET nonce=$2,nonce_actor=$3,nonce_until=now()+interval '5 minutes'`,
                [response.nonce, actor],
              );
            } else if (input.action === "finish") {
              if (c.nonce !== input.proof.nonce || c.nonce_actor !== actor || !c.nonce_until || +c.nonce_until <= Date.now())
                return 403;
              const demo = options(rt, c.id).mode === "demo";
              if (demo && (input.proof.code !== "local-demo" || input.proof.coexist)) return 403;
              const proof = demo ? { number: null, expires: null } : await verifyAssets(rt, c, input.proof);
              await update(
                `UPDATE wa_commerce_profiles SET nonce=NULL,nonce_actor=NULL,nonce_until=NULL,
         verified_number=$2,validated_at=now(),expires_at=$3,demo=$4 WHERE connection_id=$1`,
                [proof.number, proof.expires, demo],
              );
            } else if (input.action === "profile") {
              if(input.config.orderingMode!==undefined && (staff || rt.env!=="qa" || !rt.shared))return 403;
              if(input.config.orderingMode===undefined && c.journey_config?.orderingMode)
                input.config.orderingMode=c.journey_config.orderingMode;
              if (c.status !== "active" || c.journey_revision !== input.version) return 409;
              if (
                staff &&
                (!c.validated_at ||
                  (c.expires_at && +c.expires_at <= Date.now()) ||
                  (input.config.ordering && !c.journey_config?.ordering) ||
                  (input.config.support && !c.journey_config?.support))
              )
                return 403;
              await update(
                "UPDATE wa_connections SET journey_config=$2,journey_revision=journey_revision+1 WHERE id=$1",
                [input.config],
              );
              await update(
                `INSERT INTO wa_commerce_profiles(connection_id,preferences) VALUES($1,$2)
         ON CONFLICT(connection_id) DO UPDATE SET preferences=$2,updated_at=now(),revision=wa_commerce_profiles.revision+1`,
                [input.preferences],
              );
            } else if (input.action === "lifecycle") {
              if (staff && input.status === "active") return 403;
              if (
                input.status === "active" &&
                (!c.validated_at || (c.expires_at && +c.expires_at <= Date.now()))
              )
                return 409;
              await update(
                `UPDATE wa_connections SET status=$2,revision=revision+1,approved_at=CASE WHEN $2='active' THEN now() ELSE approved_at END,
         revoked_at=CASE WHEN $2='revoked' THEN now() ELSE NULL END WHERE id=$1`,
                [input.status],
              );
              if (input.status === "revoked")
                await update(
                  "UPDATE wa_commerce_profiles SET verified_number=NULL,nonce=NULL,nonce_actor=NULL,nonce_until=NULL,validated_at=NULL,expires_at=NULL WHERE connection_id=$1",
                );
            } else if(input.action==="meta"){
              if(input.period>=month())return 409;
              const bill=await statement(db,c.id,input.period);
              if(!bill.messaging.pending)return 409;
              const proof=digest(rt.key,input.reference.trim().toUpperCase());
              if((await update("SELECT 1 FROM wa_usage WHERE connection_id=$1 AND kind='meta_actual' AND category=$2",[proof])).rowCount)return 409;
              await update(`INSERT INTO wa_usage(connection_id,kind,source,category,amount_paise,occurred_at)
                VALUES($1,'meta_actual',$2,$3,$4,$5)`,[input.period,proof,input.paise,input.period+"-01T00:00:00Z"]);
            } else if (input.action === "plan") {
              if (
                input.terms.effective < month() ||
                (input.terms.effective === month() && rt.env !== "local")
              )
                return 409;
              await update(
                "INSERT INTO wa_plan_versions(connection_id,terms,effective_at,actor) VALUES($1,$2,$3,$4)",
                [input.terms, input.terms.effective + "-01T00:00:00Z", actor],
              );
            } else {
              if (input.period > month()) return 409;
              await update(
                "INSERT INTO wa_preview_entries(connection_id,id,period,kind,paise,actor) VALUES($1,$2,$3,$4,$5,$6)",
                [rid, input.period + "-01", input.kind, input.paise, actor],
              );
            }
            await update(
              "INSERT INTO wa_audit(connection_id,actor,action,correlation,request_hash) VALUES($1,$2,$3,$4,$5)",
              [actor, "commerce_" + input.action, rid, fingerprint],
            );
            return response;
          });
          if (typeof result === "number") return res.sendStatus(result);
          return res.json(result);
        } catch (e: any) {
          return res.sendStatus(e?.code === "23505" ? 409 : 503);
        }
      };
    if (staff)
      app.post(root + "/enroll", ...guards, async (req, res) => {
        const p = (req as AuthenticatedPartnerRequest).partner;
        const rid = req.get("Idempotency-Key");
        if (
          !p?.partnerId ||
          !p.chefId ||
          !rt.allowed() ||
          !z.string().uuid().safeParse(rid).success ||
          !z
            .object({ authorized: z.literal(true) })
            .strict()
            .safeParse(req.body).success
        )
          return res.sendStatus(403);
        // QA self-service creates only a pending mock link. Never use mock IDs for a pilot.
        const local = (rt.env === "local" || rt.env === "qa") && !rt.pilot;
        const binding = rt.pilot?.hotels.find((h) => h.hotel === p.chefId);
        if (!local && (!binding || !rt.pilot?.enabled() ||
          (!binding.displayNumber && options(rt, binding.connection).mode !== "embedded")))
          return res.sendStatus(403);
        if (
          rt.verification &&
          !rt.verification.fixtures.some((f) => f.partner === p.partnerId && f.chef === p.chefId)
        )
          return res.sendStatus(403);
        try {
          const result = await transaction(rt.pool, async (db) => {
            const id = binding?.connection ?? challenge();
            const {
              rows: [authorized],
            } = await db.query(
              `SELECT h.id FROM chefs h JOIN partner_users p ON h.id=p.chef_id WHERE
            h.is_active AND h.is_verified AND p.id=$1 AND h.id=$2 FOR UPDATE OF h`,
              [p.partnerId, p.chefId],
            );
            if (!authorized) return 403;
            const old = await db.query(
              "SELECT connection_id FROM wa_audit WHERE actor=$1 AND correlation=$2 AND action='commerce_enroll'",
              [p.partnerId, rid],
            );
            if (old.rowCount) return { id: old.rows[0].connection_id };
            if(rt.env==="qa"&&local&&(await db.query(
              "SELECT 1 FROM wa_connections WHERE chef_id=$1 AND environment='qa' AND status<>'revoked'",[p.chefId])).rowCount)return 409;
            const insert = await db.query(
              `INSERT INTO wa_connections(id,environment,provider,chef_id,business_account_id,phone_number_id)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
              [
                id,
                rt.env,
                local ? "mock" : "meta_qa",
                p.chefId,
                binding?.account ?? "test-b-" + id,
                binding?.phone ?? "test-p-" + id,
              ],
            );
            if (!insert.rowCount) return 409;
            await assignDefault(db,rt.env,id,p.partnerId);
            await db.query(
              "INSERT INTO wa_audit(connection_id,actor,action,correlation,request_hash) VALUES($1,$2,'commerce_enroll',$3,$4)",
              [id, p.partnerId, rid, digest(rt.key, p.chefId + ":" + id)],
            );
            return { id };
          });
          if (typeof result === "number") return res.sendStatus(result);
          res.json(result);
        } catch {
          return res.sendStatus(503);
        }
      });
    app.get(root, ...guards, handle(false));
    app.post(root + "/:id", ...guards, handle(true));
  }
}
