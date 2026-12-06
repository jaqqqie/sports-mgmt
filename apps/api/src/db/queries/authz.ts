import { PERMISSION_KEYS, type PermissionKey } from "@sm/contracts";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";

/**
 * The gate for the plain SELECT routes (contracts/api.md "The gate: permissions instead of 'admin'").
 * Not held -> 404 `not_found` (existence is never revealed); held but its second step is stale -> 403
 * `mfa_required`. The commands repeat both checks in the database (`app.require_permission`), which is what the
 * write routes rely on; this gate is for reads, where RLS would otherwise answer with zero rows.
 */
export async function requirePermission(
  tx: Tx,
  orgId: string,
  permission: PermissionKey,
): Promise<void> {
  const rows = await tx<{ holds: boolean; usable: boolean }[]>`
    select authz.holds_permission(${orgId}::uuid, ${permission}::app.permission_key) as holds,
           authz.has_permission(${orgId}::uuid, ${permission}::app.permission_key) as usable`;
  const r = rows[0];
  if (!r?.holds) throw ApiProblem.of("not_found");
  if (!r.usable) throw ApiProblem.of("mfa_required");
}

/** Any admin-area permission held (else 404) and at least one usable now (else 403). */
export async function requireAdminArea(tx: Tx, orgId: string): Promise<void> {
  const rows = await tx<{ holds: boolean; usable: boolean }[]>`
    select exists (select 1 from app.permission p
                    where p.area = 'admin' and authz.holds_permission(${orgId}::uuid, p.key)) as holds,
           exists (select 1 from app.permission p
                    where p.area = 'admin' and authz.has_permission(${orgId}::uuid, p.key)) as usable`;
  const r = rows[0];
  if (!r?.holds) throw ApiProblem.of("not_found");
  if (!r.usable) throw ApiProblem.of("mfa_required");
}

/** True when I can use this one permission in this org right now (one `has_permission` call, not one per permission: T103). */
export async function canUse(tx: Tx, orgId: string, permission: PermissionKey): Promise<boolean> {
  const rows = await tx<{ usable: boolean }[]>`
    select authz.has_permission(${orgId}::uuid, ${permission}::app.permission_key) as usable`;
  return rows[0]?.usable === true;
}

/** The permissions I can use in this org right now, in `PERMISSION_KEYS` order. */
export async function permissionsIn(tx: Tx, orgId: string): Promise<PermissionKey[]> {
  const rows = await tx<{ name: PermissionKey }[]>`
    select p.key::text as name from app.permission p where authz.has_permission(${orgId}::uuid, p.key)`;
  const usable = new Set<string>(rows.map((r) => r.name));
  return PERMISSION_KEYS.filter((k) => usable.has(k));
}

/**
 * The same gate for a league (008b): the league permission not held -> 404 `not_found` (an unknown id, another
 * league, a standalone org's id all look alike); held but the second step is stale -> 403 `mfa_required`.
 */
export async function requireLeaguePermission(
  tx: Tx,
  leagueId: string,
  permission: PermissionKey,
): Promise<void> {
  const rows = await tx<{ holds: boolean; usable: boolean }[]>`
    select authz.holds_league_permission(${leagueId}::uuid, ${permission}::app.permission_key) as holds,
           authz.has_league_permission(${leagueId}::uuid, ${permission}::app.permission_key) as usable`;
  const r = rows[0];
  if (!r?.holds) throw ApiProblem.of("not_found");
  if (!r.usable) throw ApiProblem.of("mfa_required");
}
