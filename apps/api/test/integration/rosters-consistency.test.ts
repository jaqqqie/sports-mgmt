// areas: rosters, registration, teams
/**
 * [US5-AS1..AS6, FR-006, FR-007, FR-008, FR-009, FR-017, SC-006] Rosters stay consistent. Withdrawing, removing and moving a registration to another division
 * end its team spot in the same change, with 009's single audit entry and single notice (no second entry, no roster notice, FR-017); a team with players
 * cannot move, be archived or be deleted (409 team_has_players with the count); an archived season takes no roster change; a re-registration starts on no team.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { regDetail, registerOk, registrationUrl } from "./_registration-util.js";
import {
  addPlayers,
  allNotices,
  childActivity,
  currentTeamIdOf,
  D34,
  divisionRoster,
  enrol,
  errorOf,
  GOLD,
  NAVY,
  putOn,
  rosterNotices,
  rosterWorld,
  seasonAudit,
  setTeam,
  spotsOf,
  teamAudit,
  teamUrl,
  versionOf,
  WHITE,
} from "./_roster-util.js";
import { addTeam, coachUser, expectError, seasonDetail, teamIdOf } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

/** Ella Brooks (grade 2, 3rd-4th, with two guardians) and Ava Nguyen (one guardian), both on Navy; Luis is Navy's head coach. */
async function world(tag: string) {
  const rw = await rosterWorld(w, tag);
  const priya = await w.signIn(`${tag}-priya`);
  const sam = await w.signIn(`${tag}-sam`);
  const ella = await enrol(w, rw, priya, {
    first: "Ella",
    last: "Brooks",
    grade: "2",
    division: D34,
    age: 8,
  });
  await w.addGuardian(ella.childId, priya, sam);
  const ava = await enrol(w, rw, priya, {
    first: "Ava",
    last: "Nguyen",
    grade: "4",
    division: D34,
  });
  await putOn(rw, ella.registrationId, NAVY);
  await putOn(rw, ava.registrationId, NAVY);
  const luis = await coachUser(w, rw.admin, rw, rw.team[NAVY] as string, "head", `${tag}-luis`, {
    firstName: "Luis",
    lastName: "Ortega",
  });
  return {
    rw,
    o: rw.org.orgId,
    s: rw.seasonId,
    priya,
    sam,
    ella,
    ava,
    luis,
    navy: rw.team[NAVY] as string,
  };
}
type World10 = Awaited<ReturnType<typeof world>>;

const roster = (x: World10) => divisionRoster(x.rw.admin, x.o, x.s, x.rw.division[D34] as string);
const kinds = async (g: World10["priya"], prefix: string) =>
  (await allNotices(g)).filter((n) => n.kind.startsWith(prefix));

