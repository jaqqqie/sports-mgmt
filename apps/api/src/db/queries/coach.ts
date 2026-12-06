import type {
  CoachRoster,
  CoachTeamDetail,
  DivisionBasis,
  MyTeamRow,
  MyTeamsResponse,
  SchoolGrade,
  TeamPosition,
} from "@sm/contracts";
import { seasonStatus } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { orgToday } from "./seasons.js";

/**
 * The coach's own views (006, contracts/api.md "Coach routes"). The caller reads only through the two definer
 * functions `app.my_coached_teams()` and `app.my_team_people(team)`; no other table is read as the coach (FR-009,
 * Principle II), and nothing here compares a role key to a literal.
 */

interface CoachedRow {
  organization_id: string;
  org_name: string;
  league_name: string | null;
  season_id: string | null;
  season_name: string | null;
  season_start: string | null;
  season_end: string | null;
  season_age_as_of: string | null;
  division_name: string | null;
  division_basis: DivisionBasis | null;
  division_range_from: number | null;
  division_range_to: number | null;
  division_weight_limit_lb: number | null;
  team_id: string | null;
  team_name: string | null;
  assignment_id: string | null;
  assignment_version: number | null;
  role_key: string | null;
  role_label: string | null;
  position: TeamPosition | null;
  position_label: string | null;
}

async function coachedRows(tx: Tx): Promise<CoachedRow[]> {
  return tx<CoachedRow[]>`
    select c.organization_id, c.org_name, c.league_name, c.season_id, c.season_name,
           c.season_start::text as season_start, c.season_end::text as season_end,
           c.season_age_as_of::text as season_age_as_of, c.division_name, c.division_basis::text as division_basis,
           c.division_range_from::int as division_range_from, c.division_range_to::int as division_range_to,
           c.division_weight_limit_lb::int as division_weight_limit_lb, c.team_id, c.team_name, c.assignment_id,
           c.assignment_version::int as assignment_version, c.role_key, r.label as role_label,
           c.position::text as position,
           case c.position when 'head' then r.head_label when 'assistant' then r.assistant_label end as position_label
      from app.my_coached_teams() c
      left join app.role r on r.key = c.role_key`;
}

