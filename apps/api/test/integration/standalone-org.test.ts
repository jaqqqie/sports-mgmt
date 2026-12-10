// areas: league, admin, notices, coach
/**
 * 008a "an org can stand alone" (specs/008-league-layer): US1 (an org with no league works end to end, no league line anywhere)
 * and US2 (the operator adds an org to a league, moves it, takes it out; one audit entry, one activity line, one notice per admin).
 * Tests-first (T006 + T016): ops.create_org(null, ...) and ops.set_org_league (migration 57) and the nullable contracts do not exist yet.
 * Two tenants at least: a standalone org and an org in a league. Contract: specs/008-league-layer/contracts/api.md. Where a response
 * schema is not yet nullable, the new shape is also read from the raw body, so a test names the behaviour it waits for.
 */
import {
  AdminInviteLookupResponse,
  CoachTeamDetail,
  MyTeamsResponse,
  NoticesResponse,
  OrgsResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { officeUser } from "./_office.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  addDivision,
  addTeam,
  coachUser,
  createLeague,
  createOrg,
  createSeason,
  createStandaloneOrg,
  divisionIdOf,
  enrollMfa,
  expectError,
  inviteCoach,
  makeFirstAdmin,
  newAdminOrg,
  newStandaloneAdminOrg,
  noticeKinds,
  operatorInvite,
  orgActivityItems,
  orgAuditCount,
  orgDetail,
  parsed,
  setOrgLeague,
  teamIdOf,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const rand = () => Math.random().toString(36).slice(2, 8);
const notices = async (a: Actor) =>
  parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
const leagueNotices = async (a: Actor) =>
  (await notices(a)).filter((n) => n.kind === ("org_league_changed" as string));
const lookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
/** The raw org page, read without a schema that would reject or strip the new shape. */
const rawOrg = async (a: Actor, orgId: string) => {
  const res = await a.get(`/v1/admin/orgs/${orgId}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { name: string; league: { id: string; name: string } | null };
};

// ===================================================================================================================
// US1
// ===================================================================================================================
describe("[US1-AS1, FR-001, FR-002] the operator creates an org with no league", () => {
  it("the org exists with no league and one org.created entry records it with no league", async () => {
    const org = await createStandaloneOrg(w);
    const rows = await w.sql<{ league_id: string | null }>(
      "select league_id from app.organization where id = $1",
      [org.orgId],
    );
    expect(rows).toEqual([{ league_id: null }]);
    expect(await orgAuditCount(w, org.orgId)).toBe(1);
    const entries = await w.sql<{
      action: string;
      league_id: string | null;
      after: { name: string; leagueId: string | null };
      actor_kind: string;
    }>(
      "select action, league_id, after, actor_kind from audit.entry where organization_ids @> array[$1::uuid]",
      [org.orgId],
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "org.created",
      league_id: null,
      actor_kind: "operator",
    });
    expect(entries[0]?.after).toEqual({ name: org.orgName, leagueId: null });
  });
});

describe("[US1-AS2, FR-007] the first-admin invite of a standalone org", () => {
  it("looks up valid with leagueName null (not an invalid invite, not an empty string); accepting makes an admin at once", async () => {
    const org = await createStandaloneOrg(w);
    const ana = await w.signIn("so-ana");
    const inv = await operatorInvite(w, org.orgId, { email: ana.email, name: "Ana Salazar" });
    const res = await ana.post("/v1/admin-invites/lookup", { token: inv.token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      state: "valid",
      inviter: { kind: "operator" },
      orgName: org.orgName,
      leagueName: null,
      needsConfirmation: false,
    });
    const looked = await lookup(ana, inv.token);
    expect(looked.state).toBe("valid");
    expect((await ana.post("/v1/admin-invites/accept", { token: inv.token })).body).toEqual({
      state: "admin",
    });
  });

  it("an invite to an org in a league keeps its league name", async () => {
    const org = await createOrg(w);
    const hal = await w.signIn("so-hal");
    const inv = await operatorInvite(w, org.orgId, { email: hal.email });
    expect((await hal.post("/v1/admin-invites/lookup", { token: inv.token })).body).toMatchObject({
      state: "valid",
      leagueName: org.leagueName,
    });
  });
});

describe("[US1-AS3, AS4, FR-007] the Admin list and the org page", () => {
  it("Ana, admin of a standalone org only: the org page has league null and her list has one row with league null", async () => {
    const { org, admin } = await newStandaloneAdminOrg(w, "so-page");
    const page = await rawOrg(admin, org.orgId);
    expect(page.name).toBe(org.orgName);
    expect(page.league).toBeNull();
    const list = await admin.get("/v1/admin/orgs");
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect((list.body as { orgs: { id: string; league: unknown }[] }).orgs).toMatchObject([
      { id: org.orgId, league: null },
    ]);
    parsed(list, 200, OrgsResponse);
    expect(JSON.stringify(list.body)).not.toMatch(/"league":""|"leagueName":""/);
    await orgDetail(admin, org.orgId); // passes the contract schema too
  });

  it("an adult who administers a league org and a standalone org gets both rows; only the league row has a league", async () => {
    const chargers = await newAdminOrg(w, "so-both");
    const wimberley = await createStandaloneOrg(w);
    await makeFirstAdmin(w, chargers.admin, wimberley.orgId);
    const list = (await chargers.admin.get("/v1/admin/orgs")).body as {
      orgs: { id: string; league: { id: string; name: string } | null }[];
    };
    expect(list.orgs).toHaveLength(2);
    const byId = new Map(list.orgs.map((o) => [o.id, o]));
    expect(byId.get(chargers.org.orgId)?.league).toEqual({
      id: chargers.org.leagueId,
      name: chargers.org.leagueName,
    });
    expect(byId.get(wimberley.orgId)?.league).toBeNull();
  });
});

describe("[US1-AS5, AS6, SC-001] a standalone org sets up a season, divisions, a team and a coach; the coach sees no league", () => {
  it("Fall 2027 with two divisions and a team; a coach invite works; the coach's team page has leagueName null", async () => {
    const { org, admin } = await newStandaloneAdminOrg(w, "so-setup");
    const season = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    let page = await addDivision(admin, org.orgId, season.id, { name: "8U" });
    page = await addDivision(admin, org.orgId, season.id, { name: "10U" });
    const div = divisionIdOf(page, "8U");
    page = await addTeam(admin, org.orgId, season.id, div, { name: "8U Navy" });
    const team = teamIdOf(page, "8U Navy");

    const wes = await coachUser(w, admin, { org, seasonId: season.id }, team, "head", "so-wes", {
      firstName: "Wes",
      lastName: "Tanner",
    });
    const mine = parsed(await wes.coach.get("/v1/teams"), 200, MyTeamsResponse);
    expect(mine.orgs).toHaveLength(1);
    expect(mine.orgs[0]?.org).toEqual({ id: org.orgId, name: org.orgName });
    const res = await wes.coach.get(`/v1/teams/${team}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((res.body as { leagueName: unknown }).leagueName).toBeNull(); // null, never ""
    expect(parsed(res, 200, CoachTeamDetail).org.id).toBe(org.orgId);
    // a second coach invite and a co-admin work as in any org
    const wanda = await w.signIn("so-wanda");
    const inv = await inviteCoach(admin, org.orgId, team, wanda, { position: "assistant" });
    expect(await acceptAs(wanda, inv.token)).toBe("awaiting_confirmation");
    await addCoAdminWithMfa(admin, org.orgId, await w.signIn("so-co"));
  });

  it("its activity reads as for any org, with no league wording", async () => {
    const { org, admin } = await newStandaloneAdminOrg(w, "so-act");
    await createSeason(admin, org.orgId, { name: "Fall 2027" });
    const items = await orgActivityItems(admin, org.orgId);
    expect(items.map((i) => i.action)).toEqual(
      expect.arrayContaining(["org.created", "season.created"]),
    );
    expect(JSON.stringify(items)).not.toMatch(/league/i);
  });
});