describe("[FR-006, FR-017, US5-AS1] withdrawing or removing takes the child off the team in the same change", () => {
  it("a guardian's withdrawal: off the roster at once, the spot ended, 009's one entry (naming the team left) and 009's one notice, nothing else", async () => {
    const x = await world("rc-withdraw");
    const entries = (await seasonAudit(w, x.s)).length; // immediately before the action under test
    const teamEntries = (await teamAudit(w, x.s)).length;
    const roster0 = (await rosterNotices(x.sam)).length;
    const res = await x.priya.post(
      `/v1/children/${x.ella.childId}/registrations/${x.ella.registrationId}/withdraw`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    const r = await roster(x);
    expect(r.players.map((p) => p.child.firstName)).toEqual(["Ava"]);
    expect(r.teams.find((t) => t.id === x.navy)?.playerCount).toBe(1);
    expect(await currentTeamIdOf(w, x.ella.registrationId)).toBeNull();
    expect((await spotsOf(w, x.ella.registrationId)).map((p) => p.end_reason)).toEqual([
      "registration_ended",
    ]);
    // one new entry, and it is 009's
    const added = (await seasonAudit(w, x.s)).slice(entries);
    expect(added.map((e) => e.action)).toEqual(["registration.withdrawn"]);
    expect(added[0]?.before).toMatchObject({ teamId: x.navy, teamName: NAVY });
    expect((await teamAudit(w, x.s)).length).toBe(teamEntries);
    // Sam hears of the withdrawal (009) and of no roster change (FR-017)
    expect((await kinds(x.sam, "registration_withdrawn")).length).toBe(1);
    expect((await rosterNotices(x.sam)).length).toBe(roster0);
  });

  it("an admin's removal: the same, with 009's registration_removed to every guardian", async () => {
    const x = await world("rc-remove");
    const entries = (await seasonAudit(w, x.s)).length;
    const roster0 = [(await rosterNotices(x.priya)).length, (await rosterNotices(x.sam)).length];
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ella.registrationId);
    const res = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, x.ella.registrationId)}/remove`,
      { expectedVersion: v },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect((await roster(x)).players.map((p) => p.child.firstName)).toEqual(["Ava"]);
    const added = (await seasonAudit(w, x.s)).slice(entries);
    expect(added.map((e) => e.action)).toEqual(["registration.removed"]);
    expect(added[0]?.before).toMatchObject({ teamId: x.navy, teamName: NAVY });
    for (const g of [x.priya, x.sam])
      expect((await kinds(g, "registration_removed")).length).toBe(1);
    expect([(await rosterNotices(x.priya)).length, (await rosterNotices(x.sam)).length]).toEqual(
      roster0,
    );
    expect((await spotsOf(w, x.ella.registrationId)).map((p) => p.end_reason)).toEqual([
      "registration_ended",
    ]);
  });

  it("009's payloads are unchanged for a child on no team: the entry's before holds no team keys", async () => {
    const x = await world("rc-noteam");
    const lone = await enrol(w, x.rw, x.priya, {
      first: "Zoe",
      last: "Martinez",
      grade: "3",
      division: D34,
    });
    const res = await x.priya.post(
      `/v1/children/${lone.childId}/registrations/${lone.registrationId}/withdraw`,
    );
    expect(res.status).toBe(204);
    const entry = (await seasonAudit(w, x.s, "registration.withdrawn")).find(
      (e) => e.child_id === lone.childId,
    );
    expect(entry).toBeDefined();
    expect(Object.keys(entry?.before ?? {})).not.toContain("teamId");
    expect(Object.keys(entry?.before ?? {})).not.toContain("teamName");
    expect(await spotsOf(w, lone.registrationId)).toEqual([]);
  });

  it("[FR-009] an archived season still lets the org remove a registration, and that ends the spot", async () => {
    const x = await world("rc-archived-remove");
    const page = await seasonDetail(x.rw.admin, x.o, x.s);
    expect(
      (
        await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
          expectedVersion: page.version,
        })
      ).status,
    ).toBe(200);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ella.registrationId);
    expect(
      (
        await x.rw.admin.post(`${registrationUrl(x.o, x.s, x.ella.registrationId)}/remove`, {
          expectedVersion: v,
        })
      ).status,
    ).toBe(204);
    expect(await currentTeamIdOf(w, x.ella.registrationId)).toBeNull();
    expect((await spotsOf(w, x.ella.registrationId)).map((p) => p.end_reason)).toEqual([
      "registration_ended",
    ]);
  });
});

describe("[FR-007, FR-017, US5-AS2] a division move ends the spot with one entry and one notice", () => {
  it("Ella moves from 3rd-4th to K-2nd: no team, one 'moved' entry naming Navy, one registration_moved notice per guardian with fromTeamName, no roster notice", async () => {
    const x = await world("rc-move");
    const entries = (await seasonAudit(w, x.s)).length;
    const roster0 = (await rosterNotices(x.sam)).length;
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ella.registrationId);
    const res = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, x.ella.registrationId)}/division`,
      {
        expectedVersion: v,
        divisionId: x.rw.division["K-2nd"],
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await currentTeamIdOf(w, x.ella.registrationId)).toBeNull();
    expect((await spotsOf(w, x.ella.registrationId)).map((p) => p.end_reason)).toEqual([
      "division_changed",
    ]);
    const added = (await seasonAudit(w, x.s)).slice(entries);
    expect(added.map((e) => e.action)).toEqual(["registration.moved"]);
    expect(added[0]?.before).toMatchObject({ teamId: x.navy, teamName: NAVY });
    for (const g of [x.priya, x.sam]) {
      const moved = (await kinds(g, "registration_moved")).map((n) => n.params);
      expect(moved).toHaveLength(1);
      expect(moved[0]).toMatchObject({ childFirstName: "Ella", fromTeamName: NAVY });
    }
    expect((await rosterNotices(x.sam)).length).toBe(roster0);
    // [T049] the child's activity line names the team she left; the org's activity does not
    for (const g of [x.priya, x.sam]) {
      const line = (await childActivity(g, x.ella.childId)).find(
        (e) => e.action === "registration.moved",
      );
      expect(line?.registration).toMatchObject({ teamName: null, fromTeamName: NAVY });
    }
    // she shows with no team in K-2nd; 3rd-4th lost her
    const k = await divisionRoster(x.rw.admin, x.o, x.s, x.rw.division["K-2nd"] as string);
    expect(k.players.map((p) => [p.child.firstName, p.teamId])).toEqual([["Ella", null]]);
    expect(k.noTeamCount).toBe(1);
    expect((await roster(x)).teams.find((t) => t.id === x.navy)?.playerCount).toBe(1);
    const detail = (
      await x.rw.admin.get<{ team: unknown }>(registrationUrl(x.o, x.s, x.ella.registrationId))
    ).body;
    expect(detail.team).toBeNull();
  });

  it("a child on no team: the same move has no fromTeamName in its notice and no team keys in its entry (009 as before)", async () => {
    const x = await world("rc-move-noteam");
    const lone = await enrol(w, x.rw, x.priya, {
      first: "Zoe",
      last: "Martinez",
      grade: "3",
      division: D34,
    });
    const res = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, lone.registrationId)}/division`,
      {
        expectedVersion: 1,
        divisionId: x.rw.division["5th"],
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const moved = (await kinds(x.priya, "registration_moved")).filter(
      (n) => n.childId === lone.childId,
    );
    expect(moved).toHaveLength(1);
    expect(Object.keys(moved[0]?.params ?? {})).not.toContain("fromTeamName");
    const entry = (await seasonAudit(w, x.s, "registration.moved")).find(
      (e) => e.child_id === lone.childId,
    );
    expect(Object.keys(entry?.before ?? {})).not.toContain("teamName");
    expect(await spotsOf(w, lone.registrationId)).toEqual([]);
  });

  it("placing a registration that Needs a division: no team involved, 009's placed notice, no fromTeamName", async () => {
    const x = await world("rc-place");
    const m = await enrol(w, x.rw, x.priya, {
      first: "Mateo",
      last: "Cruz",
      grade: "3",
      division: null,
    });
    const res = await x.rw.admin.post(`${registrationUrl(x.o, x.s, m.registrationId)}/division`, {
      expectedVersion: 1,
      divisionId: x.rw.division[D34],
    });
    expect(res.status).toBe(200);
    expect((await regDetail(x.rw.admin, x.o, x.s, m.registrationId)).division?.name).toBe(D34);
    const placed = (await kinds(x.priya, "registration_placed")).filter(
      (n) => n.childId === m.childId,
    );
    expect(placed).toHaveLength(1);
    expect(Object.keys(placed[0]?.params ?? {})).not.toContain("fromTeamName");
  });
});

describe("[FR-008, US5-AS3, US5-AS4] a team with players cannot move, be archived or be deleted", () => {
  it("Navy (2 players, a coach): move, archive and delete are 409 team_has_players with playerCount 2; nothing changes", async () => {
    const x = await world("rc-has");
    const t = teamUrl(x.o, x.s, x.navy);
    const version = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
      .flatMap((d) => d.teams)
      .find((tm) => tm.id === x.navy)?.version;
    const attempts = [
      await x.rw.admin.patch(t, { divisionId: x.rw.division["5th"], expectedVersion: version }),
      await x.rw.admin.post(`${t}/archive`, { expectedVersion: version }),
      await x.rw.admin.post(`${t}/delete`, { expectedVersion: version }), // before the staff check: Luis coaches Navy
    ];
    for (const res of attempts) {
      expectError(res, 409, "team_has_players");
      expect(errorOf(res).playerCount).toBe(2);
      expect(errorOf(res).message).toBe("Take this team's players off it first.");
    }
    const after = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
      .flatMap((d) => d.teams)
      .find((tm) => tm.id === x.navy);
    expect(after?.archived).toBeNull();
    expect(after?.divisionId).toBe(x.rw.division[D34]);
    expect((await roster(x)).teams.find((tm) => tm.id === x.navy)?.playerCount).toBe(2);
  });

  it("the count follows the roster: one player left says 1", async () => {
    const x = await world("rc-count");
    await putOn(x.rw, x.ava.registrationId, null);
    const version = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
      .flatMap((d) => d.teams)
      .find((tm) => tm.id === x.navy)?.version;
    const res = await x.rw.admin.post(`${teamUrl(x.o, x.s, x.navy)}/archive`, {
      expectedVersion: version,
    });
    expectError(res, 409, "team_has_players");
    expect(errorOf(res).playerCount).toBe(1);
  });

  it("a rename is still fine with players on the team (only a division move is refused)", async () => {
    const x = await world("rc-rename");
    const version = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
      .flatMap((d) => d.teams)
      .find((tm) => tm.id === x.navy)?.version;
    const res = await x.rw.admin.patch(teamUrl(x.o, x.s, x.navy), {
      name: "3rd–4th Navy Blue",
      expectedVersion: version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await roster(x)).teams.find((tm) => tm.id === x.navy)?.name).toBe("3rd–4th Navy Blue");
  });

  it("[US5-AS4] a team with no players: 005's move, archive and delete work as before", async () => {
    const x = await world("rc-empty");
    await addTeam(x.rw.admin, x.o, x.s, x.rw.division[D34] as string, { name: "Empty A" });
    await addTeam(x.rw.admin, x.o, x.s, x.rw.division[D34] as string, { name: "Empty B" });
    const p = await addTeam(x.rw.admin, x.o, x.s, x.rw.division[D34] as string, {
      name: "Empty C",
    });
    const a = teamIdOf(p, "Empty A");
    const b = teamIdOf(p, "Empty B");
    const c = teamIdOf(p, "Empty C");
    expect(
      (
        await x.rw.admin.patch(teamUrl(x.o, x.s, a), {
          divisionId: x.rw.division["5th"],
          expectedVersion: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (await x.rw.admin.post(`${teamUrl(x.o, x.s, b)}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
    expect(
      (await x.rw.admin.post(`${teamUrl(x.o, x.s, c)}/delete`, { expectedVersion: 1 })).status,
    ).toBeLessThan(300);
  });

  it("take the players off, then the same move works (the refusal's own advice)", async () => {
    const x = await world("rc-advice");
    const gold = x.rw.team[GOLD] as string;
    await putOn(x.rw, x.ava.registrationId, GOLD);
    const tUrl = teamUrl(x.o, x.s, gold);
    const get = async () =>
      (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
        .flatMap((d) => d.teams)
        .find((tm) => tm.id === gold);
    expectError(
      await x.rw.admin.patch(tUrl, {
        divisionId: x.rw.division["5th"],
        expectedVersion: (await get())?.version,
      }),
      409,
      "team_has_players",
    );
    await putOn(x.rw, x.ava.registrationId, null);
    const ok = await x.rw.admin.patch(tUrl, {
      divisionId: x.rw.division["5th"],
      expectedVersion: (await get())?.version,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await get())?.divisionId).toBe(x.rw.division["5th"]);
  });

  it("a withdrawn child no longer counts: a team whose last player withdrew can be archived once its coach has left", async () => {
    const x = await world("rc-withdrawn-count");
    const white = x.rw.team[WHITE] as string;
    const kid = await enrol(w, x.rw, x.priya, {
      first: "Owen",
      last: "Hart",
      grade: "3",
      division: D34,
    });
    await putOn(x.rw, kid.registrationId, WHITE);
    expectError(
      await x.rw.admin.post(`${teamUrl(x.o, x.s, white)}/archive`, { expectedVersion: 1 }),
      409,
      "team_has_players",
    );
    expect(
      (
        await x.priya.post(
          `/v1/children/${kid.childId}/registrations/${kid.registrationId}/withdraw`,
        )
      ).status,
    ).toBe(204);
    expect(
      (await x.rw.admin.post(`${teamUrl(x.o, x.s, white)}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
  });
});

describe("[FR-009, US5-AS5] an archived season accepts no roster change, and its rosters stay readable", () => {
  it("Team choice and Add players are 409 season_archived; the division roster is 200, read-only", async () => {
    const x = await world("rc-archived");
    const gold = x.rw.team[GOLD] as string;
    const page = await seasonDetail(x.rw.admin, x.o, x.s);
    expect(
      (
        await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
          expectedVersion: page.version,
        })
      ).status,
    ).toBe(200);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ella.registrationId);
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.ella.registrationId, v, gold),
      409,
      "season_archived",
    );
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.ella.registrationId, v, null),
      409,
      "season_archived",
    );
    expectError(
      await addPlayers(x.rw.admin, x.o, x.s, gold, [
        { registrationId: x.ella.registrationId, expectedVersion: v },
      ]),
      409,
      "season_archived",
    );
    const r = await roster(x);
    expect(r.season.archived).toBe(true);
    expect(r.can.manage).toBe(false);
    expect(r.players.map((p) => p.child.firstName).sort()).toEqual(["Ava", "Ella"]);
    expect(await currentTeamIdOf(w, x.ella.registrationId)).toBe(x.navy);
  });
});

describe("[FR-018 of 009, US5-AS6] a registration made again after a withdrawal starts on no team", () => {
  it("the new registration has no team and no spot; the old one's spot is ended; the roster lists the new row with teamId null", async () => {
    const x = await world("rc-again");
    expect(
      (
        await x.priya.post(
          `/v1/children/${x.ava.childId}/registrations/${x.ava.registrationId}/withdraw`,
        )
      ).status,
    ).toBe(204);
    const again = await registerOk(x.priya, x.rw.code, x.ava.childId, {
      grade: "4",
      divisionId: x.rw.division[D34] as string,
    });
    expect(again).not.toBe(x.ava.registrationId);
    expect(await currentTeamIdOf(w, again)).toBeNull();
    expect(await spotsOf(w, again)).toEqual([]);
    const r = await roster(x);
    const row = r.players.find((p) => p.registrationId === again);
    expect(row).toMatchObject({ teamId: null, child: { firstName: "Ava" } });
    expect(r.players.some((p) => p.registrationId === x.ava.registrationId)).toBe(false);
    expect((await spotsOf(w, x.ava.registrationId)).map((p) => p.end_reason)).toEqual([
      "registration_ended",
    ]);
    // and the guardian's row for the new registration shows no team
    const items = (
      await x.priya.get<{ items: { id: string; team: unknown }[] }>(
        `/v1/children/${x.ava.childId}/registrations`,
      )
    ).body.items;
    expect(items.map((i) => [i.id, i.team])).toEqual([[again, null]]);
  });
});
