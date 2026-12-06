/**
 * 010 (specs/010-rosters T003): helpers for the roster integration tests. Additive: `_util.ts`, `_registration-util.ts` and `_office.ts` are untouched,
 * and this file builds on `regWorld` (009's world: an org, an MFA-checked admin, Fall 2027 with relative dates and the four HCYFL grade divisions).
 * No new shared world per file: each file builds the small world it needs with `rosterWorld`, and only `rosters-org` builds the 38-child example.
 *
 * New fields are read from the raw JSON body where an existing contract is extended (so these tests compile and run before the contracts commit
 * lands); the new schemas (`DivisionRoster`, `AddPlayersResponse`, `SetTeamResponse`) parse through `parsed`.
 */
import { AddPlayersResponse, DivisionRoster, SetTeamResponse } from "@sm/contracts";
import { expect } from "vitest";
import type { Actor, ApiResponse, World } from "./_harness.js";
import {
  dobForAge,
  openRegistration,
  type RegWorld,
  registerOk,
  registrationUrl,
  regWorld,
} from "./_registration-util.js";
import { addTeam, type CoachUser, coachUser, parsed, teamIdOf } from "./_util.js";

const season = (orgId: string, seasonId: string) => `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
export const divisionRosterUrl = (orgId: string, seasonId: string, divisionId: string) =>
  `${season(orgId, seasonId)}/divisions/${divisionId}/roster`;
export const teamPlayersUrl = (orgId: string, seasonId: string, teamId: string) =>
  `${season(orgId, seasonId)}/teams/${teamId}/players`;
export const registrationTeamUrl = (orgId: string, seasonId: string, registrationId: string) =>
  `${registrationUrl(orgId, seasonId, registrationId)}/team`;
export const teamUrl = (orgId: string, seasonId: string, teamId: string) =>
  `${season(orgId, seasonId)}/teams/${teamId}`;

/** The spec's team names (en dash, as 005/006 write them), by division key of `regWorld` (hyphen). */
export const TEAMS = [
  ["K-2nd", "K–2nd Navy"],
  ["K-2nd", "K–2nd Gold"],
  ["3rd-4th", "3rd–4th Navy"],
  ["3rd-4th", "3rd–4th Gold"],
  ["3rd-4th", "3rd–4th White"],
  ["5th", "5th Navy"],
  ["5th", "5th Gold"],
  ["6th", "6th Navy"],
] as const;
export const NAVY = "3rd–4th Navy";
export const GOLD = "3rd–4th Gold";
export const WHITE = "3rd–4th White";
export const D34 = "3rd-4th";

export interface RosterWorld extends RegWorld {
  /** the registration link's code (registration is open) */
  code: string;
  /** team name -> team id */
  team: Record<string, string>;
}

/**
 * 009's world with registration open and teams added. Default teams: the 3rd–4th trio. `teams: "all"` adds the spec's eight (SC-004's world),
 * or give names from `TEAMS`.
 */
export async function rosterWorld(
  w: World,
  tag: string,
  opts: { teams?: "all" | readonly string[] } = {},
): Promise<RosterWorld> {
  const rw = await regWorld(w, tag);
  const opened = await openRegistration(rw);
  const want =
    opts.teams === "all"
      ? TEAMS
      : TEAMS.filter(([, n]) => (opts.teams ?? [NAVY, GOLD, WHITE]).includes(n));
  const team: Record<string, string> = {};
  for (const [div, name] of want) {
    const page = await addTeam(rw.admin, rw.org.orgId, rw.seasonId, rw.division[div] as string, {
      name,
    });
    team[name] = teamIdOf(page, name);
  }
  return { ...rw, code: opened.code, team };
}

export interface Kid {
  first: string;
  last: string;
  /** a `SchoolGrade` value: "k", "1" … */
  grade: string;
  /** a `regWorld` division key ("3rd-4th"), or null = Needs a division */
  division: string | null;
  age?: number;
}

/** A child of `guardian`, registered for the season (relative dates). Returns the registration and child ids. */
export async function enrol(
  w: World,
  rw: RosterWorld,
  guardian: Actor,
  kid: Kid,
): Promise<{ registrationId: string; childId: string }> {
  const gradeNum = kid.grade === "k" ? 0 : Number(kid.grade);
  const child = await w.createChild(guardian, {
    firstName: kid.first,
    lastName: kid.last,
    dateOfBirth: dobForAge(rw.ageAsOf, kid.age ?? 5 + gradeNum),
  });
  const registrationId = await registerOk(guardian, rw.code, child.id, {
    grade: kid.grade,
    divisionId: kid.division === null ? null : (rw.division[kid.division] as string),
  });
  return { registrationId, childId: child.id };
}

// --- requests ---------------------------------------------------------------------------------------------------------------------

export const rosterRaw = (admin: Actor, o: string, s: string, divisionId: string) =>
  admin.get(divisionRosterUrl(o, s, divisionId));
export async function divisionRoster(admin: Actor, o: string, s: string, divisionId: string) {
  return parsed(await rosterRaw(admin, o, s, divisionId), 200, DivisionRoster);
}

export interface AddItem {
  registrationId: string;
  expectedVersion: number;
}
export const addPlayers = (
  admin: Actor,
  o: string,
  s: string,
  teamId: string,
  items: readonly AddItem[],
) => admin.post(teamPlayersUrl(o, s, teamId), { items });
export async function addPlayersOk(
  admin: Actor,
  o: string,
  s: string,
  teamId: string,
  items: readonly AddItem[],
) {
  return parsed(await addPlayers(admin, o, s, teamId, items), 200, AddPlayersResponse);
}

export const setTeam = (
  admin: Actor,
  o: string,
  s: string,
  registrationId: string,
  expectedVersion: number,
  teamId: string | null,
) => admin.post(registrationTeamUrl(o, s, registrationId), { expectedVersion, teamId });
export async function setTeamOk(
  admin: Actor,
  o: string,
  s: string,
  registrationId: string,
  expectedVersion: number,
  teamId: string | null,
) {
  return parsed(
    await setTeam(admin, o, s, registrationId, expectedVersion, teamId),
    200,
    SetTeamResponse,
  );
}

/** The registration's version right now (admin's one-registration read, raw). */
export async function versionOf(
  admin: Actor,
  o: string,
  s: string,
  registrationId: string,
): Promise<number> {
  const res = await admin.get<{ version: number }>(registrationUrl(o, s, registrationId));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.version;
}

/** Puts a registration on a team with its current version; asserts 200. */
export async function putOn(
  rw: RosterWorld,
  registrationId: string,
  teamName: string | null,
): Promise<number> {
  const v = await versionOf(rw.admin, rw.org.orgId, rw.seasonId, registrationId);
  const out = await setTeamOk(
    rw.admin,
    rw.org.orgId,
    rw.seasonId,
    registrationId,
    v,
    teamName === null ? null : (rw.team[teamName] as string),
  );
  return out.version;
}

/** The roster's current items (id + version) for the given players, in the order given; for a save with current versions. */
export function currentItems(
  roster: { players: { registrationId: string; version: number }[] },
  ids: readonly string[],
): AddItem[] {
  return ids.map((id) => {
    const p = roster.players.find((x) => x.registrationId === id);
    expect(p, `registration ${id} is on the division roster`).toBeDefined();
    return { registrationId: id, expectedVersion: (p as { version: number }).version };
  });
}

/** The error body's `error` object, raw. */
export function errorOf(res: ApiResponse) {
  return (
    res.body as {
      error: {
        code: string;
        message: string;
        fields?: Record<string, string>;
        playerCount?: number;
        conflict?: { changedBy?: unknown; changedAt?: string; current?: unknown };
      };
    }
  ).error;
}

// --- notices, audit, activity ------------------------------------------------------------------------------------------------------

export interface RawNotice {
  id: string;
  kind: string;
  audience: string;
  childId: string | null;
  organizationId: string | null;
  params: Record<string, string>;
  target: { type: string; childId?: string; organizationId?: string };
}

/** Every notice of `actor` (all pages), raw, newest first. */
export async function allNotices(actor: Actor): Promise<RawNotice[]> {
  const items: RawNotice[] = [];
  let cursor: string | null = null;
  do {
    const query: Record<string, string | number> = { limit: 50 };
    if (cursor) query.cursor = cursor;
    const res = await actor.get<{ items: RawNotice[]; nextCursor: string | null }>("/v1/notices", {
      query,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    items.push(...res.body.items);
    cursor = res.body.nextCursor;
  } while (cursor);
  return items;
}

/** The actor's roster notices (`registration_team_*`), newest first. 009's `registration_*` kinds are not included. */
export async function rosterNotices(actor: Actor): Promise<RawNotice[]> {
  return (await allNotices(actor)).filter((n) => n.kind.startsWith("registration_team_"));
}

export interface RosterAuditRow {
  action: string;
  actor_adult_id: string | null;
  child_id: string | null;
  team_id: string | null;
  season_id: string;
  division_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Audit entries of a season (owner read, for counting and payloads only), oldest first. `like` is an SQL LIKE on the action. */
export async function seasonAudit(
  w: World,
  seasonId: string,
  like = "registration%",
): Promise<RosterAuditRow[]> {
  return w.sql<RosterAuditRow & Record<string, unknown>>(
    `select action, actor_adult_id, child_id, team_id, season_id, division_id, before, after
       from audit.entry where season_id = $1::uuid and action like $2 order by id`,
    [seasonId, like],
  );
}
export const teamAudit = (w: World, seasonId: string) =>
  seasonAudit(w, seasonId, "registration.team_%");

/** The team spots of a season (owner read): the current ones, and the history. */
export async function spotsOf(w: World, registrationId: string) {
  return w.sql<{
    team_id: string | null;
    ended_at: string | null;
    end_reason: string | null;
  }>(
    "select team_id, ended_at, end_reason::text as end_reason from app.team_spot where registration_id = $1::uuid order by started_at, id",
    [registrationId],
  );
}
export async function currentTeamIdOf(w: World, registrationId: string): Promise<string | null> {
  const rows = await w.sql<{ team_id: string | null }>(
    "select team_id from app.season_registration where id = $1::uuid",
    [registrationId],
  );
  return (rows[0] as { team_id: string | null }).team_id;
}

/** Child activity items of `actor` (guardian) for a child, raw, newest first. */
export async function childActivity(actor: Actor, childId: string) {
  const res = await actor.get<{
    items: {
      action: string;
      actor: { kind: string; name?: string };
      registration?: {
        orgName: string;
        seasonName: string;
        teamName?: string | null;
        fromTeamName?: string | null;
        divisionName?: string | null;
        fromDivisionName?: string | null;
      } | null;
    }[];
  }>(`/v1/children/${childId}/activity`, { query: { limit: 50 } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.items;
}

/** Org activity items, raw, newest first. */
export async function orgActivityRaw(admin: Actor, orgId: string) {
  const res = await admin.get<{
    items: {
      action: string;
      actor: { kind: string; name?: string; isMe?: boolean };
      season: { name: string } | null;
      registration: {
        childName: string | null;
        divisionName: string | null;
        fromDivisionName: string | null;
        teamName?: string | null;
        fromTeamName?: string | null;
      } | null;
    }[];
  }>(`/v1/admin/orgs/${orgId}/activity`, { query: { limit: 50 } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.items;
}

// --- people -------------------------------------------------------------------------------------------------------------------------

/** A signed-in adult who becomes a coach of `teamName` (invite, accept, confirm), with a real name; `coachUser` from `_util.ts` with the team looked up. */
export async function coachOf(
  w: World,
  rw: RosterWorld,
  tag: string,
  teamName: string,
  position: "head" | "assistant",
  name: { firstName: string; lastName: string },
  opts: { roleKey?: string } = {},
): Promise<CoachUser> {
  return coachUser(w, rw.admin, rw, rw.team[teamName] as string, position, tag, {
    ...name,
    ...opts,
  });
}

/** Everything a roster read may show, as a flat text, to scan for what must never be there. */
export const textOf = (res: ApiResponse): string => JSON.stringify(res.body);
