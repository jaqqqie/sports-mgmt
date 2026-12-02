import { asCaller } from "../db/as-user.js";
import type { Tx } from "../db/pool.js";
import { requireOrgAdminMfa } from "../db/queries/admin.js";
import { type ConflictTarget, conflictFor } from "../db/queries/seasons.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem } from "../middleware/errors.js";

/**
 * SM022 aborts the command's transaction, so the current page is read in a second one (FR-014). If that finds the
 * season, division or team gone, the answer is 410 instead (contracts/api.md, 005 "Route rules").
 */
export async function withConflict<T>(
  deps: AppDeps,
  c: Parameters<typeof asCaller>[1],
  ids: { orgId: string; seasonId: string },
  target: ConflictTarget,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await asCaller(deps.sql, c, fn);
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "SM022") throw err;
    const conflict = await asCaller(deps.sql, c, async (tx) => {
      await requireOrgAdminMfa(tx, ids.orgId);
      return conflictFor(tx, ids.orgId, ids.seasonId, target);
    });
    if (!conflict) throw ApiProblem.of("gone");
    throw ApiProblem.of("edit_conflict", { conflict });
  }
}
