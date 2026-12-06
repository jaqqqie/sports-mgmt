/**
 * /v1/admin/orgs/{orgId}/seasons* handlers for the fake API (contracts/api.md, 004), plus the test controls.
 * World: `AdminWorld.seasons` (per-org `SeasonDetail[]`, stored as the service would hold them) and
 * `AdminWorld.today` (the org's today, default "2027-08-10"). Status, order, `can` and `today` are recomputed on
 * every read, so a test that moves `today` or edits a season sees the effect (`present`).
 *
 * Like the 002 fake it does not model the MFA gate: a test makes a route answer 403 with `api.fail(...)` or
 * `controls.failNext(route, "mfa_required")`. Request bodies are checked against the `@sm/contracts` request
 * schemas (a screen that sends a malformed body fails the test with a 422). Error ids follow the contract:
 * `410 gone` for an unknown season or division in a known org, `404` for an unknown org.
 *
 * Controls (reachable as `api.seasons`):
 *   failNext(route, "network" | "mfa_required" | status)   the next request to `route` fails; nothing is committed
 *   commitThenDropResponse(route)                          the next request to `route` commits, the client sees a network error
 *   changeAsOtherAdmin(id, { by, at, patch? })             another admin saved a season or division (bumps its version)
 *   removeAsOtherAdmin(id)                                 another admin deleted the season / removed the division / deleted the team
 *                                                          (changeAsOtherAdmin also takes a team id; `patch.divisionId` moves it)
 *   requests                                               every season request, in order (`route`, `method`, `path`, `body`)
 * `route` is the `seasonsApi` method name, or for teams `addTeam` | `updateTeam` | `archiveTeam` | `restoreTeam` | `deleteTeam`,
 * or (006) `createInvite` | `assignStaff` | `positionStaff` | `unassignStaff`.
 */
import {
  type ApiErrorCode,
  type ChangedBy,
  type CopySource,
  type Division,
  DivisionCreateRequest,
  DivisionUpdateRequest,
  type EditConflict,
  type SeasonCard,
  SeasonCreateRequest,
  type SeasonDetail,
  type SeasonsSummary,
  SeasonUpdateRequest,
  type Team,
  TeamCreateRequest,
  TeamUpdateRequest,
  VersionRequest,
} from "@sm/contracts";
import {
  compareDivisions,
  compareSeasonsForCard,
  compareTeamNames,
  SEASON_LIMITS,
  STAFF_LIMITS,
  seasonStatus,
  TEAM_LIMITS,
} from "@sm/domain";
import type { FakeWorld } from "../_helpers";
import type { AdminWorld } from "./admin";
import { created, fail, noContent, ok, type Reply, type RouteTable } from "./engine";

export const DEFAULT_TODAY = "2027-08-10";

export const adminOf = (world: FakeWorld): AdminWorld => {
  world.admin ??= { orgs: [], activity: {}, acceptances: {}, lookups: {} };
  return world.admin;
};
export const todayOf = (w: AdminWorld): string => w.today ?? DEFAULT_TODAY;
export const listOf = (w: AdminWorld, orgId: string): SeasonDetail[] => {
  w.seasons ??= {};
  w.seasons[orgId] ??= [];
  return w.seasons[orgId] as SeasonDetail[];
};
export const nowIso = (): string => new Date(Date.now()).toISOString();
export const meOf = (world: FakeWorld): ChangedBy => ({
  name: `${world.me.profile?.firstName ?? ""} ${world.me.profile?.lastName ?? ""}`.trim(),
  isMe: true,
});
const lower = (s: string) => s.toLowerCase();
const activeCount = (d: Division): number => d.teams.filter((t) => t.archived === null).length;

