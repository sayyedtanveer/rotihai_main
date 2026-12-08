import { temporaryPrefix } from "./adminPasswords";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { adminCapabilities, capabilityByKey, predefinedRoles } from "../shared/adminCapabilities";
import { accessRoles, effectiveAccess, fullAccess, type AccessExecutor } from "./adminAccessPolicy";
import { hashPassword, requireAdmin, requireSuperAdmin, type AuthenticatedAdminRequest } from "./adminAuth";
import { disconnectAdminClient } from "./websocket";

const reason = z.string().trim().min(5).max(500);
const password = z.string().min(14).refine(value => Buffer.byteLength(value, "utf8") <= 72);
const roleIds = z.array(z.string().max(50)).max(24);
const revision = z.number().int().nonnegative();
const id = z.string().min(1).max(128);
const roleForm = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().min(3).max(500),
  permissions: z.array(z.string()).max(adminCapabilities.length),
  reason,
  confirmed: z.boolean(),
}).strict();

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type UserRow = {
  id: string; username: string; email: string; role: string; disabled: boolean;
  managed: boolean; revision: number; lastLoginAt: string | null; roleIds: string[];
};
class AccessError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function parse<Schema extends z.ZodTypeAny>(schema: Schema, value: unknown): z.output<Schema> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AccessError(400, "Check the required fields and try again.");
  return parsed.data;
}
function actor(req: Request) {
  return (req as AuthenticatedAdminRequest).admin!;
}
function handle(work: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    try {
      return await work(req, res);
    } catch (error) {
      if (error instanceof AccessError) return res.status(error.status).json({ message: error.message });
      const failure = error as { cause?: { code?: string }; code?: string };
      const code = failure.cause?.code ?? failure.code;
      if (code === "23505") return res.status(409).json({ message: "This role name, username or email is already in use." });
      if (code === "23514") return res.status(409).json({ message: "This change conflicts with an account protection rule." });
      return res.status(503).json({ message: "Access Management is unavailable. Check the Admin RBAC database setup." });
    }
  };
}

const users = sql`SELECT a.id, a.username, a.email, a.role::text, a.access_managed AS managed,
  a.access_revision AS revision, a.access_disabled_at IS NOT NULL AS disabled, a.last_login_at AS "lastLoginAt",
  ARRAY(SELECT x.role_id FROM public.admin_access_assignments x WHERE x.admin_id=a.id ORDER BY x.role_id) AS "roleIds"
  FROM public.admin_users a`;

function serialize(user: UserRow, roles: Awaited<ReturnType<typeof accessRoles>>) {
  const sources = user.disabled ? {} : user.role === "super_admin" ? fullAccess : effectiveAccess(roles, user.roleIds);
  return {
    ...user,
    roleIds: user.role === "super_admin" ? ["super-admin"] : user.roleIds,
    sources,
  };
}

async function audit(tx: Tx, req: Request, action: string, target: { id: string; name: string },
  reasonText: string, before: unknown, after: unknown) {
  const admin = actor(req);
  await tx.execute(sql`INSERT INTO public.admin_access_events
    (actor_id, actor_name, target_id, target_name, action, reason, before_state, after_state)
    VALUES (${admin.adminId}, ${admin.username}, ${target.id}, ${target.name}, ${action}, ${reasonText},
      ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb)`);
}

