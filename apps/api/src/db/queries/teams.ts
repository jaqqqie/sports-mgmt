import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";

/**
 * Teams (005, contracts/api.md). Reads of teams ride inside `getSeasonDetail`; writes go through the `app.*`
 * commands, which repeat the gate and every rule (data-model §6.2).
 */

/** The team must be of that season of that org, else it looks like any unknown id (`410 gone`). */
export async function requireTeamInSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  teamId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.team
     where id = ${teamId}::uuid and season_id = ${seasonId}::uuid and organization_id = ${orgId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("gone");
}

/** `replayed` is true when the id already existed in this org: nothing was written. */
export async function addTeam(
  tx: Tx,
  orgId: string,
  divisionId: string,
  input: { id: string; name: string },
): Promise<{ replayed: boolean }> {
  const rows = await tx<{ replayed: boolean }[]>`
    select replayed from app.add_team(${orgId}::uuid, ${divisionId}::uuid, ${input.id}::uuid, ${input.name})`;
  return { replayed: rows[0]?.replayed === true };
}

/** The patch carries only the keys the caller sent (`name`, `divisionId`). */
export async function updateTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  expectedVersion: number,
  patch: { name?: string | undefined; divisionId?: string | undefined },
): Promise<void> {
  const sent = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  await tx`select app.update_team(${orgId}::uuid, ${teamId}::uuid, ${expectedVersion}::int,
                                  ${JSON.stringify(sent)}::text::jsonb)`;
}

export async function archiveTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.archive_team(${orgId}::uuid, ${teamId}::uuid, ${expectedVersion}::int)`;
}

export async function restoreTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.restore_team(${orgId}::uuid, ${teamId}::uuid, ${expectedVersion}::int)`;
}

export async function deleteTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.delete_team(${orgId}::uuid, ${teamId}::uuid, ${expectedVersion}::int)`;
}
