// areas: staff, admin, seasons, teams, coach
/**
 * [SC-005, US5, FR-001..FR-006, FR-003, FR-004] Roles are data. An operator function (`ops.define_role`, run on an owner
 * connection, as the migration does) adds a role; the API then offers it, invites to it, and gives its holders exactly its
 * permissions, with no change to any access rule or app code. Tests-first: migrations 36-46 and routes/staff.ts do not exist
 * yet. Role keys are made unique per call because roles are platform-wide and the database is not reset between runs.
 */
import { randomUUID } from "node:crypto";
import { CoachTeamDetail, MyTeamsResponse, RolesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  assignStaff,
  coachUser,
  defineTestRole,
  enrollMfa,
  expectError,
  orgActivityItems,
  orgDetail,
  parsed,
  staffPageOf,
  staffWorld,
  teamStaffOf,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const T34W = "3rd–4th White";
const T34N = "3rd–4th Navy";
const roles = async (a: Actor) => parsed(await a.get("/v1/roles"), 200, RolesResponse).roles;
const refused = async (fn: () => Promise<unknown>) => {
  await expect(fn()).rejects.toThrow();
};

/** invite (no position: the role has none), accept, confirm */
async function joinAs(
  sw: Awaited<ReturnType<typeof staffWorld>>,
  who: Actor,
  roleKey: string,
  team?: string,
) {
  const res = await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
    id: randomUUID(),
    inviteeName: "Mo Manager",
    contact: { kind: "email", value: who.email },
    roleKey,
    ...(team === undefined ? {} : { teamId: team }),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const out = res.body as { inviteUrl: string; invite: { inviteId: string } };
  const token = out.inviteUrl.split("#t=")[1] as string;
  expect(await acceptAs(who, token)).toBe("awaiting_confirmation");
  const conf = await sw.admin.post(`/v1/admin/invites/${out.invite.inviteId}/confirm`);
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  return out.invite.inviteId;
}

describe("[SC-005, US5-1] a new team-scoped role with the coach's permissions", () => {
  it("is listed with its own words, can be invited to, and its holder sees exactly what a coach sees, with 'Team manager' in every sentence", async () => {
    const sw = await staffWorld(w, "rd-manager");
    const o = sw.org.orgId;
    const roleKey = await defineTestRole(w, {
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
    });
    const mine = (await roles(sw.admin)).find((r) => r.key === roleKey);
    expect(mine).toEqual({
      key: roleKey,
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
      needsMfa: false,
      scope: "team",
      invitable: true,
      isAdmin: false,
      positions: null,
      sortOrder: 100,
      retired: false,
      permissions: ["own_teams.read"],
    });

    const coach = await coachUser(w, sw.admin, sw, sw.team[T34W] as string, "head", "rd-coach");
    const manager = await w.signIn("rd-mgr", {
      profile: { firstName: "Mo", lastName: "Manager", phone: "+15125550155" },
    });
    await joinAs(sw, manager, roleKey, sw.team[T34W] as string);

    // the team page lists them with the role's key, no position
    const entries = await teamStaffOf(sw.admin, o, sw.seasonId, sw.team[T34W] as string);
    expect(entries.find((e) => e.kind === "member" && e.adultId === manager.userId)).toMatchObject({
      roleKey,
      position: null,
    });
    const person = (await staffPageOf(sw.admin, o)).people.find(
      (p) => p.adultId === manager.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey)).toEqual([roleKey]);

    // same shape as a coach's /v1/teams, with the manager's words
    const asCoach = parsed(await coach.coach.get("/v1/teams"), 200, MyTeamsResponse);
    const asManager = parsed(await manager.get("/v1/teams"), 200, MyTeamsResponse);
    expect(Object.keys(asManager)).toEqual(Object.keys(asCoach));
    const m = asManager.orgs[0]?.seasons[0]?.teams[0];
    const c = asCoach.orgs[0]?.seasons[0]?.teams[0];
    expect(Object.keys(m ?? {})).toEqual(Object.keys(c ?? {}));
    expect(m).toMatchObject({
      teamName: T34W,
      role: { key: roleKey, label: "Team manager" },
      position: null,
    });
    expect(m?.others).toEqual([{ name: `${coach.coach.firstName} ${coach.coach.lastName}` }]);
    const detail = parsed(await manager.get(`/v1/teams/${sw.team[T34W]}`), 200, CoachTeamDetail);
    expect(detail.staff.find((s) => s.isMe)).toMatchObject({
      role: { key: roleKey, label: "Team manager" },
      position: null,
    });
    expectError(await manager.get(`/v1/teams/${sw.team[T34N]}`), 404, "not_found"); // other teams: nothing

    // and nothing a coach can't do
    for (const path of [
      `/v1/admin/orgs/${o}`,
      `/v1/admin/orgs/${o}/activity`,
      `/v1/admin/orgs/${o}/staff`,
      `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`,
    ])
      expectError(await manager.get(path), 404, "not_found");
    expect(
      (await manager.get<{ admin: { orgCount: number }; teams: unknown }>("/v1/me")).body,
    ).toMatchObject({
      admin: { orgCount: 0 },
      teams: { count: 1, memberOrgCount: 1 },
    });

    // the activity and notices carry the label (snapshot words), not the key
    const sentences = (await orgActivityItems(sw.admin, o)).filter(
      (i) => i.staff?.role.key === roleKey,
    );
    expect(sentences.length).toBeGreaterThanOrEqual(3); // created, accepted, confirmed
    for (const i of sentences) expect(i.staff?.role.label).toBe("Team manager");
    expect(sentences.every((i) => i.staff?.position === null)).toBe(true);
    const notice = (
      await manager.get<{ items: { kind: string; params: { roleLabel?: string } }[] }>(
        "/v1/notices",
      )
    ).body.items.find((n) => n.kind === "staff_confirmed");
    expect(notice?.params.roleLabel).toBe("Team manager");
  });

  it("an existing staff member can be assigned in the new role without a position; a position is 422", async () => {
    const sw = await staffWorld(w, "rd-assign");
    const roleKey = await defineTestRole(w);
    const c = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "rd-as");
    const page = await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team[T34W] as string,
      c.coach.userId,
      null,
      { roleKey },
    );
    expect(
      page.divisions.flatMap((d) => d.teams).find((t) => t.name === T34W)?.staff?.[0],
    ).toMatchObject({ roleKey, position: null });
    const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
      (p) => p.adultId === c.coach.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey).sort()).toEqual(["coach", roleKey].sort());
    expectError(
      await sw.admin.post(
        `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${sw.team["5th Navy"]}/staff`,
        { id: randomUUID(), adultId: c.coach.userId, roleKey, position: "head" },
      ),
      422,
      "validation_failed",
    );
  });
});