describe("[FR-012, SC-004, Principle I] a standalone org is private from a league org, and the reverse", () => {
  it("an admin of a league org cannot read the standalone org's page, list or activity; the standalone admin reads nothing of theirs", async () => {
    const a = await newAdminOrg(w, "so-iso-a");
    const s = await newStandaloneAdminOrg(w, "so-iso-s");
    expectError(await a.admin.get(`/v1/admin/orgs/${s.org.orgId}`), 404, "not_found");
    expectError(await a.admin.get(`/v1/admin/orgs/${s.org.orgId}/activity`), 404, "not_found");
    expectError(await s.admin.get(`/v1/admin/orgs/${a.org.orgId}`), 404, "not_found");
    const aList = (await a.admin.get("/v1/admin/orgs")).body as { orgs: { id: string }[] };
    expect(aList.orgs.map((o) => o.id)).toEqual([a.org.orgId]);
    const sList = (await s.admin.get("/v1/admin/orgs")).body as { orgs: { id: string }[] };
    expect(sList.orgs.map((o) => o.id)).toEqual([s.org.orgId]);
  });

  it("joining the other org's league gives its admin no read of the standalone org (a shared league is not access)", async () => {
    const a = await newAdminOrg(w, "so-iso-ja");
    const s = await newStandaloneAdminOrg(w, "so-iso-js");
    await setOrgLeague(w, s.org.orgId, null, a.org.leagueId);
    expect((await rawOrg(s.admin, s.org.orgId)).league).toEqual({
      id: a.org.leagueId,
      name: a.org.leagueName,
    });
    expectError(await a.admin.get(`/v1/admin/orgs/${s.org.orgId}`), 404, "not_found");
    expectError(await s.admin.get(`/v1/admin/orgs/${a.org.orgId}`), 404, "not_found");
  });
});

