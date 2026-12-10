// areas: admin, admin-mfa, seasons, teams, staff, coach
/**
 * SC-005 / FR-006 / US1-3 / US2-8: no admin action and no admin read succeeds without a passed MFA check, in 100% of
 * the attempts, including direct calls to the service. Table-driven: every admin route x every way a check can be
 * missing. Order of refusals (contracts/api.md): not an active admin of that org -> 404 not_found; admin without a
 * fresh check -> 403 mfa_required; then the action's own errors. Tests-first: routes and 002 migrations are missing.
 */
import { randomUUID } from "node:crypto";
import { MfaStatus, OrgsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  addCoAdminWithMfa,
  addDivision,
  addTeam,
  ageMfaCheck,
  coachUser,
  createOrg,
  createSeason,
  divisionBody,
  expectError,
  inviteCoAdmin,
  makeFirstAdmin,
  parsed,
  seasonBody,
  setUpFirstAdmin,
  teamBody,
  teamStaffUrl,
  totpCode,
} from "./_util.js";
import { createWorld, readStackEnv } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

interface Scene {
  orgId: string;
  owner: Actor;
  allyMembershipId: string;
  pendingInviteId: string;
  awaitingInviteId: string;
  /** 004: a season of the org with one division, made by the owner */
  seasonId: string;
  divisionId: string;
  /** 005: a team of that division, made by the owner */
  teamId: string;
  /**
   * 006: the staff routes' targets. `buildScene` fills placeholders (the gate refuses before any target is looked up);
   * the coach-caller test replaces them with a real coach's ids.
   */
  staffAssignmentId: string;
  staffAdultId: string;
  staffMembershipId: string;
}
/** A fresh org per case (an org holds at most 10 admins plus open invites): owner, a checked ally, two open invites. */
async function buildScene(): Promise<Scene> {
  const tag = Math.random().toString(36).slice(2, 8);
  const org = await createOrg(w);
  const owner = await w.signIn(`gate-owner-${tag}`);
  await setUpFirstAdmin(w, owner, org.orgId);
  const ally = await w.signIn(`gate-ally-${tag}`);
  const allyAdded = await addCoAdminWithMfa(owner, org.orgId, ally);
  const pendingPerson = await w.signIn(`gate-pending-${tag}`);
  const awaitingPerson = await w.signIn(`gate-awaiting-${tag}`);
  const pending = await inviteCoAdmin(owner, org.orgId, pendingPerson);
  const awaiting = await inviteCoAdmin(owner, org.orgId, awaitingPerson);
  await awaitingPerson.post("/v1/admin-invites/accept", { token: awaiting.token });
  const season = await createSeason(owner, org.orgId, { name: `Gate ${tag}` });
  const withDivision = await addDivision(owner, org.orgId, season.id, { name: "Gate div" });
  const divisionId = (withDivision.divisions[0] as { id: string }).id;
  const withTeam = await addTeam(owner, org.orgId, season.id, divisionId, { name: "Gate team" });
  return {
    orgId: org.orgId,
    owner,
    allyMembershipId: allyAdded.membershipId,
    pendingInviteId: pending.inviteId,
    awaitingInviteId: awaiting.inviteId,
    seasonId: season.id,
    divisionId,
    teamId: (withTeam.divisions[0] as { teams: { id: string }[] }).teams[0]?.id as string,
    staffAssignmentId: randomUUID(),
    staffAdultId: randomUUID(),
    staffMembershipId: randomUUID(),
  };
}

