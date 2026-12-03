/**
 * Roles, staff and team-staff handlers for the fake API (contracts/api.md "Staff routes", 006).
 * World:
 *   `FakeWorld.roles`            role definitions (`GET /v1/roles`; retired ones included)
 *   `AdminWorld.staff[orgId]`    `{ people: StaffPerson[]; invites: StaffInviteRow[] }`: the org's staff as the page lists them
 *                                (`assignments` are the people's teams across the org; each read filters them to the season shown)
 *   `AdminWorld.seasons[orgId]`  the seasons and `Team.staff` the team routes read and write (`fake-api/seasons.ts`)
 * Like the 002/004 fakes it does not model the gate itself (a test makes a route answer 403/404 with `api.fail(...)`), but
 * `StaffPage.can.invite` and `StaffMember.can.removeFromStaff` follow the org's `permissions` and the roles' `isAdmin`.
 * Team-staff writes keep `Team.staff` and the people's `assignments` in step, answer the whole season, and check
 * `expectedVersion` (409 `edit_conflict` with the season as `current`).
 */
import {
  type OrgDetail,
  RemoveFromStaffRequest,
  RemovePersonFromStaffRequest,
  type RoleDefinition,
  type SeasonDetail,
  type StaffAssignment,
  StaffAssignRequest,
  type StaffMember,
  type StaffPage,
  type StaffPerson,
  StaffPositionRequest,
  type TeamStaffEntry,
  VersionRequest,
} from "@sm/contracts";
import { pickStaffSeason, STAFF_LIMITS, seasonStatus } from "@sm/domain";
import type { FakeWorld } from "../_helpers";
import type { AdminWorld, StaffWorld } from "./admin";
import { fail, noContent, ok, type Reply, type RouteTable } from "./engine";
import {
  adminOf,
  byStartDescThenName,
  conflictReply,
  findTeam,
  grantsFor,
  listOf,
  meOf,
  nowIso,
  present,
  todayOf,
  validation,
} from "./seasons";

type Member = Extract<TeamStaffEntry, { kind: "member" }>;

export const roleOf = (world: FakeWorld, key: string): RoleDefinition | undefined =>
  world.roles?.find((r) => r.key === key);
export const isAdminRole = (world: FakeWorld, key: string): boolean =>
  roleOf(world, key)?.isAdmin === true;
const MEMBERSHIP_SINCE = "2026-11-20T10:00:00.000Z";

/** The org's staff world, created empty when a test didn't seed one. */
export function staffOf(w: AdminWorld, orgId: string): StaffWorld {
  w.staff ??= {};
  w.staff[orgId] ??= { people: [], invites: [] };
  return w.staff[orgId] as StaffWorld;
}

const byName = (a: { firstName: string; lastName: string }, b: typeof a) =>
  `${a.firstName} ${a.lastName}`
    .toLowerCase()
    .localeCompare(`${b.firstName} ${b.lastName}`.toLowerCase());

/** Staff of a team in the API's order: head first, then assistants by name, then invites as created. */
export const sortStaff = (staff: TeamStaffEntry[]): TeamStaffEntry[] => {
  const members = staff.filter((e): e is Member => e.kind === "member");
  const invites = staff.filter((e) => e.kind === "invite");
  members.sort(
    (a, b) => Number(b.position === "head") - Number(a.position === "head") || byName(a, b),
  );
  return [...members, ...invites];
};

/** The ids of a season's active (non-archived) teams. */
const activeTeamIds = (season: SeasonDetail | null | undefined): Set<string> =>
  new Set(
    (season?.divisions ?? []).flatMap((d) =>
      d.teams.filter((t) => t.archived === null).map((t) => t.id),
    ),
  );

function mirror(world: FakeWorld, orgId: string, assignment: StaffAssignment, adultId: string) {
  const person = staffOf(adminOf(world), orgId).people.find((p) => p.adultId === adultId);
  if (!person) return;
  person.assignments = [
    ...person.assignments.filter((a) => a.assignmentId !== assignment.assignmentId),
    assignment,
  ];
}

