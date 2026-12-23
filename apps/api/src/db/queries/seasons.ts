import type {
  ArchivedSeasonsResponse,
  CopySource,
  CopySourcesResponse,
  Division,
  DivisionBasis,
  EditConflict,
  LinksConfig,
  SeasonCard,
  SeasonDetail,
  SeasonRegistration,
  SeasonsSummary,
  Sport,
  Team,
  WaitlistSetting,
} from "@sm/contracts";
import { buildRegistrationUrl } from "@sm/contracts";
import {
  compareDivisions,
  compareSeasonsForCard,
  compareTeamNames,
  OFFER_DAYS_DEFAULT,
  SEASON_LIMITS,
  STAFF_LIMITS,
  seasonStatus,
  TEAM_LIMITS,
} from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { permissionsIn } from "./authz.js";
import { rosterCounts } from "./rosterCounts.js";
import { teamStaff } from "./staff.js";
import { seasonPlaces } from "./waitlist.js";

/**
 * Seasons and divisions (004, contracts/api.md). Reads are plain SELECTs under RLS (a season is visible only to the
 * org's admins); writes go through the `app.*` commands, which repeat the gate and every rule.
 * Dates travel as `YYYY-MM-DD` text (cast in SQL) so no time zone ever touches them (ADR 0013).
 */

// ---------------------------------------------------------------------------------------------------------------
// Today and the existence checks
// ---------------------------------------------------------------------------------------------------------------

/** The org's today (ADR 0013): one `app.org_today` call per request. */
export async function orgToday(tx: Tx, orgId: string): Promise<string> {
  const rows = await tx<{ today: string }[]>`select app.org_today(${orgId}::uuid)::text as today`;
  return (rows[0] as { today: string }).today;
}

/** A season id not in this org (or gone) is `410 gone` once the caller is known to be an admin of the org. */
export async function requireSeasonInOrg(tx: Tx, orgId: string, seasonId: string): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.season where id = ${seasonId}::uuid and organization_id = ${orgId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("gone");
}