/** A team's `can` from its own state and the season's (contracts/api.md "Shared shapes"). */
export function teamCan(
  team: Pick<Team, "archived">,
  seasonArchived: boolean,
  grants: Grants = ALL_GRANTS,
): Team["can"] {
  const open = !seasonArchived && team.archived === null;
  return {
    edit: open && grants.manage,
    archive: open && grants.manage,
    delete: open && grants.manage,
    restore: !seasonArchived && team.archived !== null && grants.manage,
    addStaff: open && grants.staffManage,
  };
}

/** What the caller's permissions in the org change in a season's answer (007): `can.*` follow `season_setup.manage`, `staff` follows `staff.read`. */
export interface Grants {
  manage: boolean;
  staffRead: boolean;
  staffManage: boolean;
}
export const ALL_GRANTS: Grants = { manage: true, staffRead: true, staffManage: true };
export const grantsOf = (perms: readonly string[] | undefined): Grants =>
  perms
    ? {
        manage: perms.includes("season_setup.manage"),
        staffRead: perms.includes("staff.read"),
        staffManage: perms.includes("staff.manage"),
      }
    : ALL_GRANTS;
/** The permissions the caller holds in the org a season belongs to (all of them when the season is in no org of the world). */
export function grantsFor(w: AdminWorld, season: SeasonDetail): Grants {
  for (const [orgId, list] of Object.entries(w.seasons ?? {})) {
    if (list.includes(season)) return grantsOf(w.orgs.find((o) => o.id === orgId)?.permissions);
  }
  return ALL_GRANTS;
}

/** A division as the API answers it: teams in name order with their `can`, counts and the division's `can`. */
export function deriveDivision(
  division: Division,
  seasonArchived: boolean,
  grants: Grants = ALL_GRANTS,
): Division {
  const teams = division.teams
    .map((t) => ({
      ...t,
      divisionId: division.id,
      staff: grants.staffRead ? t.staff : null,
      can: teamCan(t, seasonArchived, grants),
    }))
    .sort((a, b) => compareTeamNames({ id: a.id, name: a.name }, { id: b.id, name: b.name }));
  const archivedTeamCount = teams.filter((t) => t.archived !== null).length;
  return {
    ...division,
    teams,
    teamCount: teams.length - archivedTeamCount,
    archivedTeamCount,
    can: {
      addTeam: grants.manage && !seasonArchived && teams.length < TEAM_LIMITS.maxPerDivision,
      edit: grants.manage && !seasonArchived,
      remove: grants.manage && !seasonArchived,
    },
  };
}

/** A season as the API answers it: status, `today`, `can`, `limits`, division and team order, counts recomputed. */
export function present(
  season: SeasonDetail,
  today: string,
  grants: Grants = ALL_GRANTS,
): SeasonDetail {
  const archived = season.archived !== null;
  const divisions = season.divisions
    .map((d) => deriveDivision(d, archived, grants))
    .sort(compareDivisions);
  return {
    ...season,
    divisions,
    status: seasonStatus(season.startDate, season.endDate, today),
    today,
    teamCount: divisions.reduce((n, d) => n + d.teamCount, 0),
    limits: {
      maxDivisions: SEASON_LIMITS.maxDivisions,
      maxTeamsPerDivision: TEAM_LIMITS.maxPerDivision,
      maxStaffPerTeam: STAFF_LIMITS.maxPerTeam,
    },
    can: {
      edit: grants.manage && !archived,
      addDivision: grants.manage && !archived && divisions.length < SEASON_LIMITS.maxDivisions,
      archive: grants.manage && !archived,
      restore: grants.manage && archived,
      delete: grants.manage && !archived && divisions.length === 0,
    },
  };
}

const card = (s: SeasonDetail, today: string): SeasonCard => ({
  id: s.id,
  name: s.name,
  sport: s.sport,
  startDate: s.startDate,
  endDate: s.endDate,
  status: seasonStatus(s.startDate, s.endDate, today),
  divisionCount: s.divisions.length,
});

