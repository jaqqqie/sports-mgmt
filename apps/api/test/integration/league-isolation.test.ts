// areas: league, admin
/**
 * 008b league isolation (specs/008b-league-admin FR-015, FR-016, SC-002, research R4a / I1), through the API.
 * World: three orgs in two leagues plus a standalone org (spec example data): HCYFL {Boerne Youth Chargers, Comfort Youth Bobcats,
 * Fredericksburg, Kerrville}, CTYFL {Round Rock}, Wimberley standalone. Personas: a league-only admin per league (Carla, Luis), a league
 * admin who is also an org admin (Dana), an org admin who is no league admin (Marcus), org admins elsewhere (Comfort's, Round Rock's,
 * Ana of Wimberley). Tests-first (T009): the league routes, tables and functions do not exist yet.
 * Order matters in this file: the checks that must not see Dana as a league admin run before she is made one; the operator's
 * moves (which change the world) run last.
 */
import { LeagueActivityResponse, LeagueDetail, LeaguesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  fullName,
  type LeagueWorld,
  leagueWorld,
  makeLeagueAdmin,
  setUpLeagueAdmin,
} from "./_league-util.js";
import {
  addCoAdmin,
  addDivision,
  addTeam,
  createSeason,
  expectError,
  parsed,
  seasonBody,
  setOrgLeague,
  setUpFirstAdmin,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
let lw: LeagueWorld;
let marcus: Actor; // Chargers admin, no league role
let dana: Actor; // Chargers co-admin, later also a league admin of HCYFL
let comfortAdmin: Actor;
let roundRockAdmin: Actor;
let ana: Actor; // Wimberley's admin
let carla: Actor; // league-only admin of HCYFL
let luis: Actor; // league-only admin of CTYFL
let comfortSeasonId: string;
let comfortTeamId: string;

const leagues = async (a: Actor) => parsed(await a.get("/v1/admin/leagues"), 200, LeaguesResponse);
const detail = async (a: Actor, id: string) =>
  parsed(await a.get(`/v1/admin/leagues/${id}`), 200, LeagueDetail);
const activityRes = async (a: Actor, id: string) =>
  parsed(
    await a.get(`/v1/admin/leagues/${id}/activity`, { query: { limit: 50 } }),
    200,
    LeagueActivityResponse,
  );

beforeAll(async () => {
  w = await createWorld();
  lw = await leagueWorld(w);
  const person = (tag: string) => w.signIn(tag);
  marcus = await person("iso-marcus");
  dana = await person("iso-dana");
  comfortAdmin = await person("iso-comfort");
  roundRockAdmin = await person("iso-rr");
  ana = await person("iso-ana");
  carla = await person("iso-carla");
  luis = await person("iso-luis");

  await setUpFirstAdmin(w, marcus, lw.chargers.orgId);
  await addCoAdmin(marcus, lw.chargers.orgId, dana);
  await setUpFirstAdmin(w, comfortAdmin, lw.comfort.orgId);
  await setUpFirstAdmin(w, roundRockAdmin, lw.roundRock.orgId);
  await setUpFirstAdmin(w, ana, lw.wimberley.orgId);
  await setUpLeagueAdmin(w, carla, lw.hc.id);
  await setUpLeagueAdmin(w, luis, lw.ct.id);

  // Comfort has a season with a division and a team: the data a league admin must never reach.
  const season = await createSeason(comfortAdmin, lw.comfort.orgId, {
    name: "Fall Comfort Secret",
  });
  comfortSeasonId = season.id;
  const withDivision = await addDivision(comfortAdmin, lw.comfort.orgId, comfortSeasonId, {
    name: "Comfort Division Secret",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  });
  const divisionId = (withDivision.divisions[0] as { id: string }).id;
  const withTeam = await addTeam(comfortAdmin, lw.comfort.orgId, comfortSeasonId, divisionId, {
    name: "Comfort Team Secret",
  });
  comfortTeamId = (withTeam.divisions.flatMap((d) => d.teams)[0] as { id: string }).id;
}, 300_000);
afterAll(async () => {
  await w.close();
});

const ZERO_UUID = "00000000-0000-4000-8000-00000000dead";

/** Every org endpoint a person might try for `orgId`: reads and writes. A person without a role in it gets 404 on each. */
function orgProbes(orgId: string): { method: "get" | "post"; path: string; body?: unknown }[] {
  const base = `/v1/admin/orgs/${orgId}`;
  return [
    { method: "get", path: base },
    { method: "get", path: `${base}/activity` },
    { method: "get", path: `${base}/staff` },
    { method: "get", path: `${base}/seasons/archived` },
    { method: "get", path: `${base}/seasons/copy-sources` },
    { method: "get", path: `${base}/seasons/${comfortSeasonId}` },
    { method: "get", path: `${base}/seasons/${comfortSeasonId}/teams/${comfortTeamId}/staff` },
    { method: "get", path: `${base}/people/${marcus.userId}` },
    { method: "get", path: `${base}/admins/${ZERO_UUID}` },
    {
      method: "post",
      path: `${base}/invites`,
      body: {
        inviteeName: "Sneaky Person",
        contact: { kind: "email", value: "sneaky@example.test" },
      },
    },
    {
      method: "post",
      path: `${base}/seasons`,
      body: seasonBody({ name: "Sneaky Season" }),
    },
  ];
}

async function expectAllOrgEndpointsHidden(who: Actor, orgIds: string[]) {
  for (const orgId of orgIds) {
    for (const p of orgProbes(orgId)) {
      const res = p.method === "get" ? await who.get(p.path) : await who.post(p.path, p.body);
      expect(res.status, `${p.method} ${p.path}: ${JSON.stringify(res.body)}`).toBe(404);
      expectError(res, 404, "not_found");
    }
  }
}

// ===================================================================================================================
describe("[FR-015, SC-002] a league-only admin reads only their league's name, member names and count, admins, invites, activity", () => {
  it("Carla (HCYFL): the league, its four members by name, the count; nothing of CTYFL, Round Rock or Wimberley", async () => {
    const list = await leagues(carla);
    expect(list.leagues).toEqual([
      { id: lw.hc.id, name: lw.hc.name, memberOrgCount: 4, roleLabels: ["League admin"] },
    ]);
    const page = await detail(carla, lw.hc.id);
    expect(page.memberOrgCount).toBe(4);
    expect(page.members.map((m) => m.name)).toEqual([
      lw.chargers.orgName,
      lw.comfort.orgName,
      lw.fredericksburg.orgName,
      lw.kerrville.orgName,
    ]);
    for (const m of page.members) expect(Object.keys(m).sort()).toEqual(["admin", "id", "name"]);
  });

  it("everything Carla can read names no other league, no standalone org, and nothing inside a member org", async () => {
    const raw = [
      JSON.stringify((await carla.get("/v1/admin/leagues")).body),
      JSON.stringify((await carla.get(`/v1/admin/leagues/${lw.hc.id}`)).body),
      JSON.stringify(
        (await carla.get(`/v1/admin/leagues/${lw.hc.id}/activity`, { query: { limit: 50 } })).body,
      ),
    ].join("\n");
    const banned: Record<string, string> = {
      "CTYFL id": lw.ct.id,
      "CTYFL name": lw.ct.name,
      "Round Rock id": lw.roundRock.orgId,
      "Round Rock name": lw.roundRock.orgName,
      "Wimberley id": lw.wimberley.orgId,
      "Wimberley name": lw.wimberley.orgName,
      "Comfort season": "Fall Comfort Secret",
      "Comfort division": "Comfort Division Secret",
      "Comfort team": "Comfort Team Secret",
      "Marcus (Chargers admin)": fullName(marcus),
      "Dana (Chargers admin)": fullName(dana),
      "Comfort admin": fullName(comfortAdmin),
      "Round Rock admin": fullName(roundRockAdmin),
      "Ana (Wimberley admin)": fullName(ana),
      "Luis (CTYFL league admin)": fullName(luis),
      "Marcus id": marcus.userId,
      "Comfort admin id": comfortAdmin.userId,
      "Ana id": ana.userId,
      "an email": "@example.test",
    };
    for (const [what, text] of Object.entries(banned)) expect(raw, what).not.toContain(text);
    // her own name is the one admin name she reads
    expect(raw).toContain(fullName(carla));
  });

  it("the league activity carries no org id at all and no admin of a member org (research R4a, I1)", async () => {
    const act = JSON.stringify((await activityRes(carla, lw.hc.id)).items);
    for (const o of [lw.chargers, lw.comfort, lw.fredericksburg, lw.kerrville, lw.roundRock])
      expect(act).not.toContain(o.orgId);
    expect(act).not.toContain(lw.wimberley.orgId);
    for (const who of [marcus, dana, comfortAdmin, roundRockAdmin, ana])
      expect(act, fullName(who)).not.toContain(fullName(who));
    // the entries that name an org carry its name (from the entry), as the spec's sentence needs
    const items = (await activityRes(carla, lw.hc.id)).items;
    expect(
      items
        .filter((i) => i.action === "org.created")
        .map((i) => i.org?.name)
        .sort(),
    ).toEqual(
      [
        lw.chargers.orgName,
        lw.comfort.orgName,
        lw.fredericksburg.orgName,
        lw.kerrville.orgName,
      ].sort(),
    );
  });

  it("the admin entries of member orgs (their invites, season and team events) are not league activity", async () => {
    const items = (await activityRes(carla, lw.hc.id)).items;
    const allowed = new Set([
      "league.created",
      "league.renamed",
      "org.created",
      "org.league_changed",
      "league_invite.created",
      "league_invite.accepted",
      "league_invite.declined",
      "league_invite.revoked",
      "admin.mfa_enrolled",
      "admin.mfa_reset",
      "admin.mfa_locked_out",
    ]);
    for (const i of items) expect(allowed.has(i.action as string), i.action).toBe(true);
    // no second-step line exists any more (026: old ones only show for the people who had them)
    expect(items.some((i) => (i.action as string).startsWith("admin.mfa"))).toBe(false);
    expect(items.some((i) => (i.action as string).startsWith("season"))).toBe(false);
    expect(items.some((i) => (i.action as string).startsWith("team"))).toBe(false);
  });

  it("[US1-4] Carla gets 404 (existence hidden) on every org endpoint of the member orgs, CTYFL's org and the standalone org", async () => {
    await expectAllOrgEndpointsHidden(carla, [
      lw.chargers.orgId,
      lw.comfort.orgId,
      lw.fredericksburg.orgId,
      lw.kerrville.orgId,
      lw.roundRock.orgId,
      lw.wimberley.orgId,
    ]);
    // and her org list is empty: she administers no org
    expect((await carla.get("/v1/admin/orgs")).body).toEqual({ orgs: [] });
  });

  it("Carla gets 404 on the other league and on a standalone or unknown id passed as a league", async () => {
    for (const id of [lw.ct.id, lw.wimberley.orgId, lw.chargers.orgId, ZERO_UUID]) {
      expectError(await carla.get(`/v1/admin/leagues/${id}`), 404, "not_found");
      expectError(await carla.get(`/v1/admin/leagues/${id}/activity`), 404, "not_found");
    }
  });

  it("Luis (CTYFL) reads only CTYFL and Round Rock's name; HCYFL, its members and Wimberley are hidden", async () => {
    expect((await leagues(luis)).leagues).toEqual([
      { id: lw.ct.id, name: lw.ct.name, memberOrgCount: 1, roleLabels: ["League admin"] },
    ]);
    const page = await detail(luis, lw.ct.id);
    expect(page.members).toEqual([
      { id: lw.roundRock.orgId, name: lw.roundRock.orgName, admin: null },
    ]);
    const raw = JSON.stringify(page) + JSON.stringify(await activityRes(luis, lw.ct.id));
    for (const text of [
      lw.hc.id,
      lw.hc.name,
      lw.chargers.orgName,
      lw.comfort.orgName,
      lw.kerrville.orgName,
      lw.wimberley.orgName,
      fullName(carla),
      fullName(roundRockAdmin),
    ])
      expect(raw, text).not.toContain(text);
    expectError(await luis.get(`/v1/admin/leagues/${lw.hc.id}`), 404, "not_found");
    expectError(await luis.get(`/v1/admin/leagues/${lw.hc.id}/activity`), 404, "not_found");
    await expectAllOrgEndpointsHidden(luis, [
      lw.roundRock.orgId,
      lw.chargers.orgId,
      lw.comfort.orgId,
      lw.wimberley.orgId,
    ]);
  });

  it("the standalone org is in no league view and no count", async () => {
    for (const who of [carla, luis]) {
      const raw =
        JSON.stringify(await leagues(who)) +
        JSON.stringify(await detail(who, (await leagues(who)).leagues[0]?.id as string));
      expect(raw).not.toContain(lw.wimberley.orgId);
      expect(raw).not.toContain(lw.wimberley.orgName);
    }
    expect((await leagues(carla)).leagues[0]?.memberOrgCount).toBe(4);
    expect((await leagues(luis)).leagues[0]?.memberOrgCount).toBe(1);
  });
});

// ===================================================================================================================
describe("[FR-016, US2-AS5] an org admin who is not a league admin gets nothing of the league beyond its name", () => {
  it("Marcus: no leagues, 404 on HCYFL's page and activity (even with a stale check), but his org page still names the league", async () => {
    expect((await marcus.get("/v1/admin/leagues")).body).toEqual({ leagues: [] });
    for (const suffix of ["", "/activity"]) {
      expectError(await marcus.get(`/v1/admin/leagues/${lw.hc.id}${suffix}`), 404, "not_found");
      expectError(await marcus.get(`/v1/admin/leagues/${lw.ct.id}${suffix}`), 404, "not_found");
    }
    const org = await marcus.get(`/v1/admin/orgs/${lw.chargers.orgId}`);
    expect(org.status).toBe(200);
    expect((org.body as { league: { id: string; name: string } | null }).league).toEqual({
      id: lw.hc.id,
      name: lw.hc.name,
    });
    // and what he reads of his org does not list the league's admins, invites or members
    const raw = JSON.stringify(org.body);
    expect(raw).not.toContain(fullName(carla));
    expect(raw).not.toContain(lw.comfort.orgName);
  });

  it("Ana (standalone org admin) and Comfort's admin: no leagues, 404 on every league page", async () => {
    for (const who of [ana, comfortAdmin, roundRockAdmin]) {
      expect((await who.get("/v1/admin/leagues")).body).toEqual({ leagues: [] });
      for (const id of [lw.hc.id, lw.ct.id]) {
        expectError(await who.get(`/v1/admin/leagues/${id}`), 404, "not_found");
        expectError(await who.get(`/v1/admin/leagues/${id}/activity`), 404, "not_found");
      }
    }
  });
});

// ===================================================================================================================
describe("[FR-016, US2] a league admin who is also an org admin: nothing crosses over either way", () => {
  /** Everything Dana reads of the Chargers, as raw bodies: org list, org page, activity, staff, season lists. */
  async function chargersReads(who: Actor) {
    const base = `/v1/admin/orgs/${lw.chargers.orgId}`;
    const out: Record<string, unknown> = {};
    for (const [k, path] of Object.entries({
      orgs: "/v1/admin/orgs",
      org: base,
      activity: `${base}/activity?limit=50`,
      staff: `${base}/staff`,
      archived: `${base}/seasons/archived`,
      sources: `${base}/seasons/copy-sources`,
    })) {
      const res = await who.get(path);
      out[k] = { status: res.status, body: res.body };
    }
    return out;
  }

  it("Dana reads in the Chargers exactly what she read before the league role; her league page lists the Chargers by name only", async () => {
    const before = await chargersReads(dana);
    for (const v of Object.values(before)) expect((v as { status: number }).status).toBe(200);
    expect((await dana.get("/v1/admin/leagues")).body).toEqual({ leagues: [] });
    expectError(await dana.get(`/v1/admin/leagues/${lw.hc.id}`), 404, "not_found");

    await makeLeagueAdmin(w, dana, lw.hc.id);

    expect(await chargersReads(dana)).toEqual(before);
    const list = await leagues(dana);
    expect(list.leagues).toEqual([
      { id: lw.hc.id, name: lw.hc.name, memberOrgCount: 4, roleLabels: ["League admin"] },
    ]);
    const page = await detail(dana, lw.hc.id);
    expect(page.members.find((m) => m.id === lw.chargers.orgId)).toEqual({
      id: lw.chargers.orgId,
      name: lw.chargers.orgName,
      admin: null,
    });
    for (const m of page.members) expect(Object.keys(m).sort()).toEqual(["admin", "id", "name"]);
    // she reads the league admins now, and they are by name only
    expect(page.admins.map((a) => `${a.firstName} ${a.lastName}`).sort()).toEqual(
      [fullName(carla), fullName(dana)].sort(),
    );
    // the one factor serves both
    expect((await dana.get(`/v1/admin/orgs/${lw.chargers.orgId}`)).status).toBe(200);
  });

  it("Dana's league role gives nothing in the other members: Comfort's season, teams and staff are refused; CTYFL and Wimberley too", async () => {
    await expectAllOrgEndpointsHidden(dana, [
      lw.comfort.orgId,
      lw.fredericksburg.orgId,
      lw.kerrville.orgId,
      lw.roundRock.orgId,
      lw.wimberley.orgId,
    ]);
    expectError(await dana.get(`/v1/admin/leagues/${lw.ct.id}`), 404, "not_found");
    expectError(await dana.get(`/v1/admin/leagues/${lw.ct.id}/activity`), 404, "not_found");
    // the Chargers' admin role gives nothing in the league beyond what her league role gives: her org list has only the Chargers
    const orgs = (await dana.get("/v1/admin/orgs")).body as { orgs: { id: string }[] };
    expect(orgs.orgs.map((o) => o.id)).toEqual([lw.chargers.orgId]);
  });

  it("Dana's league role does not appear in the Chargers' own activity or admin list", async () => {
    const orgActivity = JSON.stringify(
      (await dana.get(`/v1/admin/orgs/${lw.chargers.orgId}/activity?limit=50`)).body,
    );
    expect(orgActivity).not.toContain("league_invite");
    const orgPage = (await dana.get(`/v1/admin/orgs/${lw.chargers.orgId}`)).body as {
      admins: { adultId: string }[];
    };
    expect(orgPage.admins.map((a) => a.adultId).sort()).toEqual(
      [dana.userId, marcus.userId].sort(),
    );
    // Marcus still reads nothing of the league
    expectError(await marcus.get(`/v1/admin/leagues/${lw.hc.id}`), 404, "not_found");
  });

  it("[I1, research R4a] an old reset entry by an org co-admin about a dual-role person shows in the other league as `elsewhere`, with no name or org", async () => {
    const pia = await w.signIn("iso-pia");
    await addCoAdmin(ana, lw.wimberley.orgId, pia);
    await makeLeagueAdmin(w, pia, lw.ct.id);
    // 026: no command writes the entry any more; it is written the way the old command did, for the history
    await w.sql(
      "insert into audit.entry (actor_kind, actor_adult_id, actor_display_name, action, subject_adult_id, organization_ids, league_ids, after) values ('adult', $1::uuid, $2, 'admin.mfa_reset', $3::uuid, array[$4::uuid], array[$5::uuid], '{\"method\": \"co_admin\"}'::jsonb)",
      [ana.userId, fullName(ana), pia.userId, lw.wimberley.orgId, lw.ct.id],
    );

    const items = (await activityRes(luis, lw.ct.id)).items;
    const reset = items.find((i) => i.action === "admin.mfa_reset");
    expect(reset).toBeDefined();
    expect(reset?.actor).toEqual({ kind: "elsewhere" });
    expect(reset?.subject).toEqual({ name: fullName(pia) });
    const raw = JSON.stringify(items) + JSON.stringify(await detail(luis, lw.ct.id));
    expect(raw).not.toContain(fullName(ana));
    expect(raw).not.toContain(ana.userId);
    expect(raw).not.toContain(lw.wimberley.orgId);
    expect(raw).not.toContain(lw.wimberley.orgName);
    // Pia, a CTYFL league admin and a Wimberley admin, sees her own org and her league, each apart
    expect((await leagues(luis)).leagues[0]?.memberOrgCount).toBe(1); // Wimberley is still no member
  });
});

// ===================================================================================================================
describe("[US2-AS6, edge cases] the operator's league moves show on the next request, in both leagues", () => {
  it("taking the Chargers out of HCYFL: gone from the member list and count, Dana's org row has no league, her roles are intact", async () => {
    await setOrgLeague(w, lw.chargers.orgId, lw.hc.id, null);
    const page = await detail(dana, lw.hc.id);
    expect(page.memberOrgCount).toBe(3);
    expect(page.members.map((m) => m.id)).not.toContain(lw.chargers.orgId);
    expect((await leagues(dana)).leagues[0]).toMatchObject({ memberOrgCount: 3 });
    const orgs = (await dana.get("/v1/admin/orgs")).body as {
      orgs: { id: string; league: unknown }[];
    };
    expect(orgs.orgs).toHaveLength(1);
    expect(orgs.orgs[0]).toMatchObject({ id: lw.chargers.orgId, league: null });
    // the line shows in HCYFL's activity with the org's name from the entry
    const items = (await activityRes(dana, lw.hc.id)).items;
    expect(items[0]).toMatchObject({
      action: "org.league_changed",
      org: { name: lw.chargers.orgName },
      changes: [{ field: "league", before: lw.hc.name, after: null }],
    });
    // Carla (league only) sees the same member list
    expect((await leagues(carla)).leagues[0]?.memberOrgCount).toBe(3);
  });

  it("moving Kerrville from HCYFL to CTYFL: leaves one member list, joins the other, and both leagues' activity show it", async () => {
    await setOrgLeague(w, lw.kerrville.orgId, lw.hc.id, lw.ct.id);
    expect((await detail(carla, lw.hc.id)).members.map((m) => m.id)).not.toContain(
      lw.kerrville.orgId,
    );
    const ct = await detail(luis, lw.ct.id);
    expect(ct.members.map((m) => m.id).sort()).toEqual(
      [lw.kerrville.orgId, lw.roundRock.orgId].sort(),
    );
    expect(ct.memberOrgCount).toBe(2);
    for (const [who, id] of [
      [carla, lw.hc.id],
      [luis, lw.ct.id],
    ] as const) {
      const first = (await activityRes(who, id)).items[0];
      expect(first, id).toMatchObject({
        action: "org.league_changed",
        actor: { kind: "operator" },
        org: { name: lw.kerrville.orgName },
        changes: [{ field: "league", before: lw.hc.name, after: lw.ct.name }],
      });
    }
    // Carla still reads nothing of Kerrville beyond what HCYFL's own lines carry; the org is 404 for her
    await expectAllOrgEndpointsHidden(carla, [lw.kerrville.orgId]);
    await expectAllOrgEndpointsHidden(luis, [lw.kerrville.orgId]);
  });
});
