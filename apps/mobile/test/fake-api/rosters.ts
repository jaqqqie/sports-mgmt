/**
 * 010 (specs/010-rosters T018): the roster endpoints of the fake API (contracts/api.md "Admin"), as a wrapper around
 * `newApi(world)` the way `registrations.ts` does it, so `fake-api/index.ts` stays untouched until the mobile lane (T015)
 * folds this area in. Stage-4 file: excluded from jest and tsc.
 *
 * Self-contained on purpose: the season is `seasons-support`'s Fall 2027 (division ids `G`, teams `TID(n)`), and this wrapper
 * answers the registration reads itself, so it does not depend on the 009 fake's division ids (`DIVS`, which differ from `G`).
 *
 * World (`rosterApi(init)`): the example org's Fall 2027 with the SC-004 numbers (`exampleRows()`):
 *   38 active registrations, 9 with no team = 2 need a division + 3 in 3rd-4th + 4 in K-2nd;
 *   3rd-4th: 14 = Navy 5 (Ella Brooks, grade 2, is "Outside range") + Gold 4 (Leo Ortega) + White 2 + no team 3 (Isaiah Brown, Zoe Martinez, Lily Tran);
 *   K-2nd: 12 = Red 4 + Blue 4 + no team 4; 5th: 10 on 5th Navy / 5th Gold (Sofia Ortega on 5th Navy); 6th: none.
 * Controls: `api.ros` (state, `requests`, `resultOverride`, `canManage`, `noAccess`). Handlers answer what the real API answers:
 * 409 `edit_conflict` with `{changedBy, changedAt}` and no `current` (009's registration shape), 410 `gone`, 409 `season_archived`
 * / `team_archived`, 422 `fields.divisionId: "required"`, 404 `not_found` (`noAccess`). `api.fail(...)` for the roster paths is kept in this
 * wrapper's own list (same arguments and reply shape), every other path goes to the base fake's.
 *
 * Test ids this file's tests assume (the mobile lane renders them; proposed, none is in the plan yet):
 *   team page Roster card: roster-card, roster-heading (focus target), roster-no-team-line, roster-add, roster-row-<registrationId>,
 *     roster-remove-<registrationId>, roster-empty, roster-notice; Remove confirm (ConfirmDialog prefix `roster-remove`): -dialog/-words/-confirm/-cancel
 *   Add players: add-players-title (focus), add-players-cancel, add-players-filter-none, add-players-filter-other, add-players-row-<registrationId>,
 *     add-players-empty, add-players-needs-division, add-players-submit, add-players-conflict, add-players-error
 *   Registrations: registrations-heading, registrations-filter-all, registrations-filter-none, registrations-group-heading, registrations-row (009's)
 *   Registration view Team card: registration-team-heading, registration-team-option-<teamId|none>, registration-team-save,
 *     registration-team-needs-division, registration-team-text, registration-team-conflict, registration-team-notice
 *   Division page: division-team-row (009/005's), division-noteam-card, division-noteam-heading, division-noteam-row-<registrationId>,
 *     division-assign-<registrationId>, division-teams-heading (005's); Assign sheet: assign-sheet, assign-sheet-title,
 *     assign-sheet-team-<teamId>, assign-sheet-cancel
 *   Coach team page: coach-roster-card, coach-roster-heading, coach-roster-row, coach-roster-empty
 *   Child page Seasons card: child-season-team ("Team: <team>" / "Team not assigned yet"), child-season-staff (one per group)
 *   Team form refusal (ConfirmDialog prefix `team-has-players`): -dialog/-words/-confirm
 */

