import type { AddPlayersRequest, DivisionRoster, SchoolGrade } from "@sm/contracts";
import { compareTeamNames, isOutsideRange } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { seasonDivisions, seasonFacts } from "./registrations.js";
import { rosterCounts } from "./rosterCounts.js";

/**
 * Rosters, admin side (010, contracts/api.md; data-model §3). Writes are `app.*` commands (version check first);
 * reads join 009's `app.season_registration_rows` with `app.season_registration` and `app.team` under RLS. The age is
 * computed in SQL (`app.age_on`): the birth date never reaches this process. Every count comes from
 * `app.season_roster_counts` through `rosterCounts`.
 */

interface PlayerRow {
  registration_id: string;
  version: number;
  child_first_name: string;
  child_last_name: string;
  grade: SchoolGrade;
  age_on_as_of: number;
  registered_at: Date;
  team_id: string | null;
}

interface TeamRow {
  id: string;
  name: string;
  archived: boolean;
}

/** The division's roster page; `can.manage` is `rosters.manage` held and the season not archived. */
export async function getDivisionRoster(
  tx: Tx,
  orgId: string,
  seasonId: string,
  divisionId: string,
  mayManage: boolean,
): Promise<DivisionRoster> {
  const season = await seasonFacts(tx, orgId, seasonId);
  const division = (await seasonDivisions(tx, orgId, seasonId)).find((d) => d.id === divisionId);
  if (!division) throw ApiProblem.of("gone");
  const players = await tx<PlayerRow[]>`
    select rr.registration_id, sr.version, rr.child_first_name, rr.child_last_name, rr.grade::text as grade,
           app.age_on(rr.date_of_birth, ${season.age_as_of}::date)::int as age_on_as_of,
           rr.registered_at, sr.team_id
      from app.season_registration_rows(${orgId}::uuid, ${seasonId}::uuid) rr
      join app.season_registration sr on sr.id = rr.registration_id
     where rr.division_id = ${divisionId}::uuid
     order by lower(rr.child_last_name), lower(rr.child_first_name), rr.registration_id`;
  const teams = await tx<TeamRow[]>`
    select t.id, t.name, (t.archived_at is not null) as archived
      from app.team t
     where t.season_id = ${seasonId}::uuid and t.organization_id = ${orgId}::uuid
       and t.division_id = ${divisionId}::uuid`;
  const counts = await rosterCounts(tx, orgId, seasonId);
  return {
    season: {
      id: season.id,
      name: season.name,
      ageAsOf: season.age_as_of,
      archived: season.archived,
    },
    orgName: season.org_name,
    division: { id: division.id, name: division.name },
    teams: teams.sort(compareTeamNames).map((t) => ({
      id: t.id,
      name: t.name,
      archived: t.archived,
      playerCount: counts?.team.get(t.id) ?? 0,
    })),
    players: players.map((p) => ({
      registrationId: p.registration_id,
      version: p.version,
      child: { firstName: p.child_first_name, lastName: p.child_last_name },
      grade: p.grade,
      ageOnAsOf: p.age_on_as_of,
      registeredAt: p.registered_at.toISOString(),
      outsideRange: isOutsideRange(division, p.grade, p.age_on_as_of),
      teamId: p.team_id,
    })),
    noTeamCount: counts?.divisionNoTeam.get(divisionId) ?? 0,
    needsDivisionCount: counts?.needsDivision ?? 0,
    can: { manage: mayManage && !season.archived },
  };
}

/** What a save did, from the database's per-row `change` (never from what the app ticked). */
export interface AddPlayersResult {
  added: number;
  moved: number;
  unchanged: number;
}

/** All or nothing (`app.add_registrations_to_team`): a stale row, a gone one or a closed team aborts the whole call. */
export async function addPlayersToTeam(
  tx: Tx,
  orgId: string,
  teamId: string,
  items: AddPlayersRequest["items"],
): Promise<AddPlayersResult> {
  const rows = await tx<{ registration_id: string; version: number; change: string }[]>`
    select registration_id, version, change
      from app.add_registrations_to_team(${orgId}::uuid, ${teamId}::uuid, ${JSON.stringify(items)}::text::jsonb)`;
  const result: AddPlayersResult = { added: 0, moved: 0, unchanged: 0 };
  for (const r of rows) {
    if (r.change === "added") result.added += 1;
    else if (r.change === "moved") result.moved += 1;
    else result.unchanged += 1;
  }
  return result;
}

/** The division the team belongs to (the team is already known to be of this season and org). */
export async function divisionOfTeam(tx: Tx, orgId: string, teamId: string): Promise<string> {
  const rows = await tx<{ division_id: string }[]>`
    select division_id from app.team where id = ${teamId}::uuid and organization_id = ${orgId}::uuid`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("gone");
  return r.division_id;
}

/** The team's name under RLS, for `SetTeamResponse`; null when no team. */
export async function teamRef(
  tx: Tx,
  orgId: string,
  teamId: string | null,
): Promise<{ id: string; name: string } | null> {
  if (teamId === null) return null;
  const rows = await tx<{ id: string; name: string }[]>`
    select id, name from app.team where id = ${teamId}::uuid and organization_id = ${orgId}::uuid`;
  return rows[0] ?? null;
}

/** The registration row's `updated_at` under RLS: the conflict body's time when the registration has ended meanwhile. */
export async function registrationUpdatedAt(
  tx: Tx,
  orgId: string,
  registrationId: string,
): Promise<string | null> {
  const rows = await tx<{ updated_at: Date }[]>`
    select updated_at from app.season_registration
     where id = ${registrationId}::uuid and organization_id = ${orgId}::uuid`;
  return rows[0]?.updated_at.toISOString() ?? null;
}
