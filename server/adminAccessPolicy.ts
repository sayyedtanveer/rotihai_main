import { db, sql } from "@shared/db";
import { adminCapabilities, capabilityByKey, predefinedRoles } from "../shared/adminCapabilities";

export type AccessExecutor = Pick<typeof db, "execute">;
export type AccessIdentity = { adminId: string; role: string; managed?: boolean };
export type AccessRole = {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  active: boolean;
  revision: number;
  system: boolean;
};

export async function accessRoles(executor: AccessExecutor): Promise<AccessRole[]> {
  const custom = await executor.execute<{
    id: string; name: string; description: string; permissions: string[]; active: boolean; revision: number;
  }>(sql`SELECT id::text, name, description, permissions, active, revision
    FROM public.admin_access_roles ORDER BY lower(name)`);
  const stored = new Map(custom.rows.map(role => [role.id, role]));
  const templates = new Set(predefinedRoles.map(role => role.id));
  return [
    ...predefinedRoles.map(template => {
      const saved = template.id === "super-admin" ? undefined : stored.get(template.id);
      return { ...template, revision: 0, ...saved, active: true, system: true };
    }),
    ...custom.rows.filter(role => !templates.has(role.id)).map(role => ({ ...role, system: false })),
  ];
}

export function effectiveAccess(roles: readonly AccessRole[], roleIds: string[]) {
  const sources: Record<string, string[]> = {};
  for (const role of roles) {
    if (!role.active || role.id === "super-admin" || !roleIds.includes(role.id)) continue;
    for (const key of role.permissions) {
      if (!capabilityByKey(key)?.assignable) continue;
      (sources[key] ??= []).push(role.name);
    }
  }
  for (const key of Object.keys(sources)) {
    if (capabilityByKey(key)!.dependencies.some(dependency => !sources[dependency])) delete sources[key];
  }
  return sources;
}

export async function managedAccess(executor: AccessExecutor, adminId: string) {
  const assignments = await executor.execute<{ role_id: string }>(sql`SELECT role_id
    FROM public.admin_access_assignments WHERE admin_id=${adminId} ORDER BY role_id`);
  const roleIds = assignments.rows.map(row => row.role_id);
  return roleIds.length ? effectiveAccess(await accessRoles(executor), roleIds) : {};
}

export function hasCapability(identity: AccessIdentity, key: string, grants: Record<string, string[]> = {}) {
  return Boolean(capabilityByKey(key)) && (identity.role === "super_admin" || (identity.managed === true && !!grants[key]));
}

export async function currentNamedAccess(executor: AccessExecutor, adminId: string, key: string) {
  if (!capabilityByKey(key)) return false;
  const { rows } = await executor.execute<{ role: string; managed: boolean; disabled: boolean }>(sql`
    SELECT a.role::text, coalesce((to_jsonb(a)->>'access_managed')::boolean, false) AS managed,
      (to_jsonb(a)->>'access_disabled_at') IS NOT NULL AS disabled
    FROM public.admin_users a WHERE a.id=${adminId} FOR SHARE`);
  const account = rows[0];
  if (!account || account.disabled) return false;
  if (!account.managed && account.role !== "super_admin") return null;
  return hasCapability({ adminId, role: account.role, managed: account.managed }, key,
    account.managed ? await managedAccess(executor, adminId) : undefined);
}

export const fullAccess = Object.fromEntries(adminCapabilities.map(capability => [capability.key, ["Super Admin"]]));