/** `OrgDetail.seasons` from the world's seasons for the org (not archived, ordered; archived counted). */
export function seasonsSummary(seasons: readonly SeasonDetail[], today: string): SeasonsSummary {
  return {
    today,
    items: seasons
      .filter((s) => !s.archived)
      .map((s) => card(s, today))
      .sort(compareSeasonsForCard),
    archivedCount: seasons.filter((s) => s.archived).length,
  };
}

export const byStartDescThenName = (
  a: { startDate: string; name: string },
  b: { startDate: string; name: string },
) =>
  a.startDate < b.startDate
    ? 1
    : a.startDate > b.startDate
      ? -1
      : lower(a.name).localeCompare(lower(b.name));

export function conflictReply(
  world: FakeWorld,
  season: SeasonDetail,
  who: { updatedBy: ChangedBy | null; updatedAt: string },
): Reply {
  return {
    status: 409,
    body: {
      error: {
        code: "edit_conflict",
        message: "fake",
        conflict: {
          changedBy: who.updatedBy,
          changedAt: who.updatedAt,
          current: present(season, todayOf(adminOf(world)), grantsFor(adminOf(world), season)),
        },
      },
    },
  };
}

export const validation = (
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): Reply => {
  const fields: Record<string, string> = {};
  for (const i of issues) fields[String(i.path[0] ?? "body")] = i.message || "invalid";
  return fail(422, "validation_failed", fields);
};

type Located = { w: AdminWorld; seasons: SeasonDetail[]; season: SeasonDetail; today: string };

export type SeasonRoute =
  | "archived"
  | "copySources"
  | "create"
  | "season"
  | "update"
  | "archive"
  | "restore"
  | "delete"
  | "addDivision"
  | "updateDivision"
  | "removeDivision"
  | "addTeam"
  | "updateTeam"
  | "archiveTeam"
  | "restoreTeam"
  | "deleteTeam"
  | "createInvite"
  | "assignStaff"
  | "positionStaff"
  | "unassignStaff";

const ROUTE_PATTERNS: Array<[SeasonRoute, string, RegExp]> = [
  ["archived", "GET", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/archived$/],
  ["copySources", "GET", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/copy-sources$/],
  ["create", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons$/],
  ["season", "GET", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+$/],
  ["update", "PATCH", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+$/],
  ["archive", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/archive$/],
  ["restore", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/restore$/],
  ["delete", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/delete$/],
  ["addDivision", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/divisions$/],
  ["updateDivision", "PATCH", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/divisions\/[^/]+$/],
  [
    "removeDivision",
    "POST",
    /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/divisions\/[^/]+\/remove$/,
  ],
  ["addTeam", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/divisions\/[^/]+\/teams$/],
  ["updateTeam", "PATCH", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+$/],
  ["archiveTeam", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/archive$/],
  ["restoreTeam", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/restore$/],
  ["deleteTeam", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/delete$/],
  // 006 (`fake-api/staff.ts`, `fake-api/admin.ts`): the invite create and the team-staff writes share these controls.
  ["createInvite", "POST", /^\/v1\/admin\/orgs\/[^/]+\/invites$/],
  ["assignStaff", "POST", /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/staff$/],
  [
    "positionStaff",
    "POST",
    /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/staff\/[^/]+\/position$/,
  ],
  [
    "unassignStaff",
    "POST",
    /^\/v1\/admin\/orgs\/[^/]+\/seasons\/[^/]+\/teams\/[^/]+\/staff\/[^/]+\/remove$/,
  ],
];

export function seasonRouteOf(method: string, pathname: string): SeasonRoute | null {
  for (const [name, m, pattern] of ROUTE_PATTERNS)
    if (m === method && pattern.test(pathname)) return name;
  return null;
}

export type FailKind = "network" | "mfa_required" | number;
export interface SeasonRequestLog {
  route: SeasonRoute;
  method: string;
  path: string;
  body: unknown;
}