type Route = {
  name: string;
  method: "GET" | "POST" | "PATCH";
  path: (s: Scene) => string;
  body?: unknown;
};
const ROUTES: Route[] = [
  { name: "list orgs", method: "GET", path: () => "/v1/admin/orgs" },
  { name: "org page", method: "GET", path: (s) => `/v1/admin/orgs/${s.orgId}` },
  { name: "org activity", method: "GET", path: (s) => `/v1/admin/orgs/${s.orgId}/activity` },
  {
    name: "create invite",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/invites`,
    body: { inviteeName: "Gate Test", contact: { kind: "email", value: "gate.test@example.test" } },
  },
  {
    name: "admin detail",
    method: "GET",
    path: (s) => `/v1/admin/orgs/${s.orgId}/admins/${s.allyMembershipId}`,
  },
  {
    name: "remove admin",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/admins/${s.allyMembershipId}/remove`,
  },
  {
    name: "reset second step",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/admins/${s.allyMembershipId}/reset-mfa`,
  },
  { name: "leave", method: "POST", path: (s) => `/v1/admin/orgs/${s.orgId}/leave` },
  {
    name: "reshare invite",
    method: "POST",
    path: (s) => `/v1/admin/invites/${s.pendingInviteId}/reshare`,
  },
  {
    name: "revoke invite",
    method: "POST",
    path: (s) => `/v1/admin/invites/${s.pendingInviteId}/revoke`,
  },
  {
    name: "acceptance",
    method: "GET",
    path: (s) => `/v1/admin/invites/${s.awaitingInviteId}/acceptance`,
  },
  {
    name: "confirm",
    method: "POST",
    path: (s) => `/v1/admin/invites/${s.awaitingInviteId}/confirm`,
  },
  { name: "reject", method: "POST", path: (s) => `/v1/admin/invites/${s.awaitingInviteId}/reject` },
  // 004 (FR-011, SC-003): the 11 season routes, with valid bodies so only the gate can refuse them
  {
    name: "archived seasons",
    method: "GET",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/archived`,
  },
  {
    name: "copy sources",
    method: "GET",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/copy-sources`,
  },
  {
    name: "create season",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons`,
    body: seasonBody({ name: "Gate Test Season" }),
  },
  {
    name: "season page",
    method: "GET",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}`,
  },
  {
    name: "edit season",
    method: "PATCH",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}`,
    body: { name: "Gate Renamed", expectedVersion: 1 },
  },
  {
    name: "archive season",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/archive`,
    body: { expectedVersion: 1 },
  },
  {
    name: "restore season",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/restore`,
    body: { expectedVersion: 1 },
  },
  {
    name: "delete season",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/delete`,
    body: { expectedVersion: 1 },
  },
  {
    name: "add division",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/divisions`,
    body: divisionBody({ name: "Gate Added" }),
  },
  {
    name: "edit division",
    method: "PATCH",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/divisions/${s.divisionId}`,
    body: { name: "Gate Div Renamed", expectedVersion: 1 },
  },
  {
    name: "remove division",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/divisions/${s.divisionId}/remove`,
    body: { expectedVersion: 1 },
  },
  // 005 (FR-009, SC-004): the 5 team routes, with valid bodies so only the gate can refuse them
  {
    name: "add team",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/divisions/${s.divisionId}/teams`,
    body: teamBody({ name: "Gate Added Team" }),
  },
  {
    name: "edit team",
    method: "PATCH",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/teams/${s.teamId}`,
    body: { name: "Gate Team Renamed", expectedVersion: 1 },
  },
  {
    name: "archive team",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/teams/${s.teamId}/archive`,
    body: { expectedVersion: 1 },
  },
  {
    name: "restore team",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/teams/${s.teamId}/restore`,
    body: { expectedVersion: 1 },
  },
  {
    name: "delete team",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/seasons/${s.seasonId}/teams/${s.teamId}/delete`,
    body: { expectedVersion: 1 },
  },
  // 006 (SC-004, FR-007, FR-008): the staff routes and a coach invite, with valid bodies so only the gate can refuse them
  {
    name: "create coach invite",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/invites`,
    body: {
      id: "00000000-0000-4000-8000-0000000000d1",
      inviteeName: "Gate Coach",
      contact: { kind: "email", value: "gate.coach@example.test" },
      roleKey: "coach",
      teamId: "00000000-0000-4000-8000-0000000000d2",
      position: "assistant",
    },
  },
  { name: "staff page", method: "GET", path: (s) => `/v1/admin/orgs/${s.orgId}/staff` },
  {
    name: "person page",
    method: "GET",
    path: (s) => `/v1/admin/orgs/${s.orgId}/people/${s.staffAdultId}`,
  },
  {
    name: "assign staff",
    method: "POST",
    path: (s) => teamStaffUrl(s.orgId, s.seasonId, s.teamId),
    body: {
      id: "00000000-0000-4000-8000-0000000000d3",
      adultId: "00000000-0000-4000-8000-0000000000d4",
      roleKey: "coach",
      position: "assistant",
    },
  },
  {
    name: "change position",
    method: "POST",
    path: (s) => `${teamStaffUrl(s.orgId, s.seasonId, s.teamId)}/${s.staffAssignmentId}/position`,
    body: { expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null },
  },
  {
    name: "remove from team",
    method: "POST",
    path: (s) => `${teamStaffUrl(s.orgId, s.seasonId, s.teamId)}/${s.staffAssignmentId}/remove`,
    body: { expectedVersion: 1 },
  },
  {
    name: "remove from staff",
    method: "POST",
    path: (s) => `/v1/admin/orgs/${s.orgId}/memberships/${s.staffMembershipId}/remove-from-staff`,
    body: { expectedAssignmentIds: [] },
  },
];