const byName = (a: { name: string }, b: { name: string }) => {
  const x = a.name.toLowerCase();
  const y = b.name.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

/** `GET /v1/teams` and the answer of step down: my teams by org, then season (start ascending). */
export async function myTeams(tx: Tx): Promise<MyTeamsResponse> {
  const rows = await coachedRows(tx);
  const others = await tx<{ team_id: string; first_name: string; last_name: string }[]>`
    select t.team_id, p.first_name, p.last_name
      from (select distinct team_id from app.my_coached_teams() where team_id is not null) t
     cross join lateral app.my_team_people(t.team_id) p
     where p.kind = 'staff' and not p.is_me`;
  const othersOf = new Map<string, { name: string }[]>();
  for (const o of others) {
    const list = othersOf.get(o.team_id) ?? [];
    list.push({ name: `${o.first_name} ${o.last_name}` });
    othersOf.set(o.team_id, list);
  }
  for (const list of othersOf.values()) list.sort(byName);

  const todays = new Map<string, string>();
  const out: MyTeamsResponse = { orgs: [] };
  for (const r of rows) {
    let org = out.orgs.find((o) => o.org.id === r.organization_id);
    if (!org) {
      org = { org: { id: r.organization_id, name: r.org_name }, seasons: [] };
      out.orgs.push(org);
    }
    if (
      r.season_id === null ||
      r.team_id === null ||
      r.team_name === null ||
      r.role_key === null ||
      r.season_name === null ||
      r.season_start === null ||
      r.season_end === null
    ) {
      continue; // an org with no teams: `seasons: []`
    }
    let today = todays.get(r.organization_id);
    if (today === undefined) {
      today = await orgToday(tx, r.organization_id);
      todays.set(r.organization_id, today);
    }
    let season = org.seasons.find((s) => s.season.id === r.season_id);
    if (!season) {
      season = {
        season: {
          id: r.season_id,
          name: r.season_name,
          status: seasonStatus(r.season_start, r.season_end, today),
          startDate: r.season_start,
          endDate: r.season_end,
        },
        teams: [],
      };
      org.seasons.push(season);
    }
    const row: MyTeamRow = {
      teamId: r.team_id,
      teamName: r.team_name,
      role: { key: r.role_key, label: r.role_label ?? r.role_key },
      position:
        r.position === null ? null : { key: r.position, label: r.position_label ?? r.position },
      others: othersOf.get(r.team_id) ?? [],
    };
    season.teams.push(row);
  }
  return out;
}

interface PeopleRow {
  kind: "staff" | "admin";
  first_name: string;
  last_name: string;
  role_key: string | null;
  role_label: string | null;
  role_plural_label: string | null;
  position: TeamPosition | null;
  position_label: string | null;
  is_me: boolean;
}

interface RosterRow {
  first_name: string;
  last_name: string;
  grade: SchoolGrade;
  age_on_as_of: number;
}

/**
 * 010 FR-012: the roster of a team of mine, or null when I don't hold `own_team_rosters.read` on it. Four columns and
 * no more: the database function returns exactly these and this maps them by name (no spread of the row).
 */
async function rosterOf(tx: Tx, teamId: string): Promise<CoachRoster | null> {
  const held = await tx<{ one: number }[]>`
    select 1 as one
     where ${teamId}::uuid in (select authz.my_team_ids_with('own_team_rosters.read'::app.permission_key))`;
  if (held.length === 0) return null;
  const rows = await tx<RosterRow[]>`
    select first_name, last_name, grade::text as grade, age_on_as_of::int as age_on_as_of
      from app.my_team_roster(${teamId}::uuid)`;
  return {
    players: rows.map((r) => ({
      firstName: r.first_name,
      lastName: r.last_name,
      grade: r.grade,
      ageOnAsOf: r.age_on_as_of,
    })),
  };
}

/** `GET /v1/teams/{teamId}`. A team that is not one of mine now is `404` (`app.my_team_people` raises `SM001`). */
export async function myTeam(tx: Tx, teamId: string): Promise<CoachTeamDetail> {
  const people = await tx<PeopleRow[]>`
    select p.kind, p.first_name, p.last_name, p.role_key, r.label as role_label, r.plural_label as role_plural_label,
           p.position::text as position,
           case p.position when 'head' then r.head_label when 'assistant' then r.assistant_label end as position_label,
           p.is_me
      from app.my_team_people(${teamId}::uuid) p
      left join app.role r on r.key = p.role_key`;
  const mine = (await coachedRows(tx)).filter((r) => r.team_id === teamId);
  const row = mine[0];
  if (
    !row ||
    row.season_id === null ||
    row.season_name === null ||
    row.season_start === null ||
    row.season_end === null ||
    row.season_age_as_of === null ||
    row.team_name === null ||
    row.team_id === null ||
    row.assignment_id === null ||
    row.assignment_version === null ||
    row.division_name === null ||
    row.division_basis === null ||
    row.division_range_from === null ||
    row.division_range_to === null
  ) {
    throw ApiProblem.of("not_found");
  }
  const today = await orgToday(tx, row.organization_id);
  const staff = people
    .filter((p) => p.kind === "staff" && p.role_key !== null)
    .map((p) => ({
      name: `${p.first_name} ${p.last_name}`,
      role: {
        key: p.role_key as string,
        label: p.role_label ?? (p.role_key as string),
        pluralLabel: p.role_plural_label ?? (p.role_key as string),
      },
      position:
        p.position === null ? null : { key: p.position, label: p.position_label ?? p.position },
      isMe: p.is_me,
      head: p.position === "head",
    }))
    .sort((a, b) => Number(b.head) - Number(a.head) || byName(a, b))
    .map(({ head: _head, ...rest }) => rest);
  const admins = people
    .filter((p) => p.kind === "admin")
    .map((p) => ({ name: `${p.first_name} ${p.last_name}` }))
    .sort(byName);
  return {
    org: { id: row.organization_id, name: row.org_name },
    leagueName: row.league_name,
    team: { id: row.team_id, name: row.team_name },
    division: {
      name: row.division_name,
      basis: row.division_basis,
      rangeFrom: row.division_range_from,
      rangeTo: row.division_range_to,
      weightLimitLb: row.division_weight_limit_lb,
    },
    season: {
      id: row.season_id,
      name: row.season_name,
      status: seasonStatus(row.season_start, row.season_end, today),
      startDate: row.season_start,
      endDate: row.season_end,
      ageAsOf: row.season_age_as_of,
    },
    staff,
    admins,
    me: { assignmentId: row.assignment_id, version: row.assignment_version },
    roster: await rosterOf(tx, teamId),
  };
}

/**
 * Step down from a team. The assignment must be mine and on the team in the path (else `404`, whoever else's it is);
 * the command checks it again under lock, with the version.
 */
export async function stepDown(
  tx: Tx,
  teamId: string,
  assignmentId: string,
  expectedVersion: number,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.team_assignment where id = ${assignmentId}::uuid and team_id = ${teamId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
  await tx`select app.step_down(${assignmentId}::uuid, ${expectedVersion}::int)`;
}