import type { SchoolGrade } from "@sm/domain";
import type { FakeApi } from "../_helpers";
import { newApi } from "../_support";
import {
  coltsSeason,
  fall27,
  G,
  ORG1,
  SID,
  season,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";
import { role } from "../staff-support";
import { guardianId } from "./registrations";

export const ORG_NAME = "Boerne Youth Chargers";
export const AT = "2027-05-21T15:00:00.000Z";
export const REGID = (n: number) => `a1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CHILDID = (n: number) => `c1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Team ids: 3rd-4th Navy / Gold / White, 5th Navy / Gold, K-2nd Red / Blue. */
export const T = {
  navy: TID(1),
  gold: TID(2),
  white: TID(3),
  fifthNavy: TID(4),
  fifthGold: TID(5),
  red: TID(6),
  blue: TID(7),
} as const;

export const ADMIN = { name: "Dana Whitfield", isMe: false };
export const ROSTER_PERMISSIONS = [
  "season_setup.read",
  "season_setup.manage",
  "staff.read",
  "staff.manage",
  "activity.read",
  "registrations.read",
  "registrations.manage",
  "rosters.manage",
] as never;

export interface Reg {
  id: string;
  childId: string;
  firstName: string;
  lastName: string;
  ageOnAsOf: number;
  /** "k" or "1".."12" (009's SchoolGrade). */
  grade: string;
  divisionId: string | null;
  teamId: string | null;
  version: number;
  registeredAt: string;
  guardians: string[];
  status: "active" | "withdrawn" | "removed";
}
export interface RTeam {
  id: string;
  name: string;
  divisionId: string;
  archived?: boolean;
}

/** Named people of the spec first (ids 1..), then fillers. `n` is the registration number (REGID(n)). */
export function reg(
  n: number,
  first: string,
  last: string,
  grade: string,
  divisionId: string | null,
  teamId: string | null,
  over: Partial<Reg> = {},
): Reg {
  const minute = String(n % 60).padStart(2, "0");
  return {
    id: REGID(n),
    childId: CHILDID(n),
    firstName: first,
    lastName: last,
    ageOnAsOf: 8,
    grade,
    divisionId,
    teamId,
    version: 1,
    registeredAt: `2027-05-21T15:${minute}:00.000Z`,
    guardians: [`Guardian of ${first}`],
    status: "active",
    ...over,
  };
}

/** The SC-004 registrations (38 active). Registration numbers: Navy 1-5, Gold 6-9, White 10-11, no team 3rd-4th 12-14, K-2nd 20-31, 5th 40-49, needs a division 60-61. */
export function exampleRows(): Reg[] {
  const g34 = G.g34;
  const rows: Reg[] = [
    // 3rd-4th Navy: 5 (Ella Brooks is grade 2 in a grades 3-4 division: Outside range)
    reg(1, "Ava", "Nguyen", "4", g34, T.navy, { ageOnAsOf: 9 }),
    reg(2, "Ella", "Brooks", "2", g34, T.navy, { ageOnAsOf: 7 }),
    reg(3, "Noah", "Adams", "3", g34, T.navy),
    reg(4, "Isla", "Chen", "3", g34, T.navy),
    reg(5, "Owen", "Davis", "4", g34, T.navy, { ageOnAsOf: 9 }),
    // Gold: 4 (Leo Ortega, born Mar 14, 2018: age 9 on Sep 1, 2027; head coach Ray Dawson)
    reg(6, "Leo", "Ortega", "3", g34, T.gold, {
      ageOnAsOf: 9,
      guardians: ["Priya Ortega", "Sam Ortega"],
    }),
    reg(7, "Ben", "Hall", "3", g34, T.gold),
    reg(8, "Cora", "Ivey", "4", g34, T.gold, { ageOnAsOf: 9 }),
    reg(9, "Dev", "Patel", "4", g34, T.gold, { ageOnAsOf: 9 }),
    // White: 2
    reg(10, "Mason", "Reed", "3", g34, T.white),
    reg(11, "Chloe", "Park", "4", g34, T.white, { ageOnAsOf: 9 }),
    // No team in 3rd-4th: 3
    reg(12, "Isaiah", "Brown", "3", g34, null),
    reg(13, "Zoe", "Martinez", "4", g34, null, { ageOnAsOf: 9 }),
    reg(14, "Lily", "Tran", "3", g34, null),
  ];
  // K-2nd: Red 4, Blue 4, no team 4 (ages 5-7)
  const k2: Array<[string, string]> = [
    ["Abe", "Lane"],
    ["Bea", "Moss"],
    ["Cal", "Nash"],
    ["Dot", "Owens"],
    ["Eve", "Pratt"],
    ["Fin", "Quinn"],
    ["Gus", "Rowe"],
    ["Hana", "Soto"],
    ["Kai", "Park"],
    ["Mia", "Lopez"],
    ["Eli", "Ross"],
    ["Ruby", "Shaw"],
  ];
  k2.forEach(([f, l], i) => {
    const t = i < 4 ? T.red : i < 8 ? T.blue : null;
    rows.push(reg(20 + i, f, l, i % 2 ? "1" : "k", G.k2, t, { ageOnAsOf: 6 }));
  });
  // 5th: 10 on teams
  const fifth: Array<[string, string]> = [
    ["Sofia", "Ortega"],
    ["Jon", "Ames"],
    ["Kit", "Bell"],
    ["Lou", "Cruz"],
    ["Max", "Dunn"],
    ["Ned", "Eaton"],
    ["Opal", "Fox"],
    ["Pia", "Gray"],
    ["Quin", "Hess"],
    ["Rex", "Ito"],
  ];
  fifth.forEach(([f, l], i) => {
    rows.push(reg(40 + i, f, l, "5", G.g5, i < 5 ? T.fifthNavy : T.fifthGold, { ageOnAsOf: 10 }));
  });
  // Needs a division: 2
  rows.push(reg(60, "Mia", "Castillo", "7", null, null, { ageOnAsOf: 12 }));
  rows.push(reg(61, "Jack", "Wu", "7", null, null, { ageOnAsOf: 12 }));
  // Ended registrations never show anywhere
  rows.push(reg(70, "Gone", "Withdrawn", "3", g34, T.navy, { status: "withdrawn" }));
  return rows;
}

export const exampleTeams = (): RTeam[] => [
  { id: T.navy, name: "3rd–4th Navy", divisionId: G.g34 },
  { id: T.gold, name: "3rd–4th Gold", divisionId: G.g34 },
  { id: T.white, name: "3rd–4th White", divisionId: G.g34 },
  { id: T.fifthNavy, name: "5th Navy", divisionId: G.g5 },
  { id: T.fifthGold, name: "5th Gold", divisionId: G.g5 },
  { id: T.red, name: "K–2nd Red", divisionId: G.k2 },
  { id: T.blue, name: "K–2nd Blue", divisionId: G.k2 },
];

const archivedBy = { at: "2027-11-02T12:00:00.000Z", by: { name: "Alice Rivera", isMe: true } };
export const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description: "Sees only the teams they coach.",
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  retired: false,
  permissions: ["own_teams.read"],
});