async function mutate<T>(req: Request, work: (tx: Tx) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('rotihai.admin.access', 0))`);
    const admin = actor(req);
    const activeActor = await tx.execute(sql`SELECT 1 FROM public.admin_users WHERE id=${admin.adminId}
      AND role='super_admin' AND access_disabled_at IS NULL AND session_version=${admin.sessionVersion ?? 0} FOR SHARE`);
    if (!activeActor.rows.length) throw new AccessError(403, "Current Super Admin authorization is required.");
    return work(tx);
  });
}

async function checkedRoles(tx: Tx, input: string[]) {
  const ids = [...new Set(input)].sort();
  const available = new Set((await accessRoles(tx)).filter(role => role.active && role.id !== "super-admin").map(role => role.id));
  if (ids.some(role => !available.has(role))) throw new AccessError(400, "Select only active assignable roles.");
  return ids;
}
async function replaceAssignments(tx: Tx, adminId: string, selected: string[]) {
  await tx.execute(sql`DELETE FROM public.admin_access_assignments WHERE admin_id=${adminId}`);
  for (const role of selected) await tx.execute(sql`INSERT INTO public.admin_access_assignments(admin_id, role_id)
    VALUES (${adminId}, ${role})`);
}
async function getUser(executor: AccessExecutor, adminId: string) {
  const result = await executor.execute<UserRow>(sql`${users} WHERE a.id=${adminId}`);
  if (!result.rows[0]) throw new AccessError(404, "Admin account not found.");
  return result.rows[0];
}
async function editableUser(tx: Tx, req: Request, adminId: string, expectedRevision: number) {
  const user = await getUser(tx, adminId);
  if (user.role === "super_admin" || user.id === actor(req).adminId) {
    throw new AccessError(403, "Super Admin accounts are protected. Use the operator recovery procedure.");
  }
  if (user.revision !== expectedRevision) throw new AccessError(409, "This account changed. Reload and review the current access.");
  return user;
}

function validatePermissions(keys: string[]) {
  const permissions = [...new Set(keys)].sort();
  for (const key of permissions) {
    const capability = capabilityByKey(key);
    if (!capability?.assignable) throw new AccessError(400, "The selection includes an unavailable permission.");
    if (capability.dependencies.some(dependency => !permissions.includes(dependency))) {
      throw new AccessError(400, "Enable the required View permissions before saving.");
    }
  }
  return permissions;
}

async function roleImpact(executor: AccessExecutor, roles: Awaited<ReturnType<typeof accessRoles>>,
  roleId: string, permissions: string[], active: boolean) {
  const proposed = roles.map(role => role.id === roleId ? { ...role, permissions, active } : role);
  const users = await executor.execute<{role_ids:string[]}>(sql`SELECT ARRAY(
    SELECT x.role_id FROM public.admin_access_assignments x WHERE x.admin_id=a.id
  ) AS role_ids FROM public.admin_users a JOIN public.admin_access_assignments assigned ON assigned.admin_id=a.id
    WHERE assigned.role_id=${roleId} AND a.access_managed AND a.access_disabled_at IS NULL`);
  return users.rows.filter(({role_ids}) => {
    const before = effectiveAccess(roles, role_ids);
    const after = effectiveAccess(proposed, role_ids);
    return Object.keys(before).some(key => !after[key]) || Object.keys(after).some(key => !before[key]);
  }).length;
}

export function registerAdminAccessRoutes(app: Express) {
  const guard = requireSuperAdmin();
  const base = "/api/admin/access";
  const accounts = "/api/admin/admins";
  app.get(base, guard, handle(async (_req, res) => {
    const [roles, counts, stats] = await Promise.all([
      accessRoles(db),
      db.execute<{ role_id: string; total: number }>(sql`SELECT role_id, count(*)::int AS total
        FROM public.admin_access_assignments GROUP BY role_id
        UNION ALL SELECT 'super-admin', count(*)::int FROM public.admin_users WHERE role='super_admin'`),
      db.execute(sql`SELECT count(*) FILTER (WHERE access_disabled_at IS NULL)::int AS active,
        count(*) FILTER (WHERE access_disabled_at IS NOT NULL AND role='manager')::int AS "inactivePrivileged"
        FROM public.admin_users`),
    ]);
    const totals = new Map(counts.rows.map(row => [row.role_id, row.total]));
    return res.json({
      roles: roles.map(role => ({ ...role, assigned: totals.get(role.id) ?? 0 })),
      capabilities: adminCapabilities,
      stats: stats.rows[0],
    });
  }));

  app.get(accounts, guard, handle(async (req, res) => {
    const { search, role, status, access, page } = parse(z.object({
      search:z.string().trim().max(120).default(""), role:z.string().max(128).default(""),
      status:z.enum(["all","active","disabled"]).default("all"),
      access:z.enum(["all","full","managed","legacy"]).default("all"),
      page:z.coerce.number().int().min(1).max(10000).default(1),
    }), req.query);
    const result = await db.execute<UserRow>(sql`${users}
      WHERE strpos(lower(a.username || ' ' || a.email), lower(${search})) > 0
      AND (${status}='all' OR (a.access_disabled_at IS NULL)=(${status}='active'))
      AND (${access}='all' OR (${access}='full' AND a.role='super_admin')
        OR (${access}='managed' AND a.access_managed)
        OR (${access}='legacy' AND a.role<>'super_admin' AND NOT a.access_managed))
      AND (${role}='' OR (${role}='super-admin' AND a.role='super_admin') OR EXISTS
        (SELECT 1 FROM public.admin_access_assignments x WHERE x.admin_id=a.id AND x.role_id=${role}))
      ORDER BY lower(a.username),a.id LIMIT 26 OFFSET ${(page - 1) * 25}`);
    const roles = await accessRoles(db);
    return res.json({ items: result.rows.slice(0,25).map(user => serialize(user, roles)), more: result.rows.length > 25 });
  }));

  app.get(accounts + "/:id", guard, handle(async (req, res) => {
    const adminId = parse(id, req.params.id);
    return res.json(serialize(await getUser(db, adminId), await accessRoles(db)));
  }));

  app.post(accounts, guard, handle(async (req, res) => {
    const input = parse(z.object({
      username:z.string().trim().regex(/^[a-zA-Z0-9._-]{3,50}$/), email:z.string().trim().email().max(255),
      password, roles:roleIds, reason,
    }).strict(), req.body);
    const hash = temporaryPrefix + await hashPassword(input.password);
    const adminId = await mutate(req, async tx => {
      const selected = await checkedRoles(tx, input.roles);
      const result = await tx.execute<{ id: string }>(sql`INSERT INTO public.admin_users
        (username,email,password_hash,role,access_managed) VALUES
        (${input.username}, ${input.email.toLowerCase()}, ${hash}, 'managed', true) RETURNING id`);
      const created = result.rows[0].id;
      await replaceAssignments(tx, created, selected);
      await audit(tx, req, "account_created", { id: created, name: input.username }, input.reason, null, { roles:selected });
      return created;
    });
    return res.status(201).json({ id:adminId });
  }));

  app.patch(accounts + "/:id", guard, handle(async (req, res) => {
    const input = parse(z.object({ revision, roles:roleIds, reason, confirmed:z.literal(true) }).strict(), req.body);
    const adminId = parse(id, req.params.id);
    await mutate(req, async tx => {
      const user = await editableUser(tx, req, adminId, input.revision);
      const selected = await checkedRoles(tx, input.roles);
      await tx.execute(sql`UPDATE public.admin_users SET access_managed=true, role='managed',
        access_revision=access_revision+1, session_version=session_version+1 WHERE id=${adminId}`);
      await replaceAssignments(tx, adminId, selected);
      await audit(tx, req, "roles_assigned", { id:adminId, name:user.username }, input.reason,
        { roles:user.roleIds, legacyRole:user.managed ? null : user.role }, { roles:selected });
    });
    disconnectAdminClient(adminId);
    return res.json({ saved:true });
  }));

  app.post(accounts + "/:id/lifecycle", guard, handle(async (req, res) => {
    const input = parse(z.object({
      revision, reason, action:z.enum(["disable","reactivate","revoke_sessions","reset_password"]),
      password:password.optional(),
    }).strict(), req.body);
    if ((input.action === "reset_password") !== Boolean(input.password)) throw new AccessError(400, "Enter a new temporary password for a password reset.");
    const hash = input.password ? temporaryPrefix + await hashPassword(input.password) : null;
    const adminId = parse(id, req.params.id);
    await mutate(req, async tx => {
      const user = await editableUser(tx, req, adminId, input.revision);
      const disabled = input.action === "disable" || (user.disabled && input.action !== "reactivate");
      await tx.execute(sql`UPDATE public.admin_users SET
        access_disabled_at=CASE WHEN ${disabled} THEN coalesce(access_disabled_at,CURRENT_TIMESTAMP) END,
        password_hash=coalesce(${hash}::text,password_hash),
        access_revision=access_revision+1, session_version=session_version+1 WHERE id=${adminId}`);
      await audit(tx, req, input.action, { id:adminId, name:user.username }, input.reason,
        { disabled:user.disabled }, { disabled, sessionsRevoked:true });
    });
    disconnectAdminClient(adminId);
    return res.json({ saved:true });
  }));

  app.post(base + "/roles", guard, handle(async (req, res) => {
    const input = parse(roleForm, req.body);
    const permissions = validatePermissions(input.permissions);
    if (permissions.length && !input.confirmed) throw new AccessError(400, "Confirm the permissions before saving.");
    if (predefinedRoles.some(role => role.name.toLowerCase() === input.name.toLowerCase())) throw new AccessError(409, "This name is reserved for a predefined role.");
    const roleId = await mutate(req, async tx => {
      const result = await tx.execute<{ id: string }>(sql`INSERT INTO public.admin_access_roles(name,description,permissions)
        VALUES (${input.name},${input.description},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(permissions)}::jsonb)))
        RETURNING id::text`);
      const created = result.rows[0].id;
      await audit(tx, req, "role_created", { id:created,name:input.name }, input.reason, null, { ...input, permissions });
      return created;
    });
    return res.status(201).json({ id:roleId });
  }));

  app.post(base + "/roles/:id/preview", guard, handle(async (req, res) => {
    const input = parse(z.object({ revision, permissions:roleForm.shape.permissions, active:z.boolean() }).strict(), req.body);
    const roleId = parse(id, req.params.id);
    const permissions = validatePermissions(input.permissions);
    const roles = await accessRoles(db);
    const role = roles.find(item => item.id === roleId);
    if (!role || role.id === "super-admin") throw new AccessError(400, "Select an editable role.");
    if (role.revision !== input.revision) throw new AccessError(409, "This role changed. Reload and review the current permissions.");
    return res.json({ affected:await roleImpact(db, roles, roleId, permissions, input.active) });
  }));

  app.patch(base + "/roles/:id", guard, handle(async (req, res) => {
    const input = parse(roleForm.extend({ revision, active:z.boolean(), assigned:z.number().int().nonnegative().optional(), affected:z.number().int().nonnegative().optional() }), req.body);
    const roleId = parse(id, req.params.id);
    const permissions = validatePermissions(input.permissions);
    if (roleId === "super-admin") throw new AccessError(403, "Super Admin always has full platform access.");
    await mutate(req, async tx => {
      const roles = await accessRoles(tx);
      const previous = roles.find(role => role.id === roleId);
      if (!previous) throw new AccessError(404, "Role not found.");
      if (previous.system && (!input.active || input.name !== previous.name))
        throw new AccessError(400, "Predefined roles must stay active and keep their name.");
      if (previous.system && previous.revision === 0)
        throw new AccessError(409, "Apply the manual role template migration before editing predefined permissions.");
      if (predefinedRoles.some(role => role.id !== roleId && role.name.toLowerCase() === input.name.toLowerCase()))
        throw new AccessError(409, "This name is reserved for a predefined role.");
      if (input.assigned !== undefined) {
        const count = await tx.execute<{ total:number }>(sql`SELECT count(*)::int AS total FROM public.admin_access_assignments WHERE role_id=${roleId}`);
        if (count.rows[0].total !== input.assigned) throw new AccessError(409, "Role assignments changed. Reload and review the impact.");
      }
      if (previous.revision !== input.revision) throw new AccessError(409, "This role changed. Reload and review the current permissions.");
      if (input.affected !== undefined && input.affected !== await roleImpact(tx, roles, roleId, permissions, input.active))
        throw new AccessError(409, "Effective access changed. Reload and review the impact.");
      const expansion = input.active && (!previous.active || permissions.some(key => !previous.permissions.includes(key)));
      if (expansion && !input.confirmed) throw new AccessError(400, "Confirm the privilege expansion before saving.");
      await tx.execute(sql`UPDATE public.admin_access_roles SET name=${input.name},description=${input.description},
        permissions=ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(permissions)}::jsonb)),
        active=${input.active},revision=revision+1 WHERE id::text=${roleId}`);
      await audit(tx, req, input.active ? "role_updated" : "role_deactivated", { id:roleId,name:input.name },
        input.reason, previous, { ...input, permissions, revision:input.revision+1 });
    });
    return res.json({ saved:true });
  }));

  app.get(base + "/audit", requireAdmin(["super_admin", "managed"]), handle(async (req, res) => {
    const filters = parse(z.object({
      before:z.string().regex(/^\d{1,18}$/).optional(),
      target:z.string().max(128).default(""),
      targetSearch:z.string().trim().max(120).default(""),
      actor:z.string().trim().max(100).default(""),
      action:z.string().trim().max(80).default(""),
    }), req.query);
    const result = await db.execute<{ id: string }>(sql`SELECT id::text,reference,actor_name,target_id,target_name,
      action,reason,before_state,after_state,created_at,'success' AS result FROM public.admin_access_events
      WHERE (${filters.before ?? null}::bigint IS NULL OR id < ${filters.before ?? null}::bigint)
      AND (${filters.target}='' OR target_id=${filters.target})
      AND (${filters.targetSearch}='' OR strpos(lower(target_name),lower(${filters.targetSearch})) > 0)
      AND strpos(lower(actor_name),lower(${filters.actor})) > 0
      AND (${filters.action}='' OR action=${filters.action})
      ORDER BY id DESC LIMIT 26`);
    const items = result.rows.slice(0,25);
    return res.json({ items, next:result.rows.length > 25 ? items[24].id : null });
  }));
}