export interface SeasonsFake {
  failNext(route: SeasonRoute, kind: FailKind): void;
  commitThenDropResponse(route: SeasonRoute): void;
  changeAsOtherAdmin(
    id: string,
    o: { by: { name: string; isMe: boolean } | null; at: string; patch?: Record<string, unknown> },
  ): void;
  removeAsOtherAdmin(id: string): void;
  readonly requests: readonly SeasonRequestLog[];
  /** Called by `createFakeApi` before a season handler runs: logs, and answers a queued failure. */
  intercept(method: string, pathname: string, body: unknown): Reply | "network" | null;
  /** Called after the handler ran: true when the client must see a network error instead of the answer. */
  dropAfterCommit(method: string, pathname: string): boolean;
  /**
   * The `conflict` body for a `409 edit_conflict` a test raised with `api.fail` on a season-scoped path: who changed it
   * (unknown), when, and the whole season as it is in the world. Undefined for any other path.
   */
  conflictFor(pathname: string): EditConflict | undefined;
}

const CODE_BY_STATUS = (status: number): ApiErrorCode =>
  status === 401
    ? "unauthenticated"
    : status === 403
      ? "mfa_required"
      : status === 404
        ? "not_found"
        : status === 410
          ? "gone"
          : status === 422
            ? "validation_failed"
            : status === 429
              ? "rate_limited"
              : status >= 500
                ? "internal"
                : "bad_request";

export function createSeasonsFake(world: FakeWorld): SeasonsFake {
  const requests: SeasonRequestLog[] = [];
  const failures: Array<{ route: SeasonRoute; kind: FailKind }> = [];
  const drops: SeasonRoute[] = [];

  const everySeason = (): SeasonDetail[] => Object.values(adminOf(world).seasons ?? {}).flat();

  return {
    requests,
    failNext: (route, kind) => void failures.push({ route, kind }),
    commitThenDropResponse: (route) => void drops.push(route),

    changeAsOtherAdmin(id, { by, at, patch = {} }) {
      for (const season of everySeason()) {
        if (season.id === id) {
          Object.assign(season, patch, {
            version: season.version + 1,
            updatedAt: at,
            updatedBy: by,
          });
          return;
        }
        const division = season.divisions.find((d) => d.id === id);
        if (division) {
          Object.assign(division, patch, {
            version: division.version + 1,
            updatedAt: at,
            updatedBy: by,
          });
          return;
        }
        for (const d of season.divisions) {
          const team = d.teams.find((t) => t.id === id);
          if (!team) continue;
          // A `divisionId` in the patch moves the team (another admin moved it).
          const target =
            d.id === patch.divisionId ? d : season.divisions.find((x) => x.id === patch.divisionId);
          Object.assign(team, patch, { version: team.version + 1, updatedAt: at, updatedBy: by });
          if (target && target !== d) {
            d.teams = d.teams.filter((t) => t.id !== id);
            target.teams.push(team);
          }
          return;
        }
      }
      throw new Error(`changeAsOtherAdmin: no season, division or team ${id}`);
    },

    removeAsOtherAdmin(id) {
      const w = adminOf(world);
      for (const [orgId, list] of Object.entries(w.seasons ?? {})) {
        if (list.some((s) => s.id === id)) {
          (w.seasons as Record<string, SeasonDetail[]>)[orgId] = list.filter((s) => s.id !== id);
          return;
        }
        const owner = list.find((s) => s.divisions.some((d) => d.id === id));
        if (owner) {
          owner.divisions = owner.divisions.filter((d) => d.id !== id);
          return;
        }
        const home = list.flatMap((x) => x.divisions).find((d) => d.teams.some((t) => t.id === id));
        if (home) {
          home.teams = home.teams.filter((t) => t.id !== id);
          return;
        }
      }
      throw new Error(`removeAsOtherAdmin: no season, division or team ${id}`);
    },

    intercept(method, pathname, body) {
      const route = seasonRouteOf(method, pathname);
      if (!route) return null;
      requests.push({ route, method, path: pathname, body });
      const at = failures.findIndex((f) => f.route === route);
      if (at < 0) return null;
      const [hit] = failures.splice(at, 1);
      if (!hit || hit.kind === "network") return "network";
      const status = hit.kind === "mfa_required" ? 403 : hit.kind;
      return fail(status, hit.kind === "mfa_required" ? "mfa_required" : CODE_BY_STATUS(status));
    },

    conflictFor(pathname) {
      const m = /^\/v1\/admin\/orgs\/([^/]+)\/seasons\/([^/]+)\//.exec(pathname);
      const season = m && listOf(adminOf(world), m[1] as string).find((s) => s.id === m[2]);
      return season
        ? {
            changedBy: null,
            changedAt: nowIso(),
            current: present(season, todayOf(adminOf(world)), grantsFor(adminOf(world), season)),
          }
        : undefined;
    },

    dropAfterCommit(method, pathname) {
      const route = seasonRouteOf(method, pathname);
      const at = route ? drops.indexOf(route) : -1;
      if (at < 0) return false;
      drops.splice(at, 1);
      return true;
    },
  };
}