/** What the org looks like to its admins, for "nothing half-applied". */
async function snapshot(scene: Scene): Promise<string> {
  return JSON.stringify([
    await w.sql(
      "select adult_id, status::text from app.membership where organization_id = $1 order by id",
      [scene.orgId],
    ),
    await w.sql(
      "select id, status::text, encode(token_hash, 'hex') as h from app.admin_invite where organization_id = $1 order by id",
      [scene.orgId],
    ),
    await w.sql(
      "select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]",
      [scene.orgId],
    ),
    await w.sql(
      "select adult_id, status::text from app.mfa_factor where adult_id in (select adult_id from app.membership where organization_id = $1) order by id",
      [scene.orgId],
    ),
    // 004: seasons and divisions exactly as they were
    await w.sql(
      "select id, name, version, archived_at from app.season where organization_id = $1 order by id",
      [scene.orgId],
    ),
    await w.sql(
      "select id, name, version from app.division where organization_id = $1 order by id",
      [scene.orgId],
    ),
    // 005: teams exactly as they were
    await w.sql(
      "select id, name, division_id, version, archived_at from app.team where organization_id = $1 order by id",
      [scene.orgId],
    ),
  ]);
}

interface Persona {
  /** the actor the requests are made as */
  who: Actor;
  /** token to send instead of the actor's own (e.g. the aal2 token a reset left behind) */
  token?: string;
}
const STATES: { name: string; make: (scene: Scene, tag: string) => Promise<Persona> }[] = [
  {
    name: "no factor set up yet [US1-3]",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-nf-${tag}`);
      await addCoAdmin(scene.owner, scene.orgId, x);
      return { who: x };
    },
  },
  {
    name: "factor set up, but this session has no check",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-nc-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      return { who: await w.secondSession(x) };
    },
  },
  {
    name: "check older than 7 days",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-st-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      await ageMfaCheck(w, x, "7 days 1 minute");
      return { who: x };
    },
  },
  {
    // The reset also ends every session of the adult (F1), so the old aal2 token is refused outright (401, covered in
    // mfa-hardening.test.ts); here the adult has signed in again and has no second step.
    name: "second step reset by the operator (signed in again)",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-rs-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      await w.sql("select * from ops.reset_mfa($1::uuid)", [x.userId]);
      return { who: await w.secondSession(x) };
    },
  },
  {
    name: "gotrue's factor row deleted behind our back",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-fd-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      await w.sql("delete from auth.mfa_factors where user_id = $1", [x.userId]);
      return { who: x };
    },
  },
  {
    name: "gotrue's own record of the check is older than the factor",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-am-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      await w.sql(
        "update auth.mfa_amr_claims c set updated_at = f.created_at - interval '1 minute' from auth.mfa_factors f where f.user_id = $1 and c.session_id = $2",
        [x.userId, x.sessionId],
      );
      return { who: x };
    },
  },
  {
    name: "our check row is missing (a check done only against gotrue)",
    make: async (scene, tag) => {
      const x = await w.signIn(`gate-ck-${tag}`);
      await addCoAdminWithMfa(scene.owner, scene.orgId, x);
      await w.sql("delete from app.mfa_check where session_id = $1", [x.sessionId]);
      return { who: x };
    },
  },
];

describe("[SC-005] an admin without a fresh check is refused on every admin route", () => {
  it.each(STATES.map((s) => [s.name, s] as const))("%s", async (_name, state) => {
    const scene = await buildScene();
    const p = await state.make(scene, Math.random().toString(36).slice(2, 8));
    const before = await snapshot(scene);
    for (const r of ROUTES) {
      const res = await p.who.request(r.method, r.path(scene), {
        ...(r.body === undefined ? {} : { json: r.body }),
        ...(p.token === undefined ? {} : { token: p.token }),
      });
      expectError(res, 403, "mfa_required");
      expect(JSON.stringify(res.body), r.name).not.toContain(scene.orgId);
      expect(JSON.stringify(res.body), r.name).not.toContain("Gate team");
    }
    expect(await snapshot(scene), "nothing half-applied").toBe(before);
    // They are still an admin for the tab (no check needed to count the roles) ...
    const me = await p.who.get<{ admin: { orgCount: number } }>(
      "/v1/me",
      p.token === undefined ? {} : { token: p.token },
    );
    expect(me.body.admin.orgCount).toBe(1);
    // ... and the gate state endpoint reports "not fresh" so the app shows setup or the check
    const st = parsed(
      await p.who.get("/v1/mfa", p.token === undefined ? {} : { token: p.token }),
      200,
      MfaStatus,
    );
    expect(st.check.fresh).toBe(false);
  });

  it("positive control: the same routes work for a checked admin", async () => {
    const scene = await buildScene();
    expect((await scene.owner.get("/v1/admin/orgs")).status).toBe(200);
    expect((await scene.owner.get(`/v1/admin/orgs/${scene.orgId}`)).status).toBe(200);
    expect(
      (await scene.owner.get(`/v1/admin/orgs/${scene.orgId}/seasons/${scene.seasonId}`)).status,
    ).toBe(200);
    // 005: a checked admin reads the team on the season page and can write one
    const page = await scene.owner.get<{ divisions: { teams: { id: string }[] }[] }>(
      `/v1/admin/orgs/${scene.orgId}/seasons/${scene.seasonId}`,
    );
    expect(page.body.divisions[0]?.teams.map((t) => t.id)).toEqual([scene.teamId]);
    const added = await scene.owner.post(
      `/v1/admin/orgs/${scene.orgId}/seasons/${scene.seasonId}/divisions/${scene.divisionId}/teams`,
      teamBody({ name: "Gate Control Team" }),
    );
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect((await scene.owner.get(`/v1/admin/orgs/${scene.orgId}/seasons/archived`)).status).toBe(
      200,
    );
    expect(
      (await scene.owner.get(`/v1/admin/orgs/${scene.orgId}/admins/${scene.allyMembershipId}`))
        .status,
    ).toBe(200);
  });
});

describe("[SC-005, US2-8] an adult who is not an admin of the org is refused (404, the org's existence is not revealed)", () => {
  it("every org route is 404 not_found; the list is empty; MFA calls say not_admin", async () => {
    const scene = await buildScene();
    const olga = await w.signIn("gate-olga");
    for (const r of ROUTES.filter((x) => x.name !== "list orgs"))
      expectError(
        await olga.request(r.method, r.path(scene), r.body === undefined ? {} : { json: r.body }),
        404,
        "not_found",
      );
    expect(parsed(await olga.get("/v1/admin/orgs"), 200, OrgsResponse).orgs).toEqual([]);
    expectError(await olga.post("/v1/mfa/challenge"), 403, "not_admin");
  });

  it("no token is 401 on every route, and a removed admin with a fresh check is 404", async () => {
    const scene = await buildScene();
    for (const r of ROUTES)
      expectError(
        await scene.owner.request(r.method, r.path(scene), {
          token: null,
          ...(r.body === undefined ? {} : { json: r.body }),
        }),
        401,
        "unauthenticated",
      );
    const kim = await w.signIn("gate-kim");
    const added = await addCoAdminWithMfa(scene.owner, scene.orgId, kim);
    expect((await kim.get(`/v1/admin/orgs/${scene.orgId}`)).status).toBe(200);
    await scene.owner.post(`/v1/admin/orgs/${scene.orgId}/admins/${added.membershipId}/remove`);
    expectError(await kim.get(`/v1/admin/orgs/${scene.orgId}`), 404, "not_found");
    expectError(
      await kim.post(`/v1/admin/orgs/${scene.orgId}/invites`, {
        inviteeName: "Kim Was Here",
        contact: { kind: "email", value: "kim@example.test" },
      }),
      404,
      "not_found",
    );
  });
});

describe("[SC-005, ADR 0011] a check done only against gotrue does not count", () => {
  it("gotrue accepts the code, the API still answers 403 mfa_required, and only the API verify makes the session fresh", async () => {
    const stack = readStackEnv();
    const org = await createOrg(w);
    const x = await w.signIn("gate-direct2");
    await makeFirstAdmin(w, x, org.orgId);
    const enrolled = (
      await x.post<{ totp: { secret: string }; factorId: string; challengeId: string }>(
        "/v1/mfa/enroll",
        { kind: "totp" },
      )
    ).body;
    const first = await x.post("/v1/mfa/verify", {
      factorId: enrolled.factorId,
      challengeId: enrolled.challengeId,
      code: totpCode(enrolled.totp.secret),
    });
    expect(first.status).toBe(200);

    const phone = await w.secondSession(x);
    const headers = {
      apikey: stack.publishableKey,
      Authorization: `Bearer ${phone.accessToken}`,
      "Content-Type": "application/json",
    };
    const ch = await fetch(`${stack.apiUrl}/auth/v1/factors/${enrolled.factorId}/challenge`, {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(ch.status).toBe(200);
    const challengeId = ((await ch.json()) as { id: string }).id;
    const ver = await fetch(`${stack.apiUrl}/auth/v1/factors/${enrolled.factorId}/verify`, {
      method: "POST",
      headers,
      body: JSON.stringify({ challenge_id: challengeId, code: totpCode(enrolled.totp.secret) }),
    });
    expect(ver.status).toBe(200);
    const upgraded = ((await ver.json()) as { access_token: string }).access_token;

    for (const token of [phone.accessToken, upgraded]) {
      expectError(await phone.get(`/v1/admin/orgs/${org.orgId}`, { token }), 403, "mfa_required");
      expectError(
        await phone.post(
          `/v1/admin/orgs/${org.orgId}/invites`,
          { inviteeName: "Direct", contact: { kind: "email", value: "direct@example.test" } },
          { token },
        ),
        403,
        "mfa_required",
      );
    }
    // through our API the same session becomes fresh
    const ch2 = (await phone.post<{ factorId: string; challengeId: string }>("/v1/mfa/challenge"))
      .body;
    expect(
      (await phone.post("/v1/mfa/verify", { ...ch2, code: totpCode(enrolled.totp.secret) })).status,
    ).toBe(200);
    expect((await phone.get(`/v1/admin/orgs/${org.orgId}`)).status).toBe(200);
  });
});

describe("[SC-004, FR-007, US3-5] a coach caller is refused on every route, with real ids, and nothing changes", () => {
  it("every admin route is 404 not_found (the list is 200 and empty); the org's rows are exactly as they were", async () => {
    const scene = await buildScene();
    const sw = { org: { orgId: scene.orgId } as never, seasonId: scene.seasonId };
    const coach = await coachUser(w, scene.owner, sw, scene.teamId, "head", "gate-coach");
    const real: Scene = {
      ...scene,
      staffAssignmentId: coach.assignmentId,
      staffAdultId: coach.coach.userId,
      staffMembershipId: coach.membershipId,
    };
    const staffSnapshot = async () =>
      JSON.stringify([
        await snapshot(scene),
        await w.sql(
          "select id, membership_id, position::text, status::text, version from app.team_assignment where organization_id = $1 order by id",
          [scene.orgId],
        ),
        await w.sql(
          "select id, role, status::text from app.membership where organization_id = $1 order by id",
          [scene.orgId],
        ),
      ]);
    const before = await staffSnapshot();
    for (const r of ROUTES) {
      const res = await coach.coach.request(
        r.method,
        r.path(real),
        r.body === undefined ? {} : { json: r.body },
      );
      if (r.name === "list orgs") {
        expect(parsed(res, 200, OrgsResponse).orgs, r.name).toEqual([]);
        continue;
      }
      expectError(res, 404, "not_found");
      expect(JSON.stringify(res.body), r.name).not.toContain(scene.orgId);
    }
    expect(await staffSnapshot(), "nothing half-applied").toBe(before);
    // a coach is not an admin for the tab, and the second step is not theirs to set up
    expect(
      (await coach.coach.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount,
    ).toBe(0);
    expectError(await coach.coach.post("/v1/mfa/challenge"), 403, "not_admin");
  });

  it("positive control: the checked owner uses the new routes on the same scene", async () => {
    const scene = await buildScene();
    const sw = { org: { orgId: scene.orgId } as never, seasonId: scene.seasonId };
    const coach = await coachUser(w, scene.owner, sw, scene.teamId, "head", "gate-ctl");
    expect((await scene.owner.get(`/v1/admin/orgs/${scene.orgId}/staff`)).status).toBe(200);
    expect(
      (await scene.owner.get(`/v1/admin/orgs/${scene.orgId}/people/${coach.coach.userId}`)).status,
    ).toBe(200);
  });
});
