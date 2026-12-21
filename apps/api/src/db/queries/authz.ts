import { PERMISSION_KEYS, type PermissionKey } from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";

/**
 * The gate for the plain SELECT routes (contracts/api.md "The gate: permissions instead of 'admin'").
 * Not held -> 404 `not_found` (existence is never revealed). The commands repeat the check in the database
 * (`app.require_permission`), which is what the write routes rely on; this gate is for reads, where RLS would
 * otherwise answer with zero rows.
 */
export async function requirePermission(
  tx: Tx,
  orgId: string,
  permission: PermissionKey,
): Promise<void> {
  if (!(await canUse(tx, orgId, permission))) throw ApiProblem.of("not_found");
}

/** Any admin-area permission held, else 404. */
export async function requireAdminArea(tx: Tx, orgId: string): Promise<void> {
  const rows = await tx<{ held: boolean }[]>`
    select exists (select 1 from app.permission p
                    where p.area = 'admin' and authz.has_permission(${orgId}::uuid, p.key)) as held`;
  if (rows[0]?.held !== true) throw ApiProblem.of("not_found");
}

/** True when I hold this one permission in this org (one `has_permission` call, not one per permission: T103). */
export async function canUse(tx: Tx, orgId: string, permission: PermissionKey): Promise<boolean> {
  const rows = await tx<{ usable: boolean }[]>`
    select authz.has_permission(${orgId}::uuid, ${permission}::app.permission_key) as usable`;
  return rows[0]?.usable === true;
}

/** The permissions I hold in this org, in `PERMISSION_KEYS` order. */
export async function permissionsIn(tx: Tx, orgId: string): Promise<PermissionKey[]> {
  const rows = await tx<{ name: PermissionKey }[]>`
    select p.key::text as name from app.permission p where authz.has_permission(${orgId}::uuid, p.key)`;
  const usable = new Set<string>(rows.map((r) => r.name));
  return PERMISSION_KEYS.filter((k) => usable.has(k));
}

/**
 * The same gate for a league (008b): the league permission not held -> 404 `not_found` (an unknown id, another
 * league, a standalone org's id all look alike).
 */
export async function requireLeaguePermission(
  tx: Tx,
  leagueId: string,
  permission: PermissionKey,
): Promise<void> {
  const rows = await tx<{ usable: boolean }[]>`
    select authz.has_league_permission(${leagueId}::uuid, ${permission}::app.permission_key) as usable`;
  if (rows[0]?.usable !== true) throw ApiProblem.of("not_found");
}