/** The division must be of that season of that org, else it looks like any unknown id (`410 gone`). */
export async function requireDivisionInSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  divisionId: string,
): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one from app.division
     where id = ${divisionId}::uuid and season_id = ${seasonId}::uuid and organization_id = ${orgId}::uuid`;
  if (rows.length === 0) throw ApiProblem.of("gone");
}

// ---------------------------------------------------------------------------------------------------------------
// Cards: the org page summary, the archived list, the copy sources
// ---------------------------------------------------------------------------------------------------------------

interface CardRow {
  id: string;
  name: string;
  sport: Sport;
  start_date: string;
  end_date: string;
  archived: boolean;
  division_count: number;
}

async function cardRows(tx: Tx, orgId: string): Promise<CardRow[]> {
  return tx<CardRow[]>`
    select s.id, s.name, s.sport::text as sport, s.start_date::text, s.end_date::text,
           (s.archived_at is not null) as archived,
           (select count(*) from app.division d where d.season_id = s.id)::int as division_count
      from app.season s
     where s.organization_id = ${orgId}::uuid
     order by s.start_date desc, lower(s.name), s.id`;
}

function toCard(r: CardRow, today: string): SeasonCard {
  return {
    id: r.id,
    name: r.name,
    sport: r.sport,
    startDate: r.start_date,
    endDate: r.end_date,
    status: seasonStatus(r.start_date, r.end_date, today),
    divisionCount: r.division_count,
  };
}

/** The Seasons card on the org page: not archived, current then upcoming then ended, and the archived count. */
export async function seasonsSummary(tx: Tx, orgId: string): Promise<SeasonsSummary> {
  const today = await orgToday(tx, orgId);
  const rows = await cardRows(tx, orgId);
  return {
    today,
    items: rows
      .filter((r) => !r.archived)
      .map((r) => toCard(r, today))
      .sort(compareSeasonsForCard),
    archivedCount: rows.filter((r) => r.archived).length,
  };
}

/** Archived seasons, start date descending, then name. */
export async function archivedSeasons(tx: Tx, orgId: string): Promise<ArchivedSeasonsResponse> {
  const today = await orgToday(tx, orgId);
  const rows = await cardRows(tx, orgId);
  return { items: rows.filter((r) => r.archived).map((r) => toCard(r, today)) };
}

interface CopySourceRow {
  id: string;
  name: string;
  start_date: string;
  created_at: Date;
  archived: boolean;
  divisions: {
    id: string;
    name: string;
    basis: DivisionBasis;
    rangeFrom: number;
    rangeTo: number;
    weightLimitLb: number | null;
    teamCount: number;
  }[];
}

/**
 * Wizard step 2: every season of the org (archived included) with at least one division. Preselected: the most
 * recently started (latest start date not after today; if none has started, the latest start date; ties by
 * creation, newest first).
 */
export async function copySources(tx: Tx, orgId: string): Promise<CopySourcesResponse> {
  const today = await orgToday(tx, orgId);
  const rows = await tx<CopySourceRow[]>`
    select s.id, s.name, s.start_date::text, s.created_at, (s.archived_at is not null) as archived,
           (select json_agg(json_build_object('id', d.id, 'name', d.name, 'basis', d.basis,
                                              'rangeFrom', d.range_from, 'rangeTo', d.range_to,
                                              'weightLimitLb', d.weight_limit_lb,
                                              'teamCount', (select count(*) from app.team t
                                                             where t.division_id = d.id and t.archived_at is null)))
              from app.division d where d.season_id = s.id) as divisions
      from app.season s
     where s.organization_id = ${orgId}::uuid
       and exists (select 1 from app.division d where d.season_id = s.id)
     order by s.start_date desc, lower(s.name), s.id`;
  const items: CopySource[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    startDate: r.start_date,
    archived: r.archived,
    teamCount: r.divisions.reduce((n, d) => n + d.teamCount, 0),
    divisions: [...r.divisions].sort(compareDivisions).map((d) => ({
      name: d.name,
      basis: d.basis,
      rangeFrom: d.rangeFrom,
      rangeTo: d.rangeTo,
      weightLimitLb: d.weightLimitLb,
      teamCount: d.teamCount,
    })),
  }));
  const newestFirst = (a: CopySourceRow, b: CopySourceRow) =>
    a.start_date < b.start_date
      ? 1
      : a.start_date > b.start_date
        ? -1
        : b.created_at.getTime() - a.created_at.getTime();
  const started = rows.filter((r) => r.start_date <= today);
  const pick = [...(started.length > 0 ? started : rows)].sort(newestFirst)[0];
  return { items, preselectedId: pick?.id ?? null };
}

// ---------------------------------------------------------------------------------------------------------------
// The season page
// ---------------------------------------------------------------------------------------------------------------

interface SeasonRow {
  id: string;
  organization_id: string;
  name: string;
  sport: Sport;
  start_date: string;
  end_date: string;
  age_as_of: string;
  archived_at: Date | null;
  archived_by_name: string | null;
  archived_by_me: boolean;
  copied_from_id: string | null;
  copied_from_name: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_me: boolean;
}

interface DivisionRow {
  id: string;
  name: string;
  basis: DivisionBasis;
  range_from: number;
  range_to: number;
  weight_limit_lb: number | null;
  place_limit: number | null;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_me: boolean;
}

interface TeamRow {
  id: string;
  name: string;
  division_id: string;
  archived_at: Date | null;
  archived_by_name: string | null;
  archived_by_me: boolean;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_me: boolean;
}

const changedBy = (name: string | null, isMe: boolean) => (name === null ? null : { name, isMe });

interface WindowRow {
  status: "open" | "closed";
  code: string;
  close_date: string | null;
  closed_reason: string | null;
  version: number;
  updated_at: Date;
  updated_by_name: string | null;
  updated_by_me: boolean;
}

interface RegistrationFacts {
  window: WindowRow | null;
  byDivision: Map<string, number>;
  registeredCount: number;
  needsDivisionCount: number;
  anyRegistration: boolean;
  orgName: string;
}

async function waitlistSetting(tx: Tx, orgId: string, seasonId: string): Promise<WaitlistSetting> {
  const rows = await tx<{ setting: WaitlistSetting }[]>`
    select app.season_waitlist_setting(${orgId}::uuid, ${seasonId}::uuid) as setting`;
  return (rows[0] as { setting: WaitlistSetting }).setting;
}

/** The registration window and the counts of a season (009), read under RLS: only for a holder of `registrations.read`. */
async function registrationFacts(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<RegistrationFacts> {
  const windows = await tx<WindowRow[]>`
    select w.status::text as status, w.code, w.close_date::text, w.closed_reason, w.version, w.updated_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = w.updated_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.season_id = w.season_id and e.actor_adult_id = w.updated_by_adult_id
                        and e.action like 'registration_window.%'
                      order by e.id desc limit 1)) as updated_by_name,
           (w.updated_by_adult_id = authz.current_adult_id()) as updated_by_me
      from app.registration_window w
     where w.season_id = ${seasonId}::uuid and w.organization_id = ${orgId}::uuid`;
  const counts = await tx<{ division_id: string | null; n: number }[]>`
    select r.division_id, count(*)::int as n
      from app.season_registration r
     where r.season_id = ${seasonId}::uuid and r.organization_id = ${orgId}::uuid and r.status = 'active'
     group by r.division_id`;
  const any = await tx<{ one: number }[]>`
    select 1 as one from app.season_registration r
     where r.season_id = ${seasonId}::uuid and r.organization_id = ${orgId}::uuid limit 1`;
  const orgs = await tx<
    { name: string }[]
  >`select o.name from app.organization o where o.id = ${orgId}::uuid`;
  const byDivision = new Map<string, number>();
  let needs = 0;
  let total = 0;
  for (const c of counts) {
    total += c.n;
    if (c.division_id === null) needs += c.n;
    else byDivision.set(c.division_id, c.n);
  }
  return {
    window: windows[0] ?? null,
    byDivision,
    registeredCount: total,
    needsDivisionCount: needs,
    anyRegistration: any.length > 0,
    orgName: orgs[0]?.name ?? "",
  };
}

/**
 * The state of registration (data-model §3.1, in its order): archived, ended, never opened, closed by an admin,
 * past its close date, open. `app.registration_state` is internal (not granted), so the same rules run here on the
 * org's today. A close date's last day is still open.
 */
/**
 * TS twin of the SQL function app.registration_state (data-model 3.1). The commands
 * enforce the SQL one under lock; this copy only drives display and the can.* flags.
 */
function toSeasonRegistration(
  f: RegistrationFacts,
  c: {
    today: string;
    endDate: string;
    seasonName: string;
    archived: boolean;
    hasDivisions: boolean;
    mayManage: boolean;
    links: LinksConfig;
  },
): SeasonRegistration {
  const w = f.window;
  let state: SeasonRegistration["state"] = "open";
  let closedReason: SeasonRegistration["closedReason"] = null;
  if (c.archived) [state, closedReason] = ["closed", "season_archived"];
  else if (c.today > c.endDate) [state, closedReason] = ["closed", "season_ended"];
  else if (w === null) state = "not_opened";
  else if (w.status === "closed")
    [state, closedReason] = [
      "closed",
      // A restored season keeps its window closed but is no longer archived, and no admin closed it: no reason.
      w.closed_reason === "season_archived" ? null : "admin",
    ];
  else if (w.close_date !== null && c.today > w.close_date)
    [state, closedReason] = ["closed", "close_date"];
  const open = state === "open";
  return {
    state,
    closedReason,
    closeDate: w?.close_date ?? null,
    link: w ? buildRegistrationUrl(w.code, c.links) : null,
    shareLine: w ? `Register for ${f.orgName} ${c.seasonName}` : null,
    registeredCount: f.registeredCount,
    needsDivisionCount: f.needsDivisionCount,
    version: w?.version ?? null,
    updatedAt: w ? w.updated_at.toISOString() : null,
    updatedBy: w ? changedBy(w.updated_by_name, w.updated_by_me) : null,
    can: {
      open: c.mayManage && !open && !c.archived && c.today <= c.endDate && c.hasDivisions,
      close: c.mayManage && open,
      changeCloseDate: c.mayManage && open,
      share: open,
      seeRegistrations: state !== "not_opened" || f.registeredCount > 0,
    },
  };
}

/**
 * One season page (data-model §6.4 for "changed by": the adult's name while RLS lets me read them, else the name
 * they acted under in the season's audit entries, else null and the app says "Another admin"). Null when the
 * season is not in the org.
 */
export async function getSeasonDetail(
  tx: Tx,
  orgId: string,
  seasonId: string,
  links: LinksConfig,
): Promise<SeasonDetail | null> {
  const today = await orgToday(tx, orgId);
  const seasons = await tx<SeasonRow[]>`
    select s.id, s.organization_id, s.name, s.sport::text as sport,
           s.start_date::text, s.end_date::text, s.age_as_of::text,
           s.archived_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = s.archived_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.season_id = s.id and e.action = 'season.archived'
                      order by e.id desc limit 1)) as archived_by_name,
           (s.archived_by_adult_id is not null and s.archived_by_adult_id = authz.current_adult_id()) as archived_by_me,
           src.id as copied_from_id, src.name as copied_from_name,
           s.version, s.created_at, s.updated_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = s.updated_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.season_id = s.id and e.actor_adult_id = s.updated_by_adult_id
                      order by e.id desc limit 1)) as updated_by_name,
           (s.updated_by_adult_id = authz.current_adult_id()) as updated_by_me
      from app.season s
      left join app.season src on src.id = s.copied_from_season_id and src.organization_id = s.organization_id
     where s.id = ${seasonId}::uuid and s.organization_id = ${orgId}::uuid`;
  const s = seasons[0];
  if (!s) return null;
  const divisionRows = await tx<DivisionRow[]>`
    select d.id, d.name, d.basis::text as basis, d.range_from::int, d.range_to::int,
           d.weight_limit_lb::int, d.place_limit::int, d.version, d.updated_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = d.updated_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.division_id = d.id and e.actor_adult_id = d.updated_by_adult_id
                      order by e.id desc limit 1)) as updated_by_name,
           (d.updated_by_adult_id = authz.current_adult_id()) as updated_by_me
      from app.division d
     where d.season_id = ${seasonId}::uuid and d.organization_id = ${orgId}::uuid`;
  const teamRows = await tx<TeamRow[]>`
    select t.id, t.name, t.division_id, t.archived_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = t.archived_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.team_id = t.id and e.action = 'team.archived'
                        and e.actor_adult_id = t.archived_by_adult_id
                      order by e.id desc limit 1)) as archived_by_name,
           (t.archived_by_adult_id is not null and t.archived_by_adult_id = authz.current_adult_id()) as archived_by_me,
           t.version, t.updated_at,
           coalesce((select a.first_name || ' ' || a.last_name from app.adult a where a.id = t.updated_by_adult_id),
                    (select e.actor_display_name from audit.entry e
                      where e.team_id = t.id and e.actor_adult_id = t.updated_by_adult_id
                      order by e.id desc limit 1)) as updated_by_name,
           (t.updated_by_adult_id = authz.current_adult_id()) as updated_by_me
      from app.team t
     where t.season_id = ${seasonId}::uuid and t.organization_id = ${orgId}::uuid`;
  const seasonArchived = s.archived_at !== null;
  // Permissions fold into every `can` flag (contracts/api.md): the app never has to know which role grants what.
  const perms = await permissionsIn(tx, orgId);
  const mayManage = perms.includes("season_setup.manage");
  const mayManageStaff = perms.includes("staff.manage");
  const staffByTeam = perms.includes("staff.read") ? await teamStaff(tx, orgId, seasonId) : null;
  const mayReadRegistrations = perms.includes("registrations.read");
  const mayManageRegistrations = perms.includes("registrations.manage");
  const regs = mayReadRegistrations ? await registrationFacts(tx, orgId, seasonId) : null;
  const counts = mayReadRegistrations ? await rosterCounts(tx, orgId, seasonId) : null;
  const places = mayReadRegistrations ? await seasonPlaces(tx, orgId, seasonId) : null;
  // Without `season_setup.read` (a conflict body read by another admin-area role) the defaults stand in.
  const waitlist = perms.includes("season_setup.read")
    ? await waitlistSetting(tx, orgId, seasonId)
    : undefined;
  const teamsByDivision = new Map<string, Team[]>();
  for (const t of teamRows) {
    const isArchived = t.archived_at !== null;
    const team: Team = {
      id: t.id,
      name: t.name,
      divisionId: t.division_id,
      archived: t.archived_at
        ? { at: t.archived_at.toISOString(), by: changedBy(t.archived_by_name, t.archived_by_me) }
        : null,
      version: t.version,
      updatedAt: t.updated_at.toISOString(),
      updatedBy: changedBy(t.updated_by_name, t.updated_by_me),
      can: {
        edit: mayManage && !seasonArchived && !isArchived,
        archive: mayManage && !seasonArchived && !isArchived,
        delete: mayManage && !seasonArchived && !isArchived,
        restore: mayManage && !seasonArchived && isArchived,
        addStaff: mayManageStaff && !seasonArchived && !isArchived,
      },
      playerCount: counts === null ? null : (counts.team.get(t.id) ?? 0),
      staff: staffByTeam === null ? null : (staffByTeam.get(t.id) ?? []),
    };
    const list = teamsByDivision.get(t.division_id);
    if (list) list.push(team);
    else teamsByDivision.set(t.division_id, [team]);
  }
  const divisions: Division[] = divisionRows
    .map((d) => {
      const teams = (teamsByDivision.get(d.id) ?? []).sort(compareTeamNames);
      const archivedTeamCount = teams.filter((t) => t.archived !== null).length;
      return {
        id: d.id,
        name: d.name,
        basis: d.basis,
        rangeFrom: d.range_from,
        rangeTo: d.range_to,
        weightLimitLb: d.weight_limit_lb,
        registeredCount: regs === null ? null : (regs.byDivision.get(d.id) ?? 0),
        noTeamCount: counts === null ? null : (counts.divisionNoTeam.get(d.id) ?? 0),
        placeLimit: d.place_limit,
        placesHeld: places === null ? null : (places.get(d.id)?.held ?? 0),
        waitingCount: places === null ? null : (places.get(d.id)?.waiting ?? 0),
        version: d.version,
        updatedAt: d.updated_at.toISOString(),
        updatedBy: changedBy(d.updated_by_name, d.updated_by_me),
        teams,
        teamCount: teams.length - archivedTeamCount,
        archivedTeamCount,
        can: {
          addTeam: mayManage && !seasonArchived && teams.length < TEAM_LIMITS.maxPerDivision,
          edit: mayManage && !seasonArchived,
          remove: mayManage && !seasonArchived,
        },
      };
    })
    .sort(compareDivisions);
  const archived = seasonArchived;
  const { maxDivisions } = SEASON_LIMITS;
  const registration =
    regs === null
      ? null
      : toSeasonRegistration(regs, {
          today,
          endDate: s.end_date,
          seasonName: s.name,
          archived,
          hasDivisions: divisions.length > 0,
          mayManage: mayManageRegistrations,
          links,
        });
  return {
    id: s.id,
    organizationId: s.organization_id,
    name: s.name,
    sport: s.sport,
    startDate: s.start_date,
    endDate: s.end_date,
    ageAsOf: s.age_as_of,
    status: seasonStatus(s.start_date, s.end_date, today),
    today,
    archived: s.archived_at
      ? { at: s.archived_at.toISOString(), by: changedBy(s.archived_by_name, s.archived_by_me) }
      : null,
    copiedFrom:
      s.copied_from_id && s.copied_from_name !== null
        ? { id: s.copied_from_id, name: s.copied_from_name }
        : null,
    version: s.version,
    createdAt: s.created_at.toISOString(),
    updatedAt: s.updated_at.toISOString(),
    updatedBy: changedBy(s.updated_by_name, s.updated_by_me),
    divisions,
    registration,
    waitlist: waitlist ?? {
      on: true,
      afterClose: false,
      offerDays: OFFER_DAYS_DEFAULT,
      version: 0,
    },
    teamCount: divisions.reduce((n, d) => n + d.teamCount, 0),
    limits: {
      maxDivisions,
      maxTeamsPerDivision: TEAM_LIMITS.maxPerDivision,
      maxStaffPerTeam: STAFF_LIMITS.maxPerTeam,
    },
    can: {
      edit: mayManage && !archived,
      addDivision: mayManage && !archived && divisions.length < maxDivisions,
      archive: mayManage && !archived,
      restore: mayManage && archived,
      // A season with any registration (ended ones too) can only be archived; without the read permission the
      // database refusal (`season_has_registrations`) covers it.
      delete: mayManage && !archived && divisions.length === 0 && !(regs?.anyRegistration ?? false),
    },
  };
}

/** The detail the route is about to return; a season that vanished inside the transaction is `410 gone`. */
export async function seasonDetailOrGone(
  tx: Tx,
  orgId: string,
  seasonId: string,
  links: LinksConfig,
): Promise<SeasonDetail> {
  const detail = await getSeasonDetail(tx, orgId, seasonId, links);
  if (!detail) throw ApiProblem.of("gone");
  return detail;
}

export type ConflictTarget =
  | { kind: "season" }
  | { kind: "division"; id: string }
  | { kind: "team"; id: string }
  | { kind: "registration_window" }
  | { kind: "staff"; teamId: string; assignmentId: string };

/**
 * The body of `409 edit_conflict` (FR-014): who last changed the thing and when (the division's or the team's, for
 * their edits), and the whole season page as it is now. Null when the season, division or team is gone, which the
 * route answers with `410 gone`. Runs in a second transaction, after the command's aborted.
 */
export async function conflictFor(
  tx: Tx,
  orgId: string,
  seasonId: string,
  target: ConflictTarget,
  links: LinksConfig,
): Promise<EditConflict | null> {
  const current = await getSeasonDetail(tx, orgId, seasonId, links);
  if (!current) return null;
  if (target.kind === "registration_window") {
    const r = current.registration;
    return r?.updatedAt
      ? { changedBy: r.updatedBy, changedAt: r.updatedAt, current }
      : { changedBy: null, changedAt: new Date().toISOString(), current };
  }
  if (target.kind === "season") {
    return { changedBy: current.updatedBy, changedAt: current.updatedAt, current };
  }
  if (target.kind === "division") {
    const division = current.divisions.find((d) => d.id === target.id);
    if (!division) return null;
    return { changedBy: division.updatedBy, changedAt: division.updatedAt, current };
  }
  if (target.kind === "team") {
    const team = current.divisions.flatMap((d) => d.teams).find((t) => t.id === target.id);
    if (!team) return null;
    return { changedBy: team.updatedBy, changedAt: team.updatedAt, current };
  }
  // A staff change: the newest update among the target assignment and the head of its role on the team (FR-022).
  const team = current.divisions.flatMap((d) => d.teams).find((t) => t.id === target.teamId);
  if (!team) return null;
  const members = (team.staff ?? []).flatMap((e) => (e.kind === "member" ? [e] : []));
  const mine = members.find((m) => m.assignmentId === target.assignmentId);
  const heads = members.filter(
    (m) => m.position === "head" && (!mine || m.roleKey === mine.roleKey),
  );
  const newest = [...(mine ? [mine] : []), ...heads].sort((a, b) =>
    a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
  )[0];
  return newest
    ? { changedBy: newest.updatedBy, changedAt: newest.updatedAt, current }
    : { changedBy: team.updatedBy, changedAt: team.updatedAt, current };
}

// ---------------------------------------------------------------------------------------------------------------
// Commands (data-model §6.2)
// ---------------------------------------------------------------------------------------------------------------

export interface SeasonFieldsInput {
  name: string;
  sport: Sport;
  startDate: string;
  endDate: string;
  ageAsOf: string;
}

/** `replayed` is true when the id already existed: nothing was written (R3). */
export async function createSeason(
  tx: Tx,
  orgId: string,
  input: SeasonFieldsInput & { id: string; copyFromSeasonId: string | null; copyTeams: boolean },
): Promise<{ replayed: boolean }> {
  const rows = await tx<{ replayed: boolean }[]>`
    select replayed from app.create_season(
      ${orgId}::uuid, ${input.id}::uuid, ${input.name}, ${input.sport}::app.sport,
      ${input.startDate}::date, ${input.endDate}::date, ${input.ageAsOf}::date,
      ${input.copyFromSeasonId}::uuid, ${input.copyTeams}::boolean)`;
  return { replayed: rows[0]?.replayed === true };
}

export async function updateSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number,
  patch: Partial<SeasonFieldsInput>,
): Promise<void> {
  await tx`select app.update_season(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int,
                                    ${JSON.stringify(patch)}::text::jsonb)`;
}

export async function archiveSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.archive_season(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int)`;
}