/** Takes the person off every team in the org for the roles `roleMatches` accepts (`Team.staff` stays null where the world has none). */
function dropFromTeams(
  w: AdminWorld,
  orgId: string,
  adultId: string,
  roleMatches: (roleKey: string) => boolean,
): void {
  for (const season of listOf(w, orgId)) {
    for (const d of season.divisions) {
      for (const team of d.teams) {
        team.staff =
          team.staff?.filter(
            (e) => !(e.kind === "member" && e.adultId === adultId && roleMatches(e.roleKey)),
          ) ?? null;
      }
    }
  }
}

/** The 409 of the two removals: who changed the person's roles or teams and when, no `current` (the app refetches). */
const removalConflict = (): Reply => ({
  status: 409,
  body: {
    error: {
      code: "edit_conflict",
      message: "fake",
      conflict: { changedBy: { name: "Marcus Reyes", isMe: false }, changedAt: nowIso() },
    },
  },
});

export function installStaff(t: RouteTable): void {
  t.route("GET", "/v1/roles", ({ world }) => ok({ roles: world.roles ?? [] }));

  t.route("GET", "/v1/admin/orgs/:orgId/staff", ({ world, params, query }) => {
    const w = adminOf(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    const today = todayOf(w);
    const seasons = listOf(w, org.id)
      .filter((s) => s.archived === null)
      .sort(byStartDescThenName);
    const asked = query.get("seasonId");
    if (asked && !seasons.some((s) => s.id === asked)) return fail(410, "gone");
    const chosen = asked ? seasons.find((s) => s.id === asked) : pickStaffSeason(seasons, today);
    const teamIds = activeTeamIds(chosen);
    const staff = staffOf(w, org.id);
    const people = [...staff.people].sort(byName).map(
      (p): StaffPerson => ({
        ...p,
        assignments: p.assignments.filter((a) => teamIds.has(a.teamId)),
      }),
    );
    const used =
      staff.people.reduce(
        (n, p) => n + p.memberships.filter((m) => !isAdminRole(world, m.roleKey)).length,
        0,
      ) + staff.invites.length;
    const page: StaffPage = {
      seasons: seasons.map((s) => ({
        id: s.id,
        name: s.name,
        status: seasonStatus(s.startDate, s.endDate, today),
        startDate: s.startDate,
        endDate: s.endDate,
      })),
      seasonId: chosen?.id ?? null,
      people,
      invites: staff.invites,
      limits: {
        maxStaffAndInvites: STAFF_LIMITS.maxStaffAndInvites,
        used,
        maxPerTeam: STAFF_LIMITS.maxPerTeam,
      },
      can: {
        invite: org.permissions.includes("staff.manage") && used < STAFF_LIMITS.maxStaffAndInvites,
      },
    };
    return ok(page);
  });

  t.route("GET", "/v1/admin/orgs/:orgId/people/:adultId", ({ world, params }) => {
    const w = adminOf(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    const person = staffOf(w, org.id).people.find((p) => p.adultId === params.adultId);
    if (!person) return fail(410, "gone");
    const today = todayOf(w);
    const seasons = listOf(w, org.id)
      .filter((s) => s.archived === null)
      .sort(byStartDescThenName)
      .map((s) => {
        const ids = activeTeamIds(s);
        return {
          season: {
            id: s.id,
            name: s.name,
            status: seasonStatus(s.startDate, s.endDate, today),
            startDate: s.startDate,
            endDate: s.endDate,
          },
          assignments: person.assignments.filter((a) => ids.has(a.teamId)),
        };
      })
      .filter((s) => s.assignments.length > 0);
    const mayManage = org.permissions.includes("staff.manage");
    const seesSecondStep = org.permissions.includes("admin_mfa.manage");
    const memberships = person.memberships.map((m) => ({
      membershipId: m.membershipId,
      roleKey: m.roleKey,
      since: MEMBERSHIP_SINCE,
      secondStep: seesSecondStep ? (m.secondStep ?? null) : null,
    }));
    const nonAdmin = memberships.filter((m) => !isAdminRole(world, m.roleKey)).length;
    const member: StaffMember = {
      adultId: person.adultId,
      firstName: person.firstName,
      lastName: person.lastName,
      isMe: person.isMe,
      memberships,
      seasons,
      can: {
        removeFromStaff: mayManage && nonAdmin > 0,
        removeRole: mayManage && nonAdmin >= 2,
        resetSecondStep:
          seesSecondStep && !person.isMe && memberships.some((m) => m.secondStep === "set_up"),
      },
    };
    return ok(member);
  });

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/memberships/:membershipId/remove-from-staff",
    ({ world, params, body }) => {
      const w = adminOf(world);
      if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
      const parsed = RemoveFromStaffRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const staff = staffOf(w, params.orgId as string);
      const person = staff.people.find((p) =>
        p.memberships.some((m) => m.membershipId === params.membershipId),
      );
      const membership = person?.memberships.find((m) => m.membershipId === params.membershipId);
      if (!person || !membership) return fail(410, "gone");
      if (isAdminRole(world, membership.roleKey)) return fail(409, "not_eligible_target");
      const actual = person.assignments
        .filter((a) => a.roleKey === membership.roleKey)
        .map((a) => a.assignmentId)
        .sort();
      const expected = [...parsed.data.expectedAssignmentIds].sort();
      if (actual.join() !== expected.join()) return removalConflict();
      dropFromTeams(
        w,
        params.orgId as string,
        person.adultId,
        (roleKey) => roleKey === membership.roleKey,
      );
      person.assignments = person.assignments.filter((a) => a.roleKey !== membership.roleKey);
      person.memberships = person.memberships.filter(
        (m) => m.membershipId !== membership.membershipId,
      );
      if (person.memberships.length === 0) staff.people = staff.people.filter((p) => p !== person);
      return noContent();
    },
  );

  // 007: Remove from staff, over every non-admin role at once.
  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/people/:adultId/remove-from-staff",
    ({ world, params, body }) => {
      const w = adminOf(world);
      if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
      const parsed = RemovePersonFromStaffRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const staff = staffOf(w, params.orgId as string);
      const person = staff.people.find((p) => p.adultId === params.adultId);
      const held = person?.memberships.filter((m) => !isAdminRole(world, m.roleKey)) ?? [];
      if (!person || held.length === 0) return fail(410, "gone");
      const sameIds = (a: readonly string[], b: readonly string[]) =>
        [...a].sort().join() === [...b].sort().join();
      if (
        !sameIds(
          held.map((m) => m.membershipId),
          parsed.data.expectedMembershipIds,
        ) ||
        !sameIds(
          person.assignments.map((a) => a.assignmentId),
          parsed.data.expectedAssignmentIds,
        )
      )
        return removalConflict();
      dropFromTeams(w, params.orgId as string, person.adultId, () => true);
      person.assignments = [];
      person.memberships = person.memberships.filter((m) => isAdminRole(world, m.roleKey));
      if (person.memberships.length === 0) staff.people = staff.people.filter((p) => p !== person);
      return noContent();
    },
  );

  /* ---- team staff (under the season, like 005's team routes) ---- */

  type Located = {
    w: AdminWorld;
    org: OrgDetail;
    season: SeasonDetail;
    today: string;
    team: NonNullable<ReturnType<typeof findTeam>>["team"];
    divisionId: string;
  };
  const locate = (world: FakeWorld, params: Record<string, string>): Located | Reply => {
    const w = adminOf(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    const season = listOf(w, org.id).find((s) => s.id === params.seasonId);
    if (!season) return fail(410, "gone");
    const found = findTeam(season, params.teamId);
    if (!found) return fail(410, "gone");
    return { w, org, season, today: todayOf(w), team: found.team, divisionId: found.division.id };
  };
  const isReply = (x: Located | Reply): x is Reply => "status" in x;
  const answer = (l: Located, status: 200 | 201 = 200): Reply => ({
    status,
    body: present(l.season, l.today, grantsFor(l.w, l.season)),
  });
  const entries = (l: Located): TeamStaffEntry[] => {
    l.team.staff ??= [];
    return l.team.staff;
  };
  const toAssignment = (l: Located, m: Member): StaffAssignment => ({
    assignmentId: m.assignmentId,
    teamId: l.team.id,
    teamName: l.team.name,
    divisionId: l.divisionId,
    roleKey: m.roleKey,
    position: m.position,
    version: m.version,
  });
  const stamp = (world: FakeWorld, m: Member) => {
    m.version += 1;
    m.updatedAt = nowIso();
    m.updatedBy = meOf(world);
  };
  const memberOf = (l: Located, assignmentId: string | undefined): Member | undefined =>
    entries(l).find((e): e is Member => e.kind === "member" && e.assignmentId === assignmentId);

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/staff",
    ({ world, params, body }) => {
      const l = locate(world, params);
      if (isReply(l)) return l;
      const parsed = StaffAssignRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const req = parsed.data;
      const staff = entries(l);
      if (staff.some((e) => e.kind === "member" && e.assignmentId === req.id)) return answer(l); // replay
      const person = staffOf(l.w, l.org.id).people.find((p) => p.adultId === req.adultId);
      if (!person) return fail(410, "gone", { adultId: "gone" });
      if (l.season.archived) return fail(409, "season_archived");
      if (l.team.archived) return fail(409, "team_archived");
      const role = roleOf(world, req.roleKey);
      if (!role) return fail(422, "validation_failed", { roleKey: "invalid" });
      if (role.retired) return fail(409, "role_retired");
      const sameRole = staff.filter((e) => e.roleKey === req.roleKey);
      if (sameRole.some((e) => e.kind === "member" && e.adultId === req.adultId))
        return fail(409, "already_on_team");
      if (req.position === "head" && sameRole.some((e) => e.position === "head"))
        return fail(409, "position_taken");
      if (sameRole.length >= STAFF_LIMITS.maxPerTeam) return fail(409, "team_staff_limit");
      const member: Member = {
        kind: "member",
        assignmentId: req.id,
        adultId: person.adultId,
        firstName: person.firstName,
        lastName: person.lastName,
        roleKey: req.roleKey,
        position: req.position,
        version: 1,
        updatedAt: nowIso(),
        updatedBy: meOf(world),
        isMe: person.isMe,
      };
      l.team.staff = sortStaff([...staff, member]);
      mirror(world, l.org.id, toAssignment(l, member), person.adultId);
      return answer(l, 201);
    },
  );

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/staff/:assignmentId/position",
    ({ world, params, body }) => {
      const l = locate(world, params);
      if (isReply(l)) return l;
      const target = memberOf(l, params.assignmentId);
      if (!target) return fail(410, "gone");
      const parsed = StaffPositionRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      const req = parsed.data;
      if (req.expectedVersion !== target.version) return conflictReply(world, l.season, target);
      if (l.season.archived) return fail(409, "season_archived");
      if (l.team.archived) return fail(409, "team_archived");
      const head = entries(l).find(
        (e) => e.roleKey === target.roleKey && e.position === "head" && e !== target,
      );
      if (req.position === "head" && head) {
        if (head.kind !== "member") return fail(409, "position_taken");
        if (req.expectedHeadAssignmentId !== head.assignmentId)
          return conflictReply(world, l.season, head);
        head.position = "assistant";
        stamp(world, head);
        mirror(world, l.org.id, toAssignment(l, head), head.adultId);
      } else if (req.position === "head" && req.expectedHeadAssignmentId !== null) {
        return conflictReply(world, l.season, target); // the head the sheet showed is gone
      }
      target.position = req.position;
      stamp(world, target);
      l.team.staff = sortStaff(entries(l));
      mirror(world, l.org.id, toAssignment(l, target), target.adultId);
      return answer(l);
    },
  );

  t.route(
    "POST",
    "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/staff/:assignmentId/remove",
    ({ world, params, body }) => {
      const l = locate(world, params);
      if (isReply(l)) return l;
      const target = memberOf(l, params.assignmentId);
      if (!target) return fail(410, "gone");
      const parsed = VersionRequest.safeParse(body);
      if (!parsed.success) return validation(parsed.error.issues);
      if (parsed.data.expectedVersion !== target.version)
        return conflictReply(world, l.season, target);
      if (l.season.archived) return fail(409, "season_archived");
      if (l.team.archived) return fail(409, "team_archived");
      l.team.staff = entries(l).filter((e) => e !== target);
      const person = staffOf(l.w, l.org.id).people.find((p) => p.adultId === target.adultId);
      if (person)
        person.assignments = person.assignments.filter(
          (a) => a.assignmentId !== target.assignmentId,
        );
      return answer(l);
    },
  );
}