/** The team (and its division) in a season, or null. */
export const findTeam = (season: SeasonDetail, id: string | undefined) => {
  for (const d of season.divisions) {
    const team = d.teams.find((t) => t.id === id);
    if (team) return { team, division: d };
  }
  return null;
};

export function installSeasons(t: RouteTable): void {
  let counter = 0;
  const divisionId = () => {
    counter += 1;
    return `d2000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
  };

  /** The org (404 when the caller doesn't administer it) and the season (410 when it isn't in the org). */
  const locate = (
    world: FakeWorld,
    orgId: string | undefined,
    seasonId: string | undefined,
  ): Located | Reply => {
    const w = adminOf(world);
    if (!w.orgs.some((o) => o.id === orgId)) return fail(404, "not_found");
    const seasons = listOf(w, orgId as string);
    const season = seasons.find((s) => s.id === seasonId);
    if (!season) return fail(410, "gone");
    return { w, seasons, season, today: todayOf(w) };
  };
  const isReply = (x: Located | Reply): x is Reply => "status" in x;
  const answer = (l: Located, status: 200 | 201 = 200): Reply => {
    const body = present(l.season, l.today, grantsFor(l.w, l.season));
    return status === 201 ? created(body) : ok(body);
  };
  const touch = (
    world: FakeWorld,
    entity: { version: number; updatedAt: string; updatedBy: ChangedBy | null },
  ) => {
    entity.version += 1;
    entity.updatedAt = nowIso();
    entity.updatedBy = meOf(world);
  };
  const nameTaken = fail(409, "name_taken", { name: "taken" });
  let teamCounter = 0;
  const teamId = () => {
    teamCounter += 1;
    return `e2000000-0000-4000-8000-${String(teamCounter).padStart(12, "0")}`;
  };

  t.route("GET", "/v1/admin/orgs/:orgId/seasons/archived", ({ world, params }) => {
    const w = adminOf(world);
    if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
    const today = todayOf(w);
    return ok({
      items: listOf(w, params.orgId as string)
        .filter((s) => s.archived)
        .sort(byStartDescThenName)
        .map((s) => card(s, today)),
    });
  });

  t.route("GET", "/v1/admin/orgs/:orgId/seasons/copy-sources", ({ world, params }) => {
    const w = adminOf(world);
    if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
    const today = todayOf(w);
    const sources = listOf(w, params.orgId as string)
      .filter((s) => s.divisions.length > 0)
      .sort(byStartDescThenName);
    const items: CopySource[] = sources.map((s) => ({
      id: s.id,
      name: s.name,
      startDate: s.startDate,
      archived: s.archived !== null,
      teamCount: s.divisions.reduce((n, d) => n + activeCount(d), 0),
      divisions: [...s.divisions].sort(compareDivisions).map((d) => ({
        name: d.name,
        basis: d.basis,
        rangeFrom: d.rangeFrom,
        rangeTo: d.rangeTo,
        weightLimitLb: d.weightLimitLb,
        teamCount: activeCount(d),
      })),
    }));
    // The most recently started (latest start <= today); if none has started, the latest start; ties by createdAt desc.
    // `sources` is already start-descending, so the pool's first entry carries the latest start.
    const started = sources.filter((s) => s.startDate <= today);
    const pool = started.length > 0 ? started : sources;
    const tied = pool.filter((s) => s.startDate === pool[0]?.startDate);
    const pick = [...tied].sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))[0] ?? null;
    return ok({ items, preselectedId: pick?.id ?? null });
  });

  t.route("POST", "/v1/admin/orgs/:orgId/seasons", ({ world, params, body }) => {
    const w = adminOf(world);
    if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
    const parsed = SeasonCreateRequest.safeParse(body);
    if (!parsed.success) return validation(parsed.error.issues);
    const req = parsed.data;
    const seasons = listOf(w, params.orgId as string);
    const today = todayOf(w);
    const existing = seasons.find((s) => s.id === req.id);
    if (existing) return ok(present(existing, today)); // replay: whatever exists is what the page shows
    const source = req.copyFromSeasonId ? seasons.find((s) => s.id === req.copyFromSeasonId) : null;
    if (req.copyFromSeasonId && !source) return fail(410, "gone");
    if (seasons.some((s) => lower(s.name) === lower(req.name))) return nameTaken;
    const at = nowIso();
    const me = meOf(world);
    const season: SeasonDetail = present(
      {
        id: req.id,
        organizationId: params.orgId as string,
        name: req.name,
        sport: req.sport,
        startDate: req.startDate,
        endDate: req.endDate,
        ageAsOf: req.ageAsOf,
        status: "upcoming",
        today,
        archived: null,
        copiedFrom: source ? { id: source.id, name: source.name } : null,
        version: 1,
        createdAt: at,
        updatedAt: at,
        updatedBy: me,
        registration: null,
        divisions: (source?.divisions ?? []).map((d): Division => {
          const id = divisionId();
          const teams: Team[] = req.copyTeams
            ? d.teams
                .filter((t) => t.archived === null)
                .map((t) => ({
                  id: teamId(),
                  name: t.name,
                  divisionId: id,
                  archived: null,
                  version: 1,
                  updatedAt: at,
                  updatedBy: me,
                  can: teamCan({ archived: null }, false),
                  playerCount: null,
                  staff: [],
                }))
            : [];
          return { ...d, id, teams, version: 1, updatedAt: at, updatedBy: me };
        }),
        teamCount: 0,
        limits: {
          maxDivisions: SEASON_LIMITS.maxDivisions,
          maxTeamsPerDivision: TEAM_LIMITS.maxPerDivision,
          maxStaffPerTeam: STAFF_LIMITS.maxPerTeam,
        },
        can: { edit: true, addDivision: true, archive: true, restore: false, delete: true },
      },
      today,
    );
    seasons.push(season);
    return created(present(season, today));
  });

  t.route("GET", "/v1/admin/orgs/:orgId/seasons/:seasonId", ({ world, params }) => {
    const l = locate(world, params.orgId, params.seasonId);
    return isReply(l) ? l : answer(l);
  });

  t.route("PATCH", "/v1/admin/orgs/:orgId/seasons/:seasonId", ({ world, params, body }) => {
    const l = locate(world, params.orgId, params.seasonId);
    if (isReply(l)) return l;
    const parsed = SeasonUpdateRequest.safeParse(body);
    if (!parsed.success) return validation(parsed.error.issues);
    const { expectedVersion, ...fields } = parsed.data;
    if (expectedVersion !== l.season.version) return conflictReply(world, l.season, l.season);
    if (l.season.archived) return fail(409, "season_archived");
    const merged = {
      name: fields.name ?? l.season.name,
      startDate: fields.startDate ?? l.season.startDate,
      endDate: fields.endDate ?? l.season.endDate,
    };
    if (merged.endDate < merged.startDate)
      return fail(422, "validation_failed", { endDate: "end_before_start" });
    if (l.seasons.some((s) => s.id !== l.season.id && lower(s.name) === lower(merged.name)))
      return nameTaken;
    Object.assign(l.season, fields);
    touch(world, l.season);
    return answer(l);
  });

  for (const action of ["archive", "restore", "delete"] as const) {
    t.route(
      "POST",
      `/v1/admin/orgs/:orgId/seasons/:seasonId/${action}`,
      ({ world, params, body }) => {
        const l = locate(world, params.orgId, params.seasonId);
        if (isReply(l)) return l;
        const parsed = VersionRequest.safeParse(body);
        if (!parsed.success) return validation(parsed.error.issues);
        if (parsed.data.expectedVersion !== l.season.version)
          return conflictReply(world, l.season, l.season);
        if (action === "restore") {
          if (!l.season.archived) return fail(422, "validation_failed");
          l.season.archived = null;
          touch(world, l.season);
          return answer(l);
        }
        if (l.season.archived) return fail(409, "season_archived");
        if (action === "archive") {
          l.season.archived = { at: nowIso(), by: meOf(world) };
          touch(world, l.season);
          return answer(l);
        }
        if (l.season.divisions.length > 0) return fail(409, "season_not_empty");
        const at = l.seasons.indexOf(l.season);
        l.seasons.splice(at, 1);
        return noContent();
      },
    );
  }

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions",
    ({ world, params, body }) => {
      const l = locate(world, params.orgId, params.seasonId);
      if (isReply(l)) return l;
      const parsed = DivisionCreateRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const req = parsed.data;
      if (l.season.divisions.some((d) => d.id === req.id)) return answer(l); // replay
      if (l.season.archived) return fail(409, "season_archived");
      if (l.season.divisions.length >= SEASON_LIMITS.maxDivisions)
        return fail(409, "division_limit");
      if (l.season.divisions.some((d) => lower(d.name) === lower(req.name))) return nameTaken;
      l.season.divisions.push({
        id: req.id,
        name: req.name,
        basis: req.basis,
        rangeFrom: req.rangeFrom,
        rangeTo: req.rangeTo,
        weightLimitLb: req.weightLimitLb,
        registeredCount: null,
        noTeamCount: null,
        version: 1,
        updatedAt: nowIso(),
        updatedBy: meOf(world),
        teams: [],
        teamCount: 0,
        archivedTeamCount: 0,
        can: { addTeam: true, edit: true, remove: true },
      });
      return answer(l, 201);
    },
  );

  t.route(
    "PATCH",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions/:divisionId",
    ({ world, params, body }) => {
      const l = locate(world, params.orgId, params.seasonId);
      if (isReply(l)) return l;
      const division = l.season.divisions.find((d) => d.id === params.divisionId);
      if (!division) return fail(410, "gone");
      const parsed = DivisionUpdateRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const { expectedVersion, ...fields } = parsed.data;
      if (expectedVersion !== division.version) return conflictReply(world, l.season, division);
      if (l.season.archived) return fail(409, "season_archived");
      const merged = { name: fields.name ?? division.name };
      if (
        l.season.divisions.some((d) => d.id !== division.id && lower(d.name) === lower(merged.name))
      )
        return nameTaken;
      Object.assign(division, fields);
      touch(world, division);
      return answer(l);
    },
  );

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions/:divisionId/remove",
    ({ world, params, body }) => {
      const l = locate(world, params.orgId, params.seasonId);
      if (isReply(l)) return l;
      const division = l.season.divisions.find((d) => d.id === params.divisionId);
      if (!division) return fail(410, "gone");
      const parsed = VersionRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      if (parsed.data.expectedVersion !== division.version)
        return conflictReply(world, l.season, division);
      if (l.season.archived) return fail(409, "season_archived");
      if (division.teams.length > 0) {
        return {
          status: 409,
          body: {
            error: {
              code: "division_not_empty",
              message: "fake",
              teamCount: division.teams.length,
            },
          },
        };
      }
      l.season.divisions = l.season.divisions.filter((d) => d.id !== division.id);
      return answer(l);
    },
  );

  const teamNameTaken = (season: SeasonDetail, name: string, exceptId?: string) =>
    season.divisions.some((d) =>
      d.teams.some((t) => t.id !== exceptId && lower(t.name.trim()) === lower(name.trim())),
    );

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions/:divisionId/teams",
    ({ world, params, body }) => {
      const l = locate(world, params.orgId, params.seasonId);
      if (isReply(l)) return l;
      const division = l.season.divisions.find((d) => d.id === params.divisionId);
      if (!division) return fail(410, "gone");
      const parsed = TeamCreateRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const req = parsed.data;
      if (l.seasons.some((s) => findTeam(s, req.id))) return answer(l); // replay: the season as it is now
      if (l.season.archived) return fail(409, "season_archived");
      if (teamNameTaken(l.season, req.name)) return nameTaken;
      if (division.teams.length >= TEAM_LIMITS.maxPerDivision) return fail(409, "team_limit");
      division.teams.push({
        id: req.id,
        name: req.name,
        divisionId: division.id,
        archived: null,
        version: 1,
        updatedAt: nowIso(),
        updatedBy: meOf(world),
        can: teamCan({ archived: null }, false),
        playerCount: null,
        staff: [],
      });
      return answer(l, 201);
    },
  );

  t.route(
    "PATCH",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId",
    ({ world, params, body }) => {
      const l = locate(world, params.orgId, params.seasonId);
      if (isReply(l)) return l;
      const found = findTeam(l.season, params.teamId);
      if (!found) return fail(410, "gone");
      const parsed = TeamUpdateRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const { expectedVersion, name, divisionId } = parsed.data;
      const { team, division } = found;
      if (expectedVersion !== team.version) return conflictReply(world, l.season, team);
      if (l.season.archived) return fail(409, "season_archived");
      if (team.archived) return fail(409, "team_archived");
      const target =
        divisionId === undefined ? division : l.season.divisions.find((d) => d.id === divisionId);
      if (!target) return fail(410, "gone", { divisionId: "gone" });
      if (name !== undefined && teamNameTaken(l.season, name, team.id)) return nameTaken;
      if (target !== division && target.teams.length >= TEAM_LIMITS.maxPerDivision)
        return fail(409, "team_limit");
      if (name !== undefined) team.name = name;
      if (target !== division) {
        division.teams = division.teams.filter((x) => x.id !== team.id);
        target.teams.push(team);
        team.divisionId = target.id;
      }
      touch(world, team);
      return answer(l);
    },
  );

  for (const action of ["archive", "restore", "delete"] as const) {
    t.route(
      "POST",
      `/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/${action}`,
      ({ world, params, body }) => {
        const l = locate(world, params.orgId, params.seasonId);
        if (isReply(l)) return l;
        const found = findTeam(l.season, params.teamId);
        if (!found) return fail(410, "gone");
        const parsed = VersionRequest.safeParse(body);
        if (!parsed.success) return validation(parsed.error.issues);
        const { team, division } = found;
        if (parsed.data.expectedVersion !== team.version)
          return conflictReply(world, l.season, team);
        if (l.season.archived) return fail(409, "season_archived");
        if (action === "restore") {
          if (!team.archived) return fail(422, "validation_failed");
          team.archived = null;
        } else {
          if (team.archived) return fail(409, "team_archived");
          if (action === "delete") {
            division.teams = division.teams.filter((x) => x.id !== team.id);
            return answer(l);
          }
          team.archived = { at: nowIso(), by: meOf(world) };
        }
        touch(world, team);
        return answer(l);
      },
    );
  }
}