describe("[SC-005, FR-008] an org-scoped role with an admin-area permission: matching access, MFA by the role's own flag", () => {
  it("a 'viewer' with season_setup.read gets the season pages and nothing else, and only after its own second step", async () => {
    const sw = await staffWorld(w, "rd-viewer");
    const o = sw.org.orgId;
    const roleKey = await defineTestRole(w, {
      label: "Season viewer",
      pluralLabel: "Season viewers",
      description: "Can look at seasons and teams.",
      scope: "org",
      needsMfa: true,
      permissions: ["season_setup.read"],
    });
    const viewer = await w.signIn("rd-viewer-v");
    await joinAs(sw, viewer, roleKey);
    const season = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`;
    // not enrolled yet: the permission needs the second step -> 403, never data
    expectError(await viewer.get(season), 403, "mfa_required");
    const me = (
      await viewer.get<{ admin: { orgCount: number; receivesUpdates: boolean } }>("/v1/me")
    ).body;
    expect(me.admin.orgCount).toBe(1);
    // 007: a non-admin role never receives admin updates, whatever its permissions
    expect(me.admin.receivesUpdates).toBe(false);
    await enrollMfa(viewer);
    expect((await viewer.get(season)).status).toBe(200);
    const detail = await orgDetail(viewer, o);
    expect(detail.permissions).toEqual(["season_setup.read"]);
    expect(detail.admins).toEqual([]); // sections without their permission come back empty
    expect(detail.staff).toBeNull();
    for (const [method, path, body] of [
      [
        "POST",
        `/v1/admin/orgs/${o}/seasons`,
        {
          id: randomUUID(),
          name: "No",
          sport: "tackle_football",
          startDate: "2028-08-01",
          endDate: "2028-11-01",
          ageAsOf: "2028-09-01",
          copyFromSeasonId: null,
          copyTeams: false,
        },
      ],
      ["GET", `/v1/admin/orgs/${o}/activity`, undefined],
      ["GET", `/v1/admin/orgs/${o}/staff`, undefined],
      [
        "POST",
        `/v1/admin/orgs/${o}/invites`,
        { inviteeName: "No", contact: { kind: "email", value: "no@example.test" } },
      ],
    ] as const)
      expectError(
        await viewer.request(method, path, body === undefined ? {} : { json: body }),
        404,
        "not_found",
      );
    // the real admins' cards do not list the viewer (admin roles only)
    expect((await orgDetail(sw.admin, o)).admins.map((a) => a.adultId)).toEqual([sw.admin.userId]);
    const r = (await roles(sw.admin)).find((x) => x.key === roleKey);
    expect(r).toMatchObject({
      isAdmin: false,
      needsMfa: true,
      scope: "org",
      permissions: ["season_setup.read"],
    });
  });
});

describe("[US5-2] changing a role's permissions changes its holders' access on their next request", () => {
  it("taking own_teams.read away empties the manager's Teams; putting it back restores it; each change is audited by the operator", async () => {
    const sw = await staffWorld(w, "rd-change");
    const roleKey = await defineTestRole(w);
    const manager = await w.signIn("rd-change-m");
    await joinAs(sw, manager, roleKey, sw.team[T34W] as string);
    expect((await manager.get<{ teams: { count: number } }>("/v1/me")).body.teams.count).toBe(1);
    await defineTestRole(w, { key: roleKey, permissions: [] });
    expect((await manager.get<{ teams: { count: number } }>("/v1/me")).body.teams.count).toBe(0);
    expect((await manager.get("/v1/teams")).body).toEqual({ orgs: [] });
    expectError(await manager.get(`/v1/teams/${sw.team[T34W]}`), 404, "not_found");
    await defineTestRole(w, { key: roleKey, permissions: ["own_teams.read"] });
    expect((await manager.get<{ teams: { count: number } }>("/v1/me")).body.teams.count).toBe(1);
    const actions = await w.sql<{ action: string; actor_kind: string }>(
      "select action, actor_kind::text from audit.entry where action like 'role.%' and (after->>'key' = $1) order by id",
      [roleKey],
    );
    expect(actions.map((a) => a.action)).toEqual(["role.defined", "role.changed", "role.changed"]);
    expect(actions.every((a) => a.actor_kind === "operator")).toBe(true);
  });
});

describe("[US5-2, FR-006] a retired role", () => {
  it("is no longer granted or invited; holders keep access and history keeps the label until an admin removes them", async () => {
    const sw = await staffWorld(w, "rd-retire");
    const o = sw.org.orgId;
    const roleKey = await defineTestRole(w, { label: "Team manager" });
    const holder = await w.signIn("rd-retire-h", {
      profile: { firstName: "Mo", lastName: "Manager", phone: "+15125550156" },
    });
    await joinAs(sw, holder, roleKey, sw.team[T34W] as string);
    const other = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "rd-retire-c");
    await w.sql("select ops.retire_role($1)", [roleKey]);

    expect((await roles(sw.admin)).find((r) => r.key === roleKey)).toMatchObject({
      retired: true,
      label: "Team manager",
    });
    expectError(
      await sw.admin.post(`/v1/admin/orgs/${o}/invites`, {
        id: randomUUID(),
        inviteeName: "Late",
        contact: { kind: "email", value: "late@example.test" },
        roleKey,
        teamId: sw.team[T34W],
      }),
      409,
      "role_retired",
    );
    expectError(
      await sw.admin.post(
        `/v1/admin/orgs/${o}/seasons/${sw.seasonId}/teams/${sw.team["5th Navy"]}/staff`,
        { id: randomUUID(), adultId: other.coach.userId, roleKey, position: null },
      ),
      409,
      "role_retired",
    );
    // the holder keeps access ...
    expect((await holder.get(`/v1/teams/${sw.team[T34W]}`)).status).toBe(200);
    // ... and history still reads with the label
    const items = (await orgActivityItems(sw.admin, o)).filter(
      (i) => i.staff?.role.key === roleKey,
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.staff?.role.label === "Team manager")).toBe(true);
    // until an admin removes them: Remove from staff works for a retired role
    const person = (await staffPageOf(sw.admin, o)).people.find((p) => p.adultId === holder.userId);
    const membership = person?.memberships.find((m) => m.roleKey === roleKey)
      ?.membershipId as string;
    const res = await sw.admin.post(
      `/v1/admin/orgs/${o}/memberships/${membership}/remove-from-staff`,
      { expectedAssignmentIds: person?.assignments.map((a) => a.assignmentId) },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expectError(await holder.get(`/v1/teams/${sw.team[T34W]}`), 404, "not_found");
  });

  it("a role cannot change scope once a membership or invite uses it, and a role in use cannot be deleted", async () => {
    const sw = await staffWorld(w, "rd-scope");
    const roleKey = await defineTestRole(w);
    const holder = await w.signIn("rd-scope-h");
    await joinAs(sw, holder, roleKey, sw.team[T34W] as string);
    await refused(() => defineTestRole(w, { key: roleKey, scope: "org" }));
    await refused(() => w.sql("delete from app.role where key = $1", [roleKey]));
  });
});

describe("[FR-004, US5-3] a role holding a permission that needs MFA must need MFA", () => {
  it("is refused when saved, for admin permissions with needsMfa false, and nothing is left behind", async () => {
    const key = `tr_refused_${randomUUID().slice(0, 6)}`;
    await refused(() =>
      defineTestRole(w, { key, scope: "org", needsMfa: false, permissions: ["staff.read"] }),
    );
    await refused(() =>
      defineTestRole(w, {
        key: `${key}b`,
        scope: "org",
        needsMfa: false,
        permissions: ["own_teams.read", "season_setup.manage"],
      }),
    );
    expect(await w.sql("select 1 from app.role where key like $1", [`${key}%`])).toEqual([]);
  });

  it("a team-scoped role may not hold an admin-area permission (research R5) even with needsMfa true", async () => {
    const key = `tr_team_admin_${randomUUID().slice(0, 6)}`;
    await refused(() =>
      defineTestRole(w, { key, scope: "team", needsMfa: true, permissions: ["activity.read"] }),
    );
    expect(await w.sql("select 1 from app.role where key = $1", [key])).toEqual([]);
  });

  it("org admin and treasurer must always need MFA, whatever permissions they hold (constitution, 007: treasurer exists)", async () => {
    await refused(() =>
      defineTestRole(w, {
        key: "org_admin",
        label: "Admin",
        pluralLabel: "Admins",
        description: "x",
        scope: "org",
        needsMfa: false,
        permissions: [],
      }),
    );
    // The treasurer is a real row now: the pin is an UPDATE of that row, which the role definition check refuses
    // because the role holds season_setup.read (an admin-area permission). `define_role` is not used: with no
    // permissions it would rewrite the real treasurer for every later test.
    await refused(() => w.sql("update app.role set needs_mfa = false where key = 'treasurer'"));
    expect(await w.sql("select 1 from app.role where key = 'treasurer' and not needs_mfa")).toEqual(
      [],
    );
    expect(await w.sql("select 1 from app.role where key = 'org_admin' and not needs_mfa")).toEqual(
      [],
    );
  });
});

describe("[FR-003, FR-005] no access rule names a role; only the operator defines roles", () => {
  it("no RLS policy and no authz function mentions a role key", async () => {
    const pol = await w.sql<{ tablename: string; policyname: string }>(
      `select tablename, policyname from pg_policies
        where schemaname in ('app', 'authz', 'audit')
          and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ $$'(org_admin|coach)'$$`,
    );
    expect(pol).toEqual([]);
    const fns = await w.sql<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'authz' and p.prosrc ~ $$'(org_admin|coach)'$$`,
    );
    expect(fns).toEqual([]);
  });

  it("an org admin has no route to define roles", async () => {
    const sw = await staffWorld(w, "rd-nodefine");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"])
      expect([404, 405]).toContain(
        (await sw.admin.request(method, "/v1/roles", { json: { key: "sneaky" } })).status,
      );
    expect((await roles(sw.admin)).some((r) => r.key === "sneaky")).toBe(false);
  });
});