describe("[FR-013, SC-005] an org in a league is unchanged", () => {
  it("its page and list rows still carry the league, and an org with a league can still be created and invited", async () => {
    const { org, admin } = await newAdminOrg(w, "so-keep");
    expect((await rawOrg(admin, org.orgId)).league).toEqual({
      id: org.leagueId,
      name: org.leagueName,
    });
    const list = (await admin.get("/v1/admin/orgs")).body as { orgs: { league: unknown }[] };
    expect(list.orgs[0]?.league).toEqual({ id: org.leagueId, name: org.leagueName });
  });
});

// ===================================================================================================================
// US2
// ===================================================================================================================
async function leagueWorld(tag: string) {
  const s = await newStandaloneAdminOrg(w, tag);
  const bea = await w.signIn(`${tag}-bea`);
  await addCoAdminWithMfa(s.admin, s.org.orgId, bea);
  const seasonless = { org: s.org, admin: s.admin };
  const rita = await officeUser(w, seasonless, "registrar", `${tag}-rita`, {
    firstName: "Rita",
    lastName: "Reyes",
  });
  await enrollMfa(rita.actor);
  const l1 = await createLeague(w);
  const l2 = await createLeague(w);
  return { ...s, bea, rita: rita.actor, l1, l2 };
}

describe("[US2-AS1, AS2, AS3, FR-003, FR-005, FR-006, SC-002] join, move, leave: one entry, one activity line, one notice per admin", () => {
  it("join: the org page shows the league, one activity line and one notice per admin; a registrar sees the league and gets no notice", async () => {
    const x = await leagueWorld("so-join");
    const before = await orgAuditCount(w, x.org.orgId, "org.league_changed");
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    expect(await orgAuditCount(w, x.org.orgId, "org.league_changed")).toBe(before + 1);

    expect((await rawOrg(x.admin, x.org.orgId)).league).toEqual({ id: x.l1.id, name: x.l1.name });
    const items = (await orgActivityItems(x.admin, x.org.orgId)).filter(
      (i) => i.action === ("org.league_changed" as string),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      actor: { kind: "operator" },
      subject: null,
      changes: [{ field: "league", before: null, after: x.l1.name }],
    });
    for (const admin of [x.admin, x.bea]) {
      const ns = await leagueNotices(admin);
      expect(ns, "exactly one notice per admin").toHaveLength(1);
      expect(ns[0]).toMatchObject({
        audience: "admin",
        organizationId: x.org.orgId,
        params: { orgName: x.org.orgName, newName: x.l1.name, actorKind: "operator" },
        target: { type: "admin_org", organizationId: x.org.orgId },
      });
      expect(ns[0]?.params).not.toHaveProperty("oldName"); // absent, not null, when the org had no league
    }
    // US2-AS9: non-admin staff are not told; a registrar sees the new league on the org page
    expect(await leagueNotices(x.rita)).toHaveLength(0);
    expect((await rawOrg(x.rita, x.org.orgId)).league).toEqual({ id: x.l1.id, name: x.l1.name });
  });

  it("move: ONE change (one entry, one line, one notice per admin) with old and new names", async () => {
    const x = await leagueWorld("so-move");
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    const entries = await orgAuditCount(w, x.org.orgId, "org.league_changed");
    await setOrgLeague(w, x.org.orgId, x.l1.id, x.l2.id);
    expect(await orgAuditCount(w, x.org.orgId, "org.league_changed")).toBe(entries + 1);
    expect((await rawOrg(x.admin, x.org.orgId)).league).toEqual({ id: x.l2.id, name: x.l2.name });
    const items = (await orgActivityItems(x.admin, x.org.orgId)).filter(
      (i) => i.action === ("org.league_changed" as string),
    );
    expect(items).toHaveLength(2); // newest first: the move, then the join
    expect(items[0]?.changes).toEqual([{ field: "league", before: x.l1.name, after: x.l2.name }]);
    for (const admin of [x.admin, x.bea]) {
      const ns = await leagueNotices(admin);
      expect(ns).toHaveLength(2);
      expect(ns[0]?.params).toMatchObject({
        orgName: x.org.orgName,
        oldName: x.l1.name,
        newName: x.l2.name,
      });
    }
  });

  it("leave: the league line disappears; the line and notices carry the old name only", async () => {
    const x = await leagueWorld("so-leave");
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    await setOrgLeague(w, x.org.orgId, x.l1.id, null);
    expect((await rawOrg(x.admin, x.org.orgId)).league).toBeNull();
    expect((await rawOrg(x.rita, x.org.orgId)).league).toBeNull();
    const items = (await orgActivityItems(x.admin, x.org.orgId)).filter(
      (i) => i.action === ("org.league_changed" as string),
    );
    expect(items[0]?.changes).toEqual([{ field: "league", before: x.l1.name, after: null }]);
    const ns = await leagueNotices(x.bea);
    expect(ns).toHaveLength(2);
    expect(ns[0]?.params).toMatchObject({ orgName: x.org.orgName, oldName: x.l1.name });
    expect(ns[0]?.params).not.toHaveProperty("newName");
    expect(await noticeKinds(x.bea)).toContain("org_league_changed:admin");
  });

  it("a coach gets no notice, and sees the league name from the next read", async () => {
    const x = await leagueWorld("so-who");
    const season = await createSeason(x.admin, x.org.orgId, { name: "Fall 2027" });
    let page = await addDivision(x.admin, x.org.orgId, season.id, { name: "8U" });
    page = await addTeam(x.admin, x.org.orgId, season.id, divisionIdOf(page, "8U"), {
      name: "8U Navy",
    });
    const coach = await coachUser(
      w,
      x.admin,
      { org: x.org, seasonId: season.id },
      teamIdOf(page, "8U Navy"),
      "head",
      "so-who-c",
    );
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    expect(await leagueNotices(coach.coach)).toHaveLength(0);
    // the coach's team page shows the league name from the next read (FR-007)
    const d = (await coach.coach.get(`/v1/teams/${teamIdOf(page, "8U Navy")}`)).body as {
      leagueName: string | null;
    };
    expect(d.leagueName).toBe(x.l1.name);
  });
});