export async function restoreSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.restore_season(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int)`;
}

export async function deleteSeason(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.delete_season(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int)`;
}

export interface DivisionFieldsInput {
  name: string;
  basis: DivisionBasis;
  rangeFrom: number;
  rangeTo: number;
  weightLimitLb: number | null;
  /** 050 */
  placeLimit?: number | null | undefined;
}

export async function addDivision(
  tx: Tx,
  orgId: string,
  seasonId: string,
  input: DivisionFieldsInput & { id: string },
): Promise<{ replayed: boolean }> {
  const rows = await tx<{ replayed: boolean }[]>`
    select replayed from app.add_division(
      ${orgId}::uuid, ${seasonId}::uuid, ${input.id}::uuid, ${input.name}, ${input.basis}::app.division_basis,
      ${input.rangeFrom}::int, ${input.rangeTo}::int, ${input.weightLimitLb}::int,
      ${input.placeLimit ?? null}::int)`;
  return { replayed: rows[0]?.replayed === true };
}

export async function updateDivision(
  tx: Tx,
  orgId: string,
  divisionId: string,
  expectedVersion: number,
  patch: Partial<DivisionFieldsInput>,
): Promise<void> {
  await tx`select app.update_division(${orgId}::uuid, ${divisionId}::uuid, ${expectedVersion}::int,
                                       ${JSON.stringify(patch)}::text::jsonb)`;
}

export async function removeDivision(
  tx: Tx,
  orgId: string,
  divisionId: string,
  expectedVersion: number,
): Promise<void> {
  await tx`select app.remove_division(${orgId}::uuid, ${divisionId}::uuid, ${expectedVersion}::int)`;
}