/** Fall 2027 (or the same season archived) with the given teams (`staff: []` so the 006 Coaches card renders), as `world.admin.seasons`. */
export function rosterSeason(teams: RTeam[], archivedSeason = false) {
  const base = fall27();
  const divisions = base.divisions.map((d) => ({
    ...d,
    teams: teams
      .filter((t) => t.divisionId === d.id)
      .map((t) =>
        team({
          id: t.id,
          name: t.name,
          divisionId: d.id,
          archived: t.archived ? archivedBy : null,
          staff: [],
        }),
      ),
  }));
  return season({
    id: SID.fall27,
    name: "Fall 2027",
    divisions: divisions as never,
    ...(archivedSeason ? { archived: { at: "2027-11-20T12:00:00.000Z", by: null } } : null),
  });
}

export interface RosterState {
  rows: Reg[];
  teams: RTeam[];
  archivedSeason: boolean;
  /** `DivisionRoster.can.manage` follows this (and the season not being archived); false = a reader without `rosters.manage`. */
  canManage: boolean;
  /** Every roster read and write answers 404 `not_found` (the caller lost `registrations.read`). */
  noAccess: boolean;
  /** Replaces the `result` an Add players save answers (the announcement is built from it, not from the ticks). */
  resultOverride: { added: number; moved: number; unchanged: number } | null;
  /** Added to every count `GET .../seasons/{id}` reports (Team.playerCount, Division.noTeamCount): proves a view reads its counts from `DivisionRoster` only. */
  seasonCountSkew: number;
  /** Roster writes, in order: `POST <path>` with their bodies. */
  requests: { path: string; body: unknown }[];
}
export type RosterApi = FakeApi & { ros: RosterState };