describe("[US2-AS7, AS8, FR-009, FR-011, Principle IV] history is not rewritten, and a league the org left tells it nothing", () => {
  it("after leaving and a rename of the old league: no notice, no activity line; earlier lines and notices keep their names", async () => {
    const x = await leagueWorld("so-hist");
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    await setOrgLeague(w, x.org.orgId, x.l1.id, null);
    const newName = `Renamed${rand()}`;
    const noticesBefore = (await notices(x.admin)).length;
    const activityBefore = (await orgActivityItems(x.admin, x.org.orgId)).length;
    await w.sql("select ops.rename_league($1::uuid, $2)", [x.l1.id, newName]);
    expect((await notices(x.admin)).length, "the old league's rename tells the org nothing").toBe(
      noticesBefore,
    );
    expect((await orgActivityItems(x.admin, x.org.orgId)).length).toBe(activityBefore);
    const items = (await orgActivityItems(x.admin, x.org.orgId)).filter(
      (i) => i.action === ("org.league_changed" as string),
    );
    expect(items.map((i) => i.changes)).toEqual([
      [{ field: "league", before: x.l1.name, after: null }],
      [{ field: "league", before: null, after: x.l1.name }], // the ORIGINAL name, not newName
    ]);
    const ns = await leagueNotices(x.admin);
    expect(ns.map((n) => n.params.newName ?? n.params.oldName)).toEqual([x.l1.name, x.l1.name]);
    expect(JSON.stringify([items, ns])).not.toContain(newName);
  });

  it("an org still in a league IS told of its league's rename (the rule is by membership at the time)", async () => {
    const x = await leagueWorld("so-still");
    await setOrgLeague(w, x.org.orgId, null, x.l1.id);
    await w.sql("select ops.rename_league($1::uuid, $2)", [x.l1.id, `Again${rand()}`]);
    expect(await noticeKinds(x.admin)).toContain("league_renamed:admin");
  });
});
