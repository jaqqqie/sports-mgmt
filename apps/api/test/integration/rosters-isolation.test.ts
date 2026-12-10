// areas: rosters, registration, coach, league, admin
/**
 * [SC-005, FR-010, FR-011, FR-012, FR-013, FR-014, Principle I, II, V] Isolation across three orgs (hal's Chargers in a league, the Mustangs in another league,
 * standalone Wimberley): 0 rosters, team spots or team names outside FR-010..FR-014, and 0 fields beyond FR-012 for a coach.
 * Reuses 009's world shape (registrations-isolation.test.ts) with teams, and 007's registrar and treasurer, a league admin, coaches of two teams and an admin
 * of another org. No new shared world.
 * Personas: hal (Chargers admin), dana (Mustangs admin, and the guardian of C3 at the Chargers), pia (Wimberley admin), alice and bob (guardians of C1),
 * luis (head of Chargers Navy), ray (head of Chargers Gold), cody (head of Mustangs 8U Reg), priya (registrar), tom (treasurer), carla (league admin), olga (nobody).
 * C1 is on Navy at the Chargers and on "3rd-4th Wim" at Wimberley; C4 is on Gold; C2 needs a division; C3 (5th) has no team; M1 is on the Mustangs' team.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { makeLeagueAdmin } from "./_league-util.js";
import { addOfficeRole } from "./_office.js";
import { childRegistrations, openRegistration, registerOk } from "./_registration-util.js";
import {
  addPlayers,
  coachOf,
  currentTeamIdOf,
  D34,
  divisionRoster,
  divisionRosterUrl,
  enrol,
  GOLD,
  NAVY,
  putOn,
  registrationTeamUrl,
  rosterRaw,
  rosterWorld,
  setTeamOk,
  spotsOf,
  teamPlayersUrl,
  textOf,
  versionOf,
} from "./_roster-util.js";
import {
  addDivision,
  addTeam,
  createLeague,
  createSeason,
  divisionIdOf,
  enrollMfa,
  expectError,
  newStandaloneAdminOrg,
  orgToday,
  setOrgLeague,
  shiftIso,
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

const MUST_TEAM = "8U Reg";
const WIM_TEAM = "3rd-4th Wim";

async function world() {
  const hal = await rosterWorld(w, "ri-hal", { teams: [NAVY, GOLD] });
  const must = await rosterWorld(w, "ri-must", { teams: [] });
  must.team[MUST_TEAM] = teamIdOf(
    await addTeam(must.admin, must.org.orgId, must.seasonId, must.division["5th"] as string, {
      name: MUST_TEAM,
    }),
    MUST_TEAM,
  );
  // Wimberley: standalone, one division, one team, registration open
  const sa = await newStandaloneAdminOrg(w, "ri-wimb");
  const today = await orgToday(sa.admin, sa.org.orgId);
  let wimPage = await createSeason(sa.admin, sa.org.orgId, {
    name: "Fall 2027",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  wimPage = await addDivision(sa.admin, sa.org.orgId, wimPage.id, {
    name: D34,
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  });
  const wimDivision = divisionIdOf(wimPage, D34);
  wimPage = await addTeam(sa.admin, sa.org.orgId, wimPage.id, wimDivision, { name: WIM_TEAM });
  const wimTeam = teamIdOf(wimPage, WIM_TEAM);
  const wim = await openRegistration({ admin: sa.admin, org: sa.org, seasonId: wimPage.id });

  const alice = await w.signIn("ri-alice");
  const bob = await w.signIn("ri-bob");
  const c1 = await enrol(w, hal, alice, {
    first: "Cone",
    last: "Alpha",
    grade: "3",
    division: D34,
  });
  await w.addGuardian(c1.childId, alice, bob);
  const c4 = await enrol(w, hal, alice, {
    first: "Cfour",
    last: "Alpha",
    grade: "4",
    division: D34,
  });
  const c2 = await enrol(w, hal, alice, {
    first: "Ctwo",
    last: "Alpha",
    grade: "k",
    division: null,
  });
  const c1Wim = await registerOk(alice, wim.code, c1.childId, {
    grade: "3",
    divisionId: wimDivision,
  });
  // dana, the Mustangs' admin, is the parent of C3 at the Chargers (5th, no team) and of M1 at her own org
  const c3 = await enrol(w, hal, must.admin, {
    first: "Cthree",
    last: "Beta",
    grade: "5",
    division: "5th",
  });
  const m1 = await enrol(w, must, must.admin, {
    first: "Mone",
    last: "Beta",
    grade: "5",
    division: "5th",
  });

  await putOn(hal, c1.registrationId, NAVY);
  await putOn(hal, c4.registrationId, GOLD);
  await setTeamOk(sa.admin, sa.org.orgId, wimPage.id, c1Wim, 1, wimTeam);
  await putOn(must, m1.registrationId, MUST_TEAM);

  const luis = (
    await coachOf(w, hal, "ri-luis", NAVY, "head", { firstName: "Luis", lastName: "Ortega" })
  ).coach;
  const ray = (
    await coachOf(w, hal, "ri-ray", GOLD, "head", { firstName: "Ray", lastName: "Dawson" })
  ).coach;
  const cody = (
    await coachOf(w, must, "ri-cody", MUST_TEAM, "head", { firstName: "Cody", lastName: "Rowe" })
  ).coach;
  const priya = await w.signIn("ri-priya", {
    profile: { firstName: "Priya", lastName: "Natarajan", phone: "+15125550231" },
  });
  await addOfficeRole(hal, priya, "registrar");
  await enrollMfa(priya);
  const tom = await w.signIn("ri-tom", {
    profile: { firstName: "Tom", lastName: "Becker", phone: "+15125550232" },
  });
  await addOfficeRole(hal, tom, "treasurer");
  await enrollMfa(tom);
  const carla = await w.signIn("ri-carla");
  await makeLeagueAdmin(w, carla, hal.org.leagueId);
  await enrollMfa(carla);
  const olga = await w.signIn("ri-olga");
  return {
    hal,
    must,
    sa,
    wim: {
      ...wim,
      seasonId: wimPage.id,
      division: wimDivision,
      team: wimTeam,
      orgId: sa.org.orgId,
    },
    alice,
    bob,
    dana: must.admin,
    pia: sa.admin,
    c1,
    c4,
    c2,
    c3,
    m1,
    c1Wim,
    luis,
    ray,
    cody,
    priya,
    tom,
    carla,
    olga,
  };
}
type X = Awaited<ReturnType<typeof world>>;

const urlsOf = (x: X) => ({
  halRoster: divisionRosterUrl(x.hal.org.orgId, x.hal.seasonId, x.hal.division[D34] as string),
  mustRoster: divisionRosterUrl(
    x.must.org.orgId,
    x.must.seasonId,
    x.must.division["5th"] as string,
  ),
  wimRoster: divisionRosterUrl(x.wim.orgId, x.wim.seasonId, x.wim.division),
});

const names = (r: { players: { child: { firstName: string } }[] }) =>
  r.players.map((p) => p.child.firstName).sort();

describe("[SC-005, FR-014] each org's admin reads its own rosters and no one else's", () => {
  it("hal, dana and pia each read exactly their own org's players, teams and counts", async () => {
    const x = await world();
    const hal = await divisionRoster(
      x.hal.admin,
      x.hal.org.orgId,
      x.hal.seasonId,
      x.hal.division[D34] as string,
    );
    expect(names(hal)).toEqual(["Cfour", "Cone"]);
    expect(hal.teams.map((t) => t.name)).toEqual([GOLD, NAVY]);
    expect(hal.orgName).toBe(x.hal.org.orgName);
    const five = await divisionRoster(
      x.hal.admin,
      x.hal.org.orgId,
      x.hal.seasonId,
      x.hal.division["5th"] as string,
    );
    expect(names(five)).toEqual(["Cthree"]);
    const must = await divisionRoster(
      x.dana,
      x.must.org.orgId,
      x.must.seasonId,
      x.must.division["5th"] as string,
    );
    expect(names(must)).toEqual(["Mone"]);
    expect(must.teams.map((t) => t.name)).toEqual([MUST_TEAM]);
    const wim = await divisionRoster(x.pia, x.wim.orgId, x.wim.seasonId, x.wim.division);
    expect(names(wim)).toEqual(["Cone"]);
    expect(wim.teams.map((t) => t.name)).toEqual([WIM_TEAM]);
  });

  it("another org's admin: 404 with the org's id in the path, 410 with their own org id and foreign season, division, team or registration ids; nothing is written", async () => {
    const x = await world();
    const u = urlsOf(x);
    const navy = x.hal.team[NAVY] as string;
    const gold = x.hal.team[GOLD] as string;
    const c4v = await versionOf(x.hal.admin, x.hal.org.orgId, x.hal.seasonId, x.c4.registrationId);
    for (const who of [x.dana, x.pia]) {
      // the Chargers' org id: no permission there
      expectError(await who.get(u.halRoster), 404, "not_found");
      expectError(
        await who.post(teamPlayersUrl(x.hal.org.orgId, x.hal.seasonId, navy), {
          items: [{ registrationId: x.c4.registrationId, expectedVersion: c4v }],
        }),
        404,
        "not_found",
      );
      expectError(
        await who.post(registrationTeamUrl(x.hal.org.orgId, x.hal.seasonId, x.c4.registrationId), {
          expectedVersion: c4v,
          teamId: navy,
        }),
        404,
        "not_found",
      );
    }
    // their own org id with the Chargers' ids: 410, the existence of the ids is not confirmed or denied beyond 'gone'
    for (const [who, own] of [
      [x.dana, x.must],
      [x.pia, { org: x.sa.org, seasonId: x.wim.seasonId }],
    ] as const) {
      const o = own.org.orgId;
      expectError(
        await who.get(divisionRosterUrl(o, own.seasonId, x.hal.division[D34] as string)),
        410,
        "gone",
      );
      expectError(
        await who.get(divisionRosterUrl(o, x.hal.seasonId, x.hal.division[D34] as string)),
        410,
        "gone",
      );
      expectError(
        await who.post(teamPlayersUrl(o, x.hal.seasonId, navy), {
          items: [{ registrationId: x.c4.registrationId, expectedVersion: c4v }],
        }),
        410,
        "gone",
      );
      expectError(
        await who.post(registrationTeamUrl(o, x.hal.seasonId, x.c4.registrationId), {
          expectedVersion: c4v,
          teamId: navy,
        }),
        410,
        "gone",
      );
      expectError(
        await who.post(registrationTeamUrl(o, own.seasonId, x.c4.registrationId), {
          expectedVersion: c4v,
          teamId: null,
        }),
        410,
        "gone",
      );
    }
    // hal with the Mustangs' and Wimberley's ids under his own org id
    expectError(
      await x.hal.admin.get(u.mustRoster.replace(x.must.org.orgId, x.hal.org.orgId)),
      410,
      "gone",
    );
    expectError(
      await x.hal.admin.post(
        registrationTeamUrl(x.hal.org.orgId, x.hal.seasonId, x.m1.registrationId),
        { expectedVersion: 2, teamId: null },
      ),
      410,
      "gone",
    );
    expectError(
      await x.hal.admin.post(registrationTeamUrl(x.hal.org.orgId, x.hal.seasonId, x.c1Wim), {
        expectedVersion: 2,
        teamId: null,
      }),
      410,
      "gone",
    );
    expectError(
      await x.hal.admin.post(
        teamPlayersUrl(x.hal.org.orgId, x.hal.seasonId, x.must.team[MUST_TEAM] as string),
        { items: [{ registrationId: x.c4.registrationId, expectedVersion: c4v }] },
      ),
      410,
      "gone",
    );
    expectError(
      await x.hal.admin.post(teamPlayersUrl(x.hal.org.orgId, x.hal.seasonId, x.wim.team), {
        items: [{ registrationId: x.c4.registrationId, expectedVersion: c4v }],
      }),
      410,
      "gone",
    );
    // nothing moved anywhere
    expect(await currentTeamIdOf(w, x.c4.registrationId)).toBe(gold);
    expect(await currentTeamIdOf(w, x.m1.registrationId)).toBe(x.must.team[MUST_TEAM]);
    expect(await currentTeamIdOf(w, x.c1Wim)).toBe(x.wim.team);
  });

  it("a save that mixes in another org's registration is refused whole (the Chargers' admin cannot reach Wimberley's child through his own team)", async () => {
    const x = await world();
    const navy = x.hal.team[NAVY] as string;
    const roster = await divisionRoster(
      x.hal.admin,
      x.hal.org.orgId,
      x.hal.seasonId,
      x.hal.division[D34] as string,
    );
    const c4 = roster.players.find((p) => p.registrationId === x.c4.registrationId);
    const res = await addPlayers(x.hal.admin, x.hal.org.orgId, x.hal.seasonId, navy, [
      { registrationId: x.c4.registrationId, expectedVersion: c4?.version as number },
      { registrationId: x.c1Wim, expectedVersion: 2 },
    ]);
    expectError(res, 410, "gone");
    expect(await currentTeamIdOf(w, x.c4.registrationId)).toBe(x.hal.team[GOLD]);
    expect(await currentTeamIdOf(w, x.c1Wim)).toBe(x.wim.team);
  });
});

describe("[FR-010, SC-005] roster reads and writes are 404 for everyone who is not an org admin", () => {
  it("registrar, treasurer, both coaches, a league admin, both guardians of C1 and a stranger: 404 on the division roster, Add players and Team choice; the roster is unchanged", async () => {
    const x = await world();
    const navy = x.hal.team[NAVY] as string;
    const o = x.hal.org.orgId;
    const s = x.hal.seasonId;
    const v = await versionOf(x.hal.admin, o, s, x.c4.registrationId);
    const before = await divisionRoster(x.hal.admin, o, s, x.hal.division[D34] as string);
    const personas: [string, Actor][] = [
      ["registrar", x.priya],
      ["treasurer", x.tom],
      ["head coach of Navy", x.luis],
      ["head coach of Gold", x.ray],
      ["coach of another org", x.cody],
      ["league admin", x.carla],
      ["guardian alice", x.alice],
      ["guardian bob", x.bob],
      ["stranger", x.olga],
    ];
    for (const [label, who] of personas) {
      const read = await rosterRaw(who, o, s, x.hal.division[D34] as string);
      expect(read.status, `${label} reads the roster: ${JSON.stringify(read.body)}`).toBe(404);
      expectError(read, 404, "not_found");
      expectError(
        await who.post(teamPlayersUrl(o, s, navy), {
          items: [{ registrationId: x.c4.registrationId, expectedVersion: v }],
        }),
        404,
        "not_found",
      );
      expectError(
        await who.post(registrationTeamUrl(o, s, x.c4.registrationId), {
          expectedVersion: v,
          teamId: navy,
        }),
        404,
        "not_found",
      );
      // and the 'No team' take-off
      expectError(
        await who.post(registrationTeamUrl(o, s, x.c1.registrationId), {
          expectedVersion: 2,
          teamId: null,
        }),
        404,
        "not_found",
      );
    }
    const after = await divisionRoster(x.hal.admin, o, s, x.hal.division[D34] as string);
    expect(after).toEqual(before);
  });

  it("the registrar and the treasurer see the season page with playerCount and noTeamCount null; the admin sees numbers", async () => {
    const x = await world();
    const url = `/v1/admin/orgs/${x.hal.org.orgId}/seasons/${x.hal.seasonId}`;
    type Page = {
      divisions: {
        name: string;
        noTeamCount: number | null;
        teams: { name: string; playerCount: number | null }[];
      }[];
    };
    for (const who of [x.priya, x.tom]) {
      const res = await who.get<Page>(url);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const teams = res.body.divisions.flatMap((d) => d.teams);
      expect(teams.length).toBeGreaterThan(0);
      for (const d of res.body.divisions) expect(d.noTeamCount, d.name).toBeNull();
      for (const t of teams) expect(t.playerCount, t.name).toBeNull();
      expect(textOf(res)).not.toMatch(/Cone|Cfour|Ctwo|Cthree|Alpha/);
    }
    const admin = (await x.hal.admin.get<Page>(url)).body;
    expect(admin.divisions.find((d) => d.name === D34)?.noTeamCount).toBe(0);
    expect(admin.divisions.flatMap((d) => d.teams).find((t) => t.name === NAVY)?.playerCount).toBe(
      1,
    );
  });
});

describe("[FR-012, SC-005] a coach sees their own team's four columns and nothing of any other org or team", () => {
  it("Luis reads Navy: C1 as four keys; Ray reads Gold: C4; Cody reads the Mustangs' team: M1; each is 404 for every other team in every org", async () => {
    const x = await world();
    const team = (a: Actor, id: string) =>
      a.get<{ roster: { players: Record<string, unknown>[] } | null }>(`/v1/teams/${id}`);
    const navy = x.hal.team[NAVY] as string;
    const gold = x.hal.team[GOLD] as string;
    const mine: [Actor, string, string][] = [
      [x.luis, navy, "Cone"],
      [x.ray, gold, "Cfour"],
      [x.cody, x.must.team[MUST_TEAM] as string, "Mone"],
    ];
    for (const [who, id, first] of mine) {
      const res = await team(who, id);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const players = res.body.roster?.players ?? [];
      expect(players.map((p) => p.firstName)).toEqual([first]);
      for (const p of players)
        expect(Object.keys(p).sort()).toEqual(["ageOnAsOf", "firstName", "grade", "lastName"]);
      const text = textOf(res);
      for (const other of ["Cone", "Cfour", "Ctwo", "Cthree", "Mone"].filter((n) => n !== first))
        expect(text).not.toContain(other);
      expect(text).not.toContain(WIM_TEAM);
      for (const g of [x.alice, x.bob, x.dana]) {
        expect(text).not.toContain(g.email);
        expect(text).not.toContain(g.phone);
      }
      expect(text).not.toMatch(/outsideRange|Outside range|dateOfBirth|registeredAt|noTeam/i);
    }
    const all = [navy, gold, x.must.team[MUST_TEAM] as string, x.wim.team];
    for (const [who, id] of mine)
      for (const other of all.filter((t) => t !== id))
        expectError(await team(who, other), 404, "not_found");
  });
});

describe("[FR-013, Principle V] guardians see only their own children's teams", () => {
  it("alice: Navy at the Chargers with Luis, Wimberley's team with no staff; bob (C1 only) the same two rows and 404 for C4; dana sees C3 on no team; nobody crosses", async () => {
    const x = await world();
    const rows = await childRegistrations(x.alice, x.c1.childId);
    const raw = (
      await x.alice.get<{
        items: {
          orgName: string;
          team: { name: string; staffGroups: { people: { firstName: string }[] }[] } | null;
        }[];
      }>(`/v1/children/${x.c1.childId}/registrations`)
    ).body.items;
    const teamOfOrg = (name: string) => raw.find((r) => r.orgName === name)?.team;
    expect(rows.map((r) => r.orgName).sort()).toEqual([x.hal.org.orgName, x.sa.org.orgName].sort());
    expect(teamOfOrg(x.hal.org.orgName)?.name).toBe(NAVY);
    expect(teamOfOrg(x.hal.org.orgName)?.staffGroups[0]?.people.map((p) => p.firstName)).toEqual([
      "Luis",
    ]);
    expect(teamOfOrg(x.sa.org.orgName)).toEqual({ name: WIM_TEAM, staffGroups: [] });
    // each team's coaches are its own: no Ray at Navy, no Chargers coach on Wimberley's row
    expect(JSON.stringify(raw)).not.toContain("Dawson");
    expect(JSON.stringify(raw)).not.toContain(GOLD);
    expect((await childRegistrations(x.bob, x.c1.childId)).length).toBe(2);
    expectError(await x.bob.get(`/v1/children/${x.c4.childId}/registrations`), 404, "not_found");
    const c3 = (
      await x.dana.get<{ items: { team: unknown }[] }>(`/v1/children/${x.c3.childId}/registrations`)
    ).body.items;
    expect(c3.map((i) => i.team)).toEqual([null]);
    expectError(await x.dana.get(`/v1/children/${x.c1.childId}/registrations`), 404, "not_found");
    for (const who of [x.luis, x.ray, x.cody, x.hal.admin, x.priya, x.tom, x.carla, x.olga, x.pia])
      expectError(await who.get(`/v1/children/${x.c1.childId}/registrations`), 404, "not_found");
    // the guardian of C1 has no route to a roster, and none to the team's coaches' contacts
    expectError(await x.alice.get(urlsOf(x).halRoster), 404, "not_found");
  });
});

describe("[SC-005] no team name, roster or child of another org appears in anything a persona reads", () => {
  it("scans each persona's reachable reads for the other orgs' team names and children", async () => {
    const x = await world();
    const reads = (o: string, s: string, d: string) => [
      `/v1/admin/orgs/${o}`,
      `/v1/admin/orgs/${o}/seasons/${s}`,
      `/v1/admin/orgs/${o}/seasons/${s}/registrations`,
      `/v1/admin/orgs/${o}/seasons/${s}/divisions/${d}/roster`,
      `/v1/admin/orgs/${o}/activity`,
    ];
    const common = ["/v1/me", "/v1/teams", "/v1/notices", "/v1/children"];
    const personas: { who: Actor; urls: string[]; banned: string[] }[] = [
      {
        who: x.hal.admin,
        urls: [...common, ...reads(x.hal.org.orgId, x.hal.seasonId, x.hal.division[D34] as string)],
        banned: [MUST_TEAM, WIM_TEAM, "Mone"],
      },
      {
        who: x.dana,
        urls: [
          ...common,
          ...reads(x.must.org.orgId, x.must.seasonId, x.must.division["5th"] as string),
        ],
        banned: [NAVY, GOLD, WIM_TEAM, "Cone", "Cfour", "Ctwo"],
      },
      {
        who: x.pia,
        urls: [...common, ...reads(x.wim.orgId, x.wim.seasonId, x.wim.division)],
        banned: [NAVY, GOLD, MUST_TEAM, "Cfour", "Ctwo", "Cthree", "Mone"],
      },
      {
        who: x.luis,
        urls: common,
        banned: [GOLD, MUST_TEAM, WIM_TEAM, "Cfour", "Ctwo", "Cthree", "Mone"],
      },
      {
        who: x.cody,
        urls: common,
        banned: [NAVY, GOLD, WIM_TEAM, "Cone", "Cfour", "Ctwo", "Cthree"],
      },
      { who: x.alice, urls: common, banned: [MUST_TEAM, "Cthree", "Mone"] },
      {
        who: x.priya,
        urls: [`/v1/admin/orgs/${x.hal.org.orgId}/seasons/${x.hal.seasonId}`, ...common],
        banned: [MUST_TEAM, WIM_TEAM, "Cone", "Cfour", "Ctwo", "Cthree", "Mone"],
      },
      {
        who: x.carla,
        urls: [...common, `/v1/admin/leagues/${x.hal.org.leagueId}`],
        banned: [NAVY, GOLD, MUST_TEAM, WIM_TEAM, "Cone", "Cfour", "Ctwo", "Cthree", "Mone"],
      },
      {
        who: x.olga,
        urls: common,
        banned: [NAVY, GOLD, MUST_TEAM, WIM_TEAM, "Cone", "Cfour", "Ctwo", "Cthree", "Mone"],
      },
    ];
    for (const p of personas)
      for (const url of p.urls) {
        const res = await p.who.get(url);
        if (res.status !== 200) continue; // a refused read shows nothing
        const text = textOf(res);
        for (const b of p.banned)
          expect(text, `${p.who.label} GET ${url} must not contain ${b}`).not.toContain(b);
      }
  }, 60_000);
});

describe("[T053] an org moved between leagues keeps its rosters", () => {
  it("rosters and team spots are unchanged after ops.set_org_league", async () => {
    const rw = await rosterWorld(w, "ri-league", { teams: [NAVY] });
    const alice = await w.signIn("ri-league-alice");
    const kid = await enrol(w, rw, alice, {
      first: "Lone",
      last: "Mover",
      grade: "3",
      division: D34,
    });
    await putOn(rw, kid.registrationId, NAVY);
    const url = divisionRosterUrl(rw.org.orgId, rw.seasonId, rw.division[D34] as string);
    const before = (await rw.admin.get(url)).body;
    const spots = await spotsOf(w, kid.registrationId);
    const to = await createLeague(w);
    await setOrgLeague(w, rw.org.orgId, rw.org.leagueId, to.id);
    const after = await rw.admin.get(url);
    expect(after.status, textOf(after)).toBe(200);
    expect(after.body).toEqual(before);
    expect(await currentTeamIdOf(w, kid.registrationId)).toBe(rw.team[NAVY]);
    expect(await spotsOf(w, kid.registrationId)).toEqual(spots);
  });
});