const reply = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const err = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  reply(status, { error: { code, message: "fake", ...extra } });
const conflict = () => ({ changedBy: ADMIN, changedAt: AT });

const gradeNo = (g: string) => (g === "k" ? 0 : /^\d+$/.test(g) ? Number(g) : null);
const DIVISIONS = fall27().divisions;
const divOf = (id: string | null) => DIVISIONS.find((d) => d.id === id) ?? null;
const outside = (divisionId: string | null, grade: string, age: number) => {
  const d = divOf(divisionId);
  if (!d) return false;
  const n = d.basis === "age" ? age : gradeNo(grade);
  return n === null || n < d.rangeFrom || n > d.rangeTo;
};

export function rosterApi(
  init: {
    rows?: Reg[];
    teams?: RTeam[];
    archivedSeason?: boolean;
    canManage?: boolean;
    world?: Record<string, unknown>;
  } = {},
): RosterApi {
  const ros: RosterState = {
    rows: init.rows ?? exampleRows(),
    teams: init.teams ?? exampleTeams(),
    archivedSeason: init.archivedSeason ?? false,
    canManage: init.canManage ?? true,
    noAccess: false,
    resultOverride: null,
    seasonCountSkew: 0,
    requests: [],
  };
  const world = {
    ...seasonsWorld({
      org1: [rosterSeason(ros.teams, ros.archivedSeason)],
      org2: [coltsSeason()],
      chargersOver: { permissions: ROSTER_PERMISSIONS },
    }),
    roles: [COACH],
    ...init.world,
  };
  const base = newApi(world as never) as unknown as FakeApi & {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = base.handle.bind(base);
  const prevFail = base.fail.bind(base);

  const active = () => ros.rows.filter((r) => r.status === "active");
  const activeTeams = (divisionId: string | null) =>
    ros.teams.filter((t) => t.divisionId === divisionId && !t.archived);
  const countOn = (teamId: string) => active().filter((r) => r.teamId === teamId).length;
  const teamName = (id: string | null) => ros.teams.find((t) => t.id === id)?.name ?? null;
  const byName = (a: Reg, b: Reg) =>
    a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);

  const player = (r: Reg) => ({
    registrationId: r.id,
    version: r.version,
    child: { firstName: r.firstName, lastName: r.lastName },
    grade: r.grade,
    ageOnAsOf: r.ageOnAsOf,
    registeredAt: r.registeredAt,
    outsideRange: outside(r.divisionId, r.grade, r.ageOnAsOf),
    teamId: r.teamId,
  });
  const divisionRoster = (divisionId: string) => {
    const d = divOf(divisionId);
    return {
      season: {
        id: SID.fall27,
        name: "Fall 2027",
        ageAsOf: "2027-09-01",
        archived: ros.archivedSeason,
      },
      orgName: ORG_NAME,
      division: { id: divisionId, name: d?.name ?? "" },
      teams: ros.teams
        .filter((t) => t.divisionId === divisionId)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((t) => ({
          id: t.id,
          name: t.name,
          archived: !!t.archived,
          playerCount: countOn(t.id),
        })),
      players: active()
        .filter((r) => r.divisionId === divisionId)
        .sort(byName)
        .map(player),
      noTeamCount: active().filter((r) => r.divisionId === divisionId && r.teamId === null).length,
      needsDivisionCount: active().filter((r) => r.divisionId === null).length,
      can: { manage: ros.canManage && !ros.archivedSeason },
    };
  };
  const divisionDto = (id: string) => {
    const d = divOf(id);
    return {
      id,
      name: d?.name,
      basis: d?.basis,
      rangeFrom: d?.rangeFrom,
      rangeTo: d?.rangeTo,
      weightLimitLb: d?.weightLimitLb ?? null,
    };
  };
  const listRow = (r: Reg) => ({
    id: r.id,
    child: { firstName: r.firstName, lastName: r.lastName },
    grade: r.grade,
    guardianNames: r.guardians,
    registeredAt: r.registeredAt,
    outsideRange: outside(r.divisionId, r.grade, r.ageOnAsOf),
    team: r.teamId ? { id: r.teamId, name: teamName(r.teamId) } : null,
  });
  const newestFirst = (a: Reg, b: Reg) => b.registeredAt.localeCompare(a.registeredAt);
  const detail = (r: Reg) => ({
    id: r.id,
    version: r.version,
    season: {
      id: SID.fall27,
      name: "Fall 2027",
      ageAsOf: "2027-09-01",
      archived: ros.archivedSeason,
    },
    orgName: ORG_NAME,
    child: {
      firstName: r.firstName,
      lastName: r.lastName,
      dateOfBirth: "2018-03-14",
      ageOnAsOf: r.ageOnAsOf,
    },
    grade: r.grade,
    division: r.divisionId ? divisionDto(r.divisionId) : null,
    outsideRange: outside(r.divisionId, r.grade, r.ageOnAsOf),
    recommended: DIVISIONS.filter((d) => !outside(d.id, r.grade, r.ageOnAsOf)).map((d) => ({
      id: d.id,
      name: d.name,
    })),
    guardians: r.guardians.map((g, i) => ({
      id: guardianId(i),
      firstName: g.split(" ")[0],
      lastName: g.split(" ")[1] ?? "",
      phone: "+14155550101",
      email: null,
      isRegistrant: true,
    })),
    registeredBy: { name: r.guardians[0] ?? "", isMe: false },
    registeredAt: r.registeredAt,
    divisions: DIVISIONS.map((d) => ({ id: d.id, name: d.name })),
    updatedAt: AT,
    updatedBy: null,
    team: r.teamId ? { id: r.teamId, name: teamName(r.teamId) } : null,
    teamChoices: activeTeams(r.divisionId).map((t) => ({
      id: t.id,
      name: t.name,
      playerCount: countOn(t.id),
    })),
    can: {
      place: !ros.archivedSeason,
      remove: !ros.archivedSeason,
      setTeam: ros.canManage && !ros.archivedSeason && r.divisionId !== null,
      openPrivate: false,
      seeWaivers: false,
      hideAddress: false,
    },
    details: null,
  });

  // `api.fail(...)` for the roster paths (see the header).
  const failures: {
    method: string;
    path: string | RegExp;
    failure: "network" | { status: number; code: string; fields?: Record<string, string> };
    left: number;
  }[] = [];
  const mine = (p: string | RegExp) => /roster|players|\/team\b|registrations/.test(String(p));
  base.fail = ((method: string, path: string | RegExp, failure: never, times = 1) => {
    if (mine(path)) failures.push({ method, path, failure, left: times });
    else prevFail(method as never, path, failure, times);
  }) as typeof base.fail;
  const matchesPath = (full: string, want: string | RegExp) =>
    typeof want === "string"
      ? full === want || full.split("?")[0] === want
      : want.test(full) || want.test(full.split("?")[0] as string);

  const seasonBase = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}`;
  /** The requests this wrapper answers itself (the base fake logs the rest): logged here so `api.callsTo` sees them. */
  const MINE_PATH =
    /^\/(divisions\/[^/]+\/roster|teams\/[^/]+\/players|registrations(\/[^/]+(\/team|\/division|\/remove)?)?)$/;

  base.handle = async (input: unknown, opts: { method?: string; body?: unknown } = {}) => {
    const method = (opts.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const path = url.pathname;
    const body = typeof opts.body === "string" ? JSON.parse(opts.body) : undefined;
    if (MINE_PATH.test(path.slice(seasonBase.length))) {
      (base.calls as { method: string; path: string; body?: unknown }[]).push({
        method,
        path: `${path}${url.search}`,
        ...(body !== undefined ? { body } : null),
      });
    }
    const hit = failures.find(
      (f) => f.left > 0 && f.method === method && matchesPath(`${path}${url.search}`, f.path),
    );
    if (hit) {
      hit.left -= 1;
      if (hit.failure === "network") throw new TypeError("Network request failed");
      const { status, code, fields } = hit.failure;
      return reply(status, {
        error: {
          code,
          message: "fake",
          ...(fields ? { fields } : null),
          ...(code === "edit_conflict" ? { conflict: conflict() } : null),
        },
      });
    }
    const record = () => ros.requests.push({ path: `${method} ${path}`, body });
    const rest = path.startsWith(`${seasonBase}/`) ? path.slice(seasonBase.length) : null;

    if (rest !== null) {
      if (
        ros.noAccess &&
        /^\/(divisions\/[^/]+\/roster|teams\/[^/]+\/players|registrations(\/.*)?)$/.test(rest)
      )
        return err(404, "not_found");

      const rosterRead = /^\/divisions\/([^/]+)\/roster$/.exec(rest);
      if (method === "GET" && rosterRead) {
        const id = rosterRead[1] as string;
        if (!divOf(id)) return err(410, "gone");
        return reply(200, divisionRoster(id));
      }

      const add = /^\/teams\/([^/]+)\/players$/.exec(rest);
      if (method === "POST" && add) {
        record();
        const t = ros.teams.find((x) => x.id === add[1]);
        if (!t) return err(410, "gone", { fields: { teamId: "gone" } });
        if (ros.archivedSeason) return err(409, "season_archived");
        if (t.archived) return err(409, "team_archived");
        const items = (body as { items: { registrationId: string; expectedVersion: number }[] })
          .items;
        const picked: Reg[] = [];
        for (const it of items) {
          const r = ros.rows.find((x) => x.id === it.registrationId);
          if (!r) return err(410, "gone");
          // The version check comes first: a registration that ended or moved meanwhile has a newer version (US1-6).
          if (r.version !== it.expectedVersion)
            return err(409, "edit_conflict", { conflict: conflict() });
          if (r.status !== "active" || r.divisionId !== t.divisionId) return err(410, "gone");
          picked.push(r);
        }
        const result = { added: 0, moved: 0, unchanged: 0 };
        for (const r of picked) {
          if (r.teamId === t.id) result.unchanged += 1;
          else {
            if (r.teamId === null) result.added += 1;
            else result.moved += 1;
            r.teamId = t.id;
            r.version += 1;
          }
        }
        return reply(200, {
          ...divisionRoster(t.divisionId),
          result: ros.resultOverride ?? result,
        });
      }

      const setTeam = /^\/registrations\/([^/]+)\/team$/.exec(rest);
      if (method === "POST" && setTeam) {
        record();
        const r = ros.rows.find((x) => x.id === setTeam[1]);
        if (r?.status !== "active") return err(410, "gone");
        const b = body as { expectedVersion: number; teamId: string | null };
        if (ros.archivedSeason) return err(409, "season_archived");
        if (r.divisionId === null)
          return err(422, "validation_failed", { fields: { divisionId: "required" } });
        if (r.version !== b.expectedVersion)
          return err(409, "edit_conflict", { conflict: conflict() });
        if (b.teamId !== null) {
          const t = ros.teams.find((x) => x.id === b.teamId);
          if (!t || t.divisionId !== r.divisionId)
            return err(410, "gone", { fields: { teamId: "gone" } });
          if (t.archived) return err(409, "team_archived");
        }
        if (r.teamId !== b.teamId) {
          r.teamId = b.teamId;
          r.version += 1;
        }
        return reply(200, {
          version: r.version,
          team: r.teamId ? { id: r.teamId, name: teamName(r.teamId) } : null,
        });
      }

      const place = /^\/registrations\/([^/]+)\/division$/.exec(rest);
      if (method === "POST" && place) {
        record();
        const r = ros.rows.find((x) => x.id === place[1]);
        if (r?.status !== "active") return err(410, "gone");
        if (ros.archivedSeason) return err(409, "season_archived");
        const b = body as { expectedVersion: number; divisionId: string };
        if (r.version !== b.expectedVersion)
          return err(409, "edit_conflict", { conflict: conflict() });
        if (!divOf(b.divisionId)) return err(410, "gone", { fields: { divisionId: "gone" } });
        r.divisionId = b.divisionId;
        r.teamId = null;
        r.version += 1;
        return reply(200, detail(r));
      }

      const remove = /^\/registrations\/([^/]+)\/remove$/.exec(rest);
      if (method === "POST" && remove) {
        record();
        const r = ros.rows.find((x) => x.id === remove[1]);
        if (r?.status !== "active") return err(410, "gone");
        if (r.version !== (body as { expectedVersion: number }).expectedVersion)
          return err(409, "edit_conflict", { conflict: conflict() });
        r.status = "removed";
        r.teamId = null;
        return reply(204);
      }

      if (method === "GET" && rest === "/registrations") {
        const act = active().sort(newestFirst);
        const placed = (id: string) => act.filter((r) => r.divisionId === id);
        const needs = act.filter((r) => r.divisionId === null);
        return reply(200, {
          season: { id: SID.fall27, name: "Fall 2027", ageAsOf: "2027-09-01" },
          orgName: ORG_NAME,
          needsDivision: needs.map(listRow),
          divisions: DIVISIONS.map((d) => ({
            division: divisionDto(d.id),
            rows: placed(d.id).map(listRow),
            noTeamCount: placed(d.id).filter((r) => r.teamId === null).length,
          })),
          total: act.length,
          noTeamTotal:
            needs.length + act.filter((r) => r.divisionId !== null && r.teamId === null).length,
        });
      }
      const one = /^\/registrations\/([^/]+)$/.exec(rest);
      if (method === "GET" && one) {
        const r = ros.rows.find((x) => x.id === one[1]);
        return r?.status !== "active" ? err(410, "gone") : reply(200, detail(r));
      }
    }

    if (method === "GET" && path === seasonBase) {
      const res = (await inner(input, opts)) as { json(): Promise<Record<string, unknown>> };
      const page = await res.json();
      return reply(200, {
        ...page,
        divisions: (page.divisions as { id: string; teams: { id: string }[] }[]).map((d) => ({
          ...d,
          noTeamCount:
            active().filter((r) => r.divisionId === d.id && r.teamId === null).length +
            ros.seasonCountSkew,
          teams: d.teams.map((t) => ({
            ...t,
            playerCount: countOn(t.id) + ros.seasonCountSkew,
          })),
        })),
      });
    }
    return inner(input, opts);
  };
  return Object.assign(base, { ros });
}

/** Opens a coach's world (`world.coach`) for `coach-roster.test.tsx`; the roster is what the API would answer in `CoachTeamDetail.roster`. */
export const coachPlayer = (
  firstName: string,
  lastName: string,
  grade: SchoolGrade,
  ageOnAsOf: number,
) => ({
  firstName,
  lastName,
  grade,
  ageOnAsOf,
});
