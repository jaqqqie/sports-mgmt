// areas: rosters, registration, teams
/**
 * [US1-AS1..7, US2-AS1..6, FR-001..FR-004, FR-009, FR-011, SC-004] The org admin builds rosters: the division roster read, Add players (all or nothing),
 * the one-registration Team choice, counts, the version-first order (analysis F1) and what each change writes.
 *
 * Two kinds of world, both on 009's `regWorld` (relative dates):
 *  - `example`, built once: the spec's 38 registrations (SC-004), read-only in every test;
 *  - `small(tag)`: a handful of children, for the tests that write.
 *
 * Contract: specs/010-rosters/contracts/api.md; data-model §3.2 (the commands' order of checks).
 */
import { CoachRosterPlayer } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { dobForAge, regDetail, registrationUrl, regList } from "./_registration-util.js";
import {
  addPlayers,
  addPlayersOk,
  currentItems,
  currentTeamIdOf,
  D34,
  divisionRoster,
  enrol,
  errorOf,
  GOLD,
  NAVY,
  putOn,
  type RosterWorld,
  rosterNotices,
  rosterWorld,
  seasonAudit,
  setTeam,
  setTeamOk,
  spotsOf,
  teamAudit,
  teamPlayersUrl,
  versionOf,
  WHITE,
} from "./_roster-util.js";
import {
  addCoAdminWithMfa,
  coachUser,
  conflictBody,
  createSeason,
  expectError,
  seasonDetail,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The spec's example (SC-004): 38 registrations.
//   3rd-4th (14): Navy 5 (Ella Brooks is grade 2: "Outside range"), Gold 4, White 2, no team 3
//   K-2nd (10): K-2nd Navy 3, K-2nd Gold 3, no team 4          5th (6): Navy 3, Gold 3          6th (6): Navy 6
//   Needs a division (2)
//   on teams 5+4+2+3+3+3+3+6 = 29; no team 3+4+2 = 9 (2 need a division, 3 in 3rd-4th, 4 in K-2nd); 29 + 9 = 38.
// Last names mix cases on purpose: "dunn" sorts between Castillo and Hart only when the sort ignores case.
// ---------------------------------------------------------------------------------------------------------------------------------
type Team = string | null;
const kid = (
  first: string,
  last: string,
  grade: string,
  division: string | null,
  age?: number,
) => ({
  first,
  last,
  grade,
  division,
  ...(age === undefined ? {} : { age }),
});
const EXAMPLE: [Team, ReturnType<typeof kid>][] = [
  [NAVY, kid("Ella", "Brooks", "2", D34, 8)],
  [NAVY, kid("Ava", "Nguyen", "4", D34)],
  [NAVY, kid("Mia", "Castillo", "3", D34)],
  [NAVY, kid("Noah", "Patel", "4", D34)],
  [NAVY, kid("Ben", "Carter", "3", D34)],
  [GOLD, kid("Leo", "Ortega", "3", D34)],
  [GOLD, kid("Sofia", "Reyes", "4", D34)],
  [GOLD, kid("Jack", "Lin", "3", D34)],
  [GOLD, kid("Ruby", "Stone", "4", D34)],
  [WHITE, kid("Owen", "Hart", "3", D34)],
  [WHITE, kid("Piper", "dunn", "4", D34)],
  [null, kid("Isaiah", "Brown", "4", D34)],
  [null, kid("Zoe", "Martinez", "3", D34)],
  [null, kid("Lily", "Tran", "4", D34)],
  ["K–2nd Navy", kid("Tess", "Kim", "k", "K-2nd")],
  ["K–2nd Navy", kid("Finn", "Gray", "1", "K-2nd")],
  ["K–2nd Navy", kid("Rosa", "Diaz", "2", "K-2nd")],
  ["K–2nd Gold", kid("Hugo", "Bell", "k", "K-2nd")],
  ["K–2nd Gold", kid("Cleo", "Fox", "1", "K-2nd")],
  ["K–2nd Gold", kid("Dev", "Shah", "2", "K-2nd")],
  [null, kid("Max", "Young", "k", "K-2nd")],
  [null, kid("Nora", "Webb", "1", "K-2nd")],
  [null, kid("Eli", "Ford", "2", "K-2nd")],
  [null, kid("Ivy", "Cole", "2", "K-2nd")],
  ["5th Navy", kid("Abe", "Lowe", "5", "5th")],
  ["5th Navy", kid("Bea", "Moss", "5", "5th")],
  ["5th Navy", kid("Cal", "Nash", "5", "5th")],
  ["5th Gold", kid("Dot", "Owen", "5", "5th")],
  ["5th Gold", kid("Eve", "Penn", "5", "5th")],
  ["5th Gold", kid("Fay", "Quin", "5", "5th")],
  ["6th Navy", kid("Gus", "Rowe", "6", "6th")],
  ["6th Navy", kid("Hal", "Sims", "6", "6th")],
  ["6th Navy", kid("Ian", "Tate", "6", "6th")],
  ["6th Navy", kid("Jo", "Upton", "6", "6th")],
  ["6th Navy", kid("Kay", "Vance", "6", "6th")],
  ["6th Navy", kid("Lou", "Wynn", "6", "6th")],
  [null, kid("Mateo", "Cruz", "3", null)],
  [null, kid("Grace", "Lee", "5", null)],
];

let ex: RosterWorld;
let exReg: Record<string, string>; // "First Last" -> registration id
let exLuis: Actor;
beforeAll(async () => {
  ex = await rosterWorld(w, "ro-ex", { teams: "all" });
  // six guardians share the 38 children: one actor's 120 requests a minute would be too tight
  const guardians = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => w.signIn(`ro-ex-g${i}`)));
  exReg = {};
  for (const [i, [, k]] of EXAMPLE.entries()) {
    const g = guardians[i % guardians.length] as Actor;
    const { registrationId } = await enrol(w, ex, g, k);
    exReg[`${k.first} ${k.last}`] = registrationId;
  }
  // put each child on a team with one Add players call per team (current versions come from the division roster)
  const byTeam = new Map<string, string[]>();
  for (const [team, k] of EXAMPLE)
    if (team)
      byTeam.set(team, [...(byTeam.get(team) ?? []), exReg[`${k.first} ${k.last}`] as string]);
  for (const [team, ids] of byTeam) {
    const divKey = EXAMPLE.find(([t]) => t === team)?.[1].division as string;
    const roster = await divisionRoster(
      ex.admin,
      ex.org.orgId,
      ex.seasonId,
      ex.division[divKey] as string,
    );
    await addPlayersOk(
      ex.admin,
      ex.org.orgId,
      ex.seasonId,
      ex.team[team] as string,
      currentItems(roster, ids),
    );
  }
  exLuis = (
    await coachUser(w, ex.admin, ex, ex.team[NAVY] as string, "head", "ro-ex-luis", {
      firstName: "Luis",
      lastName: "Ortega",
    })
  ).coach;
}, 300_000);

/** A handful of children for tests that write. Leo and Zoe have two guardians (priya and sam). */
async function small(tag: string, opts: { teams?: readonly string[] } = {}) {
  const rw = await rosterWorld(w, tag, opts.teams ? { teams: opts.teams } : {});
  const priya = await w.signIn(`${tag}-priya`);
  const sam = await w.signIn(`${tag}-sam`);
  const reg = async (k: ReturnType<typeof kid>, withSam = false) => {
    const r = await enrol(w, rw, priya, k);
    if (withSam) await w.addGuardian(r.childId, priya, sam);
    return r;
  };
  const leo = await reg(kid("Leo", "Ortega", "3", D34), true);
  const ava = await reg(kid("Ava", "Nguyen", "4", D34));
  const zoe = await reg(kid("Zoe", "Martinez", "3", D34), true);
  const isaiah = await reg(kid("Isaiah", "Brown", "4", D34));
  const ella = await reg(kid("Ella", "Brooks", "2", D34, 8));
  const o = rw.org.orgId;
  const s = rw.seasonId;
  const roster = () => divisionRoster(rw.admin, o, s, rw.division[D34] as string);
  return { rw, o, s, priya, sam, leo, ava, zoe, isaiah, ella, roster };
}

const teamOf = (r: { players: { registrationId: string; teamId: string | null }[] }, id: string) =>
  r.players.find((p) => p.registrationId === id)?.teamId;

describe("[SC-004, US1-AS1, US1-AS2] the example's numbers on the division roster", () => {
  it("3rd-4th: 14 players, Navy 5 / Gold 4 / White 2, no team 3, needs a division 2; picker 'On another team' = 4 + 2 = 6", async () => {
    const r = await divisionRoster(ex.admin, ex.org.orgId, ex.seasonId, ex.division[D34] as string);
    expect(r.players).toHaveLength(14);
    expect(r.division).toEqual({ id: ex.division[D34], name: D34 });
    expect(r.orgName).toBe(ex.org.orgName);
    expect(r.season).toMatchObject({ id: ex.seasonId, name: "Fall 2027", archived: false });
    expect(r.season.ageAsOf).toBe(ex.ageAsOf);
    const counts = Object.fromEntries(r.teams.map((t) => [t.name, t.playerCount]));
    expect(counts).toEqual({ [NAVY]: 5, [GOLD]: 4, [WHITE]: 2 });
    expect(r.noTeamCount).toBe(3);
    expect(r.needsDivisionCount).toBe(2);
    expect(r.can).toEqual({ manage: true });
    const navy = ex.team[NAVY] as string;
    const others = r.teams.filter((t) => t.id !== navy).reduce((n, t) => n + t.playerCount, 0);
    expect(others).toBe(6); // 4 (Gold) + 2 (White)
    // the players' own teamId agrees with the counts (one source, two views)
    expect(r.players.filter((p) => p.teamId === navy)).toHaveLength(5);
    expect(r.players.filter((p) => p.teamId === null)).toHaveLength(3);
    // teams in compareTeamNames order (005): Gold, Navy, White
    expect(r.teams.map((t) => t.name)).toEqual([GOLD, NAVY, WHITE]);
  });
  it("players are ordered by last name, then first name, ignoring case ('dunn' sits between Castillo and Hart)", async () => {
    const r = await divisionRoster(ex.admin, ex.org.orgId, ex.seasonId, ex.division[D34] as string);
    expect(r.players.map((p) => p.child.lastName)).toEqual([
      "Brooks",
      "Brown",
      "Carter",
      "Castillo",
      "dunn",
      "Hart",
      "Lin",
      "Martinez",
      "Nguyen",
      "Ortega",
      "Patel",
      "Reyes",
      "Stone",
      "Tran",
    ]);
  });
  it("[SC-004] Ella Brooks (grade 2 in 3rd-4th) is 'Outside range' for the admin; no one else is; ages are on the as-of date; no birth date is sent", async () => {
    const res = await ex.admin.get(
      `/v1/admin/orgs/${ex.org.orgId}/seasons/${ex.seasonId}/divisions/${ex.division[D34]}/roster`,
    );
    const r = await divisionRoster(ex.admin, ex.org.orgId, ex.seasonId, ex.division[D34] as string);
    expect(r.players.filter((p) => p.outsideRange).map((p) => p.child.firstName)).toEqual(["Ella"]);
    const ella = r.players.find((p) => p.child.firstName === "Ella");
    expect(ella).toMatchObject({ grade: "2", ageOnAsOf: 8, teamId: ex.team[NAVY] });
    // Ava: grade 4 -> age 9 (5 + grade) on the as-of date
    expect(r.players.find((p) => p.child.firstName === "Ava")?.ageOnAsOf).toBe(9);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(dobForAge(ex.ageAsOf, 8));
    expect(text).not.toMatch(/dateOfBirth|date_of_birth|guardian/i);
  });
  it("a division with no registrations on teams: K-2nd 10 players, no team 4; 5th and 6th", async () => {
    const k = await divisionRoster(
      ex.admin,
      ex.org.orgId,
      ex.seasonId,
      ex.division["K-2nd"] as string,
    );
    expect(k.players).toHaveLength(10);
    expect(k.noTeamCount).toBe(4);
    expect(k.needsDivisionCount).toBe(2);
    const six = await divisionRoster(
      ex.admin,
      ex.org.orgId,
      ex.seasonId,
      ex.division["6th"] as string,
    );
    expect(six.players).toHaveLength(6);
    expect(six.noTeamCount).toBe(0);
    expect(six.teams.map((t) => [t.name, t.playerCount])).toEqual([["6th Navy", 6]]);
  });
});

describe("[SC-004, US2-AS1, FR-004] the Registrations list: team on each row and the counts", () => {
  it("total 38 and noTeamTotal 9 = 2 need a division + 3 in 3rd-4th + 4 in K-2nd; per-division noTeamCount", async () => {
    const res = await ex.admin.get<{
      total: number;
      noTeamTotal: number;
      needsDivision: unknown[];
      divisions: {
        division: { id: string; name: string };
        noTeamCount: number;
        rows: { id: string; team: { id: string; name: string } | null }[];
      }[];
    }>(`/v1/admin/orgs/${ex.org.orgId}/seasons/${ex.seasonId}/registrations`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const list = await regList(ex.admin, ex.org.orgId, ex.seasonId);
    expect(list.total).toBe(38);
    expect(res.body.total).toBe(38);
    expect(res.body.needsDivision).toHaveLength(2);
    expect(res.body.noTeamTotal).toBe(9);
    const byName = Object.fromEntries(res.body.divisions.map((d) => [d.division.name, d]));
    expect(byName[D34]?.noTeamCount).toBe(3);
    expect(byName["K-2nd"]?.noTeamCount).toBe(4);
    expect(byName["5th"]?.noTeamCount).toBe(0);
    expect(byName["6th"]?.noTeamCount).toBe(0);
    // 2 + 3 + 4 = 9, and the rows agree with the counts (each row carries its team or null)
    const rows = res.body.divisions.flatMap((d) => d.rows);
    expect(rows.filter((r) => r.team === null)).toHaveLength(7);
    expect(rows.filter((r) => r.team !== null)).toHaveLength(29);
    expect(rows.find((r) => r.id === exReg["Leo Ortega"])?.team).toEqual({
      id: ex.team[GOLD],
      name: GOLD,
    });
    expect(rows.find((r) => r.id === exReg["Zoe Martinez"])?.team).toBeNull();
  });
  it("the season page counts: Team.playerCount and Division.noTeamCount come from the same numbers", async () => {
    const page = await seasonDetail(ex.admin, ex.org.orgId, ex.seasonId);
    const raw = (
      await ex.admin.get<{
        divisions: {
          name: string;
          noTeamCount: number | null;
          teams: { name: string; playerCount: number | null }[];
        }[];
      }>(`/v1/admin/orgs/${ex.org.orgId}/seasons/${ex.seasonId}`)
    ).body;
    expect(page.divisions).toHaveLength(4);
    const d34 = raw.divisions.find((d) => d.name === D34);
    expect(d34?.noTeamCount).toBe(3);
    expect(Object.fromEntries((d34?.teams ?? []).map((t) => [t.name, t.playerCount]))).toEqual({
      [NAVY]: 5,
      [GOLD]: 4,
      [WHITE]: 2,
    });
    expect(raw.divisions.find((d) => d.name === "K-2nd")?.noTeamCount).toBe(4);
  });
});

describe("[SC-004, US3-AS1] Luis's view of the same Navy: five players, Ella without a mark", () => {
  it("GET /v1/teams/<navy>: five rows, each exactly the four coach keys; Ella has no outsideRange and no birth date", async () => {
    const res = await exLuis.get<{ roster: { players: Record<string, unknown>[] } | null }>(
      `/v1/teams/${ex.team[NAVY]}`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const players = res.body.roster?.players ?? [];
    expect(players).toHaveLength(5);
    for (const p of players) {
      expect(Object.keys(p).sort()).toEqual(["ageOnAsOf", "firstName", "grade", "lastName"]);
      expect(CoachRosterPlayer.safeParse(p).success).toBe(true);
    }
    expect(players.find((p) => p.firstName === "Ella")).toEqual({
      firstName: "Ella",
      lastName: "Brooks",
      grade: "2",
      ageOnAsOf: 8,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/outsideRange|Outside range/i);
  });
});

describe("[US1-AS3, US1-AS4, US1-AS5, FR-001, FR-015] Add players, move and Remove", () => {
  it("two children with no team: both on Navy, result {added: 2}, one audit entry each, the roster and counts follow", async () => {
    const x = await small("ro-add");
    const navy = x.rw.team[NAVY] as string;
    const before = await x.roster();
    expect(before.noTeamCount).toBe(5);
    const out = await addPlayersOk(
      x.rw.admin,
      x.o,
      x.s,
      navy,
      currentItems(before, [x.zoe.registrationId, x.isaiah.registrationId]),
    );
    expect(out.result).toEqual({ added: 2, moved: 0, unchanged: 0 });
    expect(teamOf(out, x.zoe.registrationId)).toBe(navy);
    expect(teamOf(out, x.isaiah.registrationId)).toBe(navy);
    expect(out.noTeamCount).toBe(3);
    expect(out.teams.find((t) => t.id === navy)?.playerCount).toBe(2);
    // the response is the roster as a fresh read gives it
    const { result: _r, ...asRoster } = out;
    expect(asRoster).toEqual(await x.roster());
    const audit = await teamAudit(w, x.s);
    expect(audit.map((a) => a.action)).toEqual([
      "registration.team_put_on",
      "registration.team_put_on",
    ]);
    expect(audit.map((a) => a.child_id).sort()).toEqual([x.zoe.childId, x.isaiah.childId].sort());
    expect(audit.every((a) => a.team_id === navy)).toBe(true);
    expect(audit[0]?.after).toMatchObject({
      teamId: navy,
      teamName: NAVY,
      seasonName: "Fall 2027",
    });
    expect(audit[0]?.before).toMatchObject({ teamId: null, teamName: null });
    expect((await spotsOf(w, x.zoe.registrationId)).map((p) => p.team_id)).toEqual([navy]);
  });

  it("[US1-AS4] Add 1, move 1: 'On another team' rows move; result {added: 1, moved: 1}; the move is one entry with the team left", async () => {
    const x = await small("ro-move");
    const navy = x.rw.team[NAVY] as string;
    const gold = x.rw.team[GOLD] as string;
    await putOn(x.rw, x.leo.registrationId, GOLD);
    const before = await x.roster();
    expect(before.teams.find((t) => t.id === gold)?.playerCount).toBe(1);
    const out = await addPlayersOk(
      x.rw.admin,
      x.o,
      x.s,
      navy,
      currentItems(before, [x.zoe.registrationId, x.leo.registrationId]),
    );
    expect(out.result).toEqual({ added: 1, moved: 1, unchanged: 0 });
    expect(await currentTeamIdOf(w, x.leo.registrationId)).toBe(navy);
    const moved = (await teamAudit(w, x.s)).filter((a) => a.action === "registration.team_moved");
    expect(moved).toHaveLength(1);
    expect(moved[0]?.before).toMatchObject({ teamId: gold, teamName: GOLD });
    expect(moved[0]?.after).toMatchObject({ teamId: navy, teamName: NAVY });
    // Leo has one ended spot (moved) and one current spot; Gold is empty again
    const spots = await spotsOf(w, x.leo.registrationId);
    expect(spots.map((p) => [p.team_id, p.end_reason])).toEqual([
      [gold, "moved"],
      [navy, null],
    ]);
    expect(out.teams.find((t) => t.id === gold)?.playerCount).toBe(0);
  });

  it("[US1-AS5] taking a child off: no team, the registration stays active, one 'taken off' entry naming the team left", async () => {
    const x = await small("ro-off");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.ava.registrationId, NAVY);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ava.registrationId);
    const out = await setTeamOk(x.rw.admin, x.o, x.s, x.ava.registrationId, v, null);
    expect(out.team).toBeNull();
    expect(out.version).toBeGreaterThan(v);
    expect(await currentTeamIdOf(w, x.ava.registrationId)).toBeNull();
    const list = await regList(x.rw.admin, x.o, x.s);
    expect(list.total).toBe(5); // the registration itself stays
    const off = (await teamAudit(w, x.s)).filter((a) => a.action === "registration.team_taken_off");
    expect(off).toHaveLength(1);
    expect(off[0]?.team_id).toBe(navy); // the team left
    expect(off[0]?.before).toMatchObject({ teamId: navy, teamName: NAVY });
    expect(off[0]?.after).toMatchObject({ teamId: null, teamName: null });
    expect((await spotsOf(w, x.ava.registrationId)).map((p) => p.end_reason)).toEqual([
      "taken_off",
    ]);
  });

  it("[FR-002, US1-AS1] an 'Outside range' child can be put on a team; the mark stays", async () => {
    const x = await small("ro-outside");
    await putOn(x.rw, x.ella.registrationId, NAVY);
    const r = await x.roster();
    expect(r.players.find((p) => p.child.firstName === "Ella")).toMatchObject({
      outsideRange: true,
      teamId: x.rw.team[NAVY],
    });
  });
});

describe("[FR-003, analysis F1] the version is checked first, in both commands", () => {
  it("a stale save whose team equals the current one is a 409, not an 'unchanged' 200", async () => {
    const x = await small("ro-f1");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.ava.registrationId, NAVY);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ava.registrationId);
    expect(v).toBeGreaterThan(1);
    const stale = await setTeam(x.rw.admin, x.o, x.s, x.ava.registrationId, v - 1, navy);
    expectError(stale, 409, "edit_conflict");
    expect(conflictBody(stale.body)?.changedAt).toEqual(expect.any(String));
    expect(conflictBody(stale.body)?.current).toBeUndefined(); // 009's shape: the app refetches
    // the same save with the current version is the 'unchanged' success: no write, no entry, no version bump
    const entries = (await teamAudit(w, x.s)).length;
    const again = await setTeamOk(x.rw.admin, x.o, x.s, x.ava.registrationId, v, navy);
    expect(again.version).toBe(v);
    expect((await teamAudit(w, x.s)).length).toBe(entries);
  });

  it("a stale version beats an archived season in Team choice (version, then archived, then unchanged)", async () => {
    const x = await small("ro-f1-arch");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.ava.registrationId, NAVY);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.ava.registrationId);
    const page = await seasonDetail(x.rw.admin, x.o, x.s);
    const arch = await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
      expectedVersion: page.version,
    });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.ava.registrationId, v - 1, navy),
      409,
      "edit_conflict",
    );
    // current version, same team: an archived season refuses even an unchanged save
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.ava.registrationId, v, navy),
      409,
      "season_archived",
    );
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.ava.registrationId, v, null),
      409,
      "season_archived",
    );
  });

  it("Add players with one stale row among three: 409, and not one of the three is saved", async () => {
    const x = await small("ro-f1-bulk");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.isaiah.registrationId, GOLD);
    const r = await x.roster();
    const items = currentItems(r, [
      x.zoe.registrationId,
      x.isaiah.registrationId,
      x.ava.registrationId,
    ]);
    // the middle row goes stale
    const stale = items.map((i) =>
      i.registrationId === x.isaiah.registrationId
        ? { ...i, expectedVersion: i.expectedVersion - 1 }
        : i,
    );
    const entries = (await seasonAudit(w, x.s)).length;
    const notices = (await rosterNotices(x.priya)).length;
    const res = await addPlayers(x.rw.admin, x.o, x.s, navy, stale);
    expectError(res, 409, "edit_conflict");
    const after = await x.roster();
    expect(after.players.map((p) => [p.registrationId, p.teamId, p.version]).sort()).toEqual(
      r.players.map((p) => [p.registrationId, p.teamId, p.version]).sort(),
    );
    expect((await seasonAudit(w, x.s)).length).toBe(entries);
    expect((await rosterNotices(x.priya)).length).toBe(notices); // the failed save told no one
  });

  it("the same save with current versions and no change is a 200 with result.unchanged and no audit entry", async () => {
    const x = await small("ro-unchanged");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.ava.registrationId, NAVY);
    const r = await x.roster();
    const items = currentItems(r, [x.ava.registrationId]);
    const entries = (await seasonAudit(w, x.s)).length; // read immediately before the action under test
    const out = await addPlayersOk(x.rw.admin, x.o, x.s, navy, items);
    expect(out.result).toEqual({ added: 0, moved: 0, unchanged: 1 });
    expect((await seasonAudit(w, x.s)).length).toBe(entries);
    expect(
      (await x.roster()).players.find((p) => p.registrationId === x.ava.registrationId)?.version,
    ).toBe(items[0]?.expectedVersion);
  });

  it("an archived season refuses Add players even when nothing would change (409 season_archived)", async () => {
    const x = await small("ro-arch-add");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.ava.registrationId, NAVY);
    const items = currentItems(await x.roster(), [x.ava.registrationId]);
    const page = await seasonDetail(x.rw.admin, x.o, x.s);
    expect(
      (
        await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
          expectedVersion: page.version,
        })
      ).status,
    ).toBe(200);
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, items), 409, "season_archived");
    // the roster stays readable, read-only
    const r = await x.roster();
    expect(r.season.archived).toBe(true);
    expect(r.can.manage).toBe(false);
  });

  it("a stale change by another admin: the conflict names who changed it and when; the row changed is the one named", async () => {
    const x = await small("ro-who");
    const navy = x.rw.team[NAVY] as string;
    const other = await w.signIn("ro-who-other");
    await addCoAdminWithMfa(x.rw.admin, x.o, other);
    const r = await x.roster();
    const items = currentItems(r, [x.zoe.registrationId, x.ava.registrationId]);
    // another admin puts Ava on Gold after the picker opened
    await putOnAs(other, x.rw, x.ava.registrationId, GOLD);
    const res = await addPlayers(x.rw.admin, x.o, x.s, navy, items);
    expectError(res, 409, "edit_conflict");
    const c = conflictBody(res.body);
    expect(c?.changedBy).toEqual({ name: `${other.firstName} ${other.lastName}`, isMe: false });
    expect(c?.changedAt).toEqual(expect.any(String));
    // Zoe, who was fine, was not saved either
    expect(teamOf(await x.roster(), x.zoe.registrationId)).toBeNull();
  });

  it("[US1-AS6] a row whose registration ended meanwhile: still a 409 that makes the picker refresh (no one to name)", async () => {
    const x = await small("ro-ended");
    const navy = x.rw.team[NAVY] as string;
    const items = currentItems(await x.roster(), [x.zoe.registrationId, x.isaiah.registrationId]);
    const rm = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, x.isaiah.registrationId)}/remove`,
      {
        expectedVersion: 1,
      },
    );
    expect(rm.status, JSON.stringify(rm.body)).toBe(204);
    const res = await addPlayers(x.rw.admin, x.o, x.s, navy, items);
    expectError(res, 409, "edit_conflict");
    expect(conflictBody(res.body)?.changedBy ?? null).toBeNull();
    expect(conflictBody(res.body)?.changedAt).toEqual(expect.any(String));
    expect(teamOf(await x.roster(), x.zoe.registrationId)).toBeNull();
  });
});

/** `putOn` as another admin. */
async function putOnAs(who: Actor, rw: RosterWorld, registrationId: string, team: string) {
  const v = await versionOf(who, rw.org.orgId, rw.seasonId, registrationId);
  return setTeamOk(who, rw.org.orgId, rw.seasonId, registrationId, v, rw.team[team] as string);
}

describe("[FR-003, plan gate answer 4] the 500-row cap and the shape of a save", () => {
  it("501 items: 422 validation_failed; 0 items: 422; a repeated registration id: 422; nothing is written", async () => {
    const x = await small("ro-cap");
    const navy = x.rw.team[NAVY] as string;
    const ids = (n: number) =>
      Array.from({ length: n }, () => ({
        registrationId: crypto.randomUUID(),
        expectedVersion: 1,
      }));
    const entries = (await seasonAudit(w, x.s)).length;
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, ids(501)), 422, "validation_failed");
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, []), 422, "validation_failed");
    const dup = { registrationId: x.zoe.registrationId, expectedVersion: 1 };
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, [dup, dup]), 422, "validation_failed");
    expectError(
      await x.rw.admin.post(teamPlayersUrl(x.o, x.s, navy), {
        items: [{ registrationId: x.zoe.registrationId }],
      }),
      422,
      "validation_failed",
    );
    expect((await seasonAudit(w, x.s)).length).toBe(entries);
  });
  it("exactly 500 items pass the cap: unknown ids are 410 gone (not 422), and a real row in the same save is not written", async () => {
    const x = await small("ro-500");
    const navy = x.rw.team[NAVY] as string;
    const real = currentItems(await x.roster(), [x.zoe.registrationId]);
    const filler = Array.from({ length: 499 }, () => ({
      registrationId: crypto.randomUUID(),
      expectedVersion: 1,
    }));
    const res = await addPlayers(x.rw.admin, x.o, x.s, navy, [...real, ...filler]);
    expectError(res, 410, "gone");
    expect(teamOf(await x.roster(), x.zoe.registrationId)).toBeNull();
  });
});

describe("[FR-002, FR-009] what a team can take", () => {
  it("a registration of another org, in the same request, looks like a missing one: 410, nothing saved", async () => {
    const x = await small("ro-xorg");
    const y = await small("ro-xorg2");
    const navy = x.rw.team[NAVY] as string;
    const items = [
      ...currentItems(await x.roster(), [x.zoe.registrationId]),
      { registrationId: y.zoe.registrationId, expectedVersion: 1 },
    ];
    expectError(await addPlayers(x.rw.admin, x.o, x.s, navy, items), 410, "gone");
    expect(teamOf(await x.roster(), x.zoe.registrationId)).toBeNull();
    expect(teamOf(await y.roster(), y.zoe.registrationId)).toBeNull();
  });
  it("Needs a division: never on a team. Team choice is 422 fields.divisionId 'required'; Add players refuses the row (422 fields.divisionId 'required', SM009 in both commands)", async () => {
    const x = await small("ro-needs");
    const priya = x.priya;
    const m = await enrol(w, x.rw, priya, kid("Mateo", "Cruz", "3", null));
    const navy = x.rw.team[NAVY] as string;
    const res = await setTeam(x.rw.admin, x.o, x.s, m.registrationId, 1, navy);
    expect(res.status, JSON.stringify(res.body)).toBe(422);
    expect(errorOf(res).code).toBe("validation_failed");
    expect(errorOf(res).fields).toEqual({ divisionId: "required" });
    const bulk = await addPlayers(x.rw.admin, x.o, x.s, navy, [
      { registrationId: m.registrationId, expectedVersion: 1 },
    ]);
    expect(bulk.status, JSON.stringify(bulk.body)).toBe(422);
    expect(errorOf(bulk).code).toBe("validation_failed");
    expect(errorOf(bulk).fields).toEqual({ divisionId: "required" });
    expect(await currentTeamIdOf(w, m.registrationId)).toBeNull();
  });
  it("a team of another division: 410 gone with fields.teamId (Team choice and Add players)", async () => {
    const x = await small("ro-otherdiv", { teams: [NAVY, "5th Navy"] });
    const fifth = x.rw.team["5th Navy"] as string;
    const res = await setTeam(x.rw.admin, x.o, x.s, x.zoe.registrationId, 1, fifth);
    expectError(res, 410, "gone");
    expect(errorOf(res).fields).toEqual({ teamId: "gone" });
    const bulk = await addPlayers(
      x.rw.admin,
      x.o,
      x.s,
      fifth,
      currentItems(await x.roster(), [x.zoe.registrationId]),
    );
    expectError(bulk, 410, "gone");
    expect(await currentTeamIdOf(w, x.zoe.registrationId)).toBeNull();
  });
  it("an archived team: 409 team_archived in both commands; a team of another season or org: 410", async () => {
    const x = await small("ro-archteam");
    const white = x.rw.team[WHITE] as string;
    const arch = await x.rw.admin.post(
      `/v1/admin/orgs/${x.o}/seasons/${x.s}/teams/${white}/archive`,
      {
        expectedVersion: 1,
      },
    );
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.zoe.registrationId, 1, white),
      409,
      "team_archived",
    );
    expectError(
      await addPlayers(
        x.rw.admin,
        x.o,
        x.s,
        white,
        currentItems(await x.roster(), [x.zoe.registrationId]),
      ),
      409,
      "team_archived",
    );
    const y = await small("ro-archteam2");
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.zoe.registrationId, 1, y.rw.team[NAVY] as string),
      410,
      "gone",
    );
    expect(teamOf(await x.roster(), x.zoe.registrationId)).toBeNull();
  });
  it("an unknown registration or division in the path is 410; a registration that is not active is 410", async () => {
    const x = await small("ro-gone");
    const navy = x.rw.team[NAVY] as string;
    expectError(await setTeam(x.rw.admin, x.o, x.s, crypto.randomUUID(), 1, navy), 410, "gone");
    expectError(
      await x.rw.admin.get(
        `/v1/admin/orgs/${x.o}/seasons/${x.s}/divisions/${crypto.randomUUID()}/roster`,
      ),
      410,
      "gone",
    );
    const rm = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, x.isaiah.registrationId)}/remove`,
      {
        expectedVersion: 1,
      },
    );
    expect(rm.status).toBe(204);
    // an ended registration: with its current version it is gone, with the old one a conflict (version first)
    const now = await w.sql<{ version: number }>(
      "select version from app.season_registration where id = $1::uuid",
      [x.isaiah.registrationId],
    );
    const current = (now[0] as { version: number }).version;
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.isaiah.registrationId, current, navy),
      410,
      "gone",
    );
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.isaiah.registrationId, current - 1, navy),
      409,
      "edit_conflict",
    );
    expect(await currentTeamIdOf(w, x.isaiah.registrationId)).toBeNull();
  });
});

describe("[FR-009] the path's season must be the registration's season; versions stay in int range", () => {
  it("Team choice with another season of the same org in the path: 410 gone, nothing saved", async () => {
    const x = await small("ro-season");
    const other = await createSeason(x.rw.admin, x.o, { name: "Spring 2028" });
    const navy = x.rw.team[NAVY] as string;
    const v = await versionOf(x.rw.admin, x.o, x.s, x.leo.registrationId);
    expectError(
      await setTeam(x.rw.admin, x.o, other.id, x.leo.registrationId, v, navy),
      410,
      "gone",
    );
    expect(await currentTeamIdOf(w, x.leo.registrationId)).toBeNull();
    await setTeamOk(x.rw.admin, x.o, x.s, x.leo.registrationId, v, navy);
  });
  it("an expectedVersion past the int range is a 422 validation_failed in both commands, not a 500", async () => {
    const x = await small("ro-bigver");
    const navy = x.rw.team[NAVY] as string;
    const big = 2147483648;
    expectError(
      await setTeam(x.rw.admin, x.o, x.s, x.leo.registrationId, big, navy),
      422,
      "validation_failed",
    );
    expectError(
      await addPlayers(x.rw.admin, x.o, x.s, navy, [
        { registrationId: x.leo.registrationId, expectedVersion: big },
      ]),
      422,
      "validation_failed",
    );
  });
});

describe("[US2-AS2, US2-AS3] the Team choice on one registration", () => {
  it("placed: the division's active teams with counts, in compareTeamNames order, and can.setTeam; Needs a division: none", async () => {
    const lily = exReg["Lily Tran"] as string;
    const res = await ex.admin.get<{
      team: unknown;
      teamChoices: { id: string; name: string; playerCount: number }[];
      can: { setTeam: boolean; place: boolean; remove: boolean };
    }>(registrationUrl(ex.org.orgId, ex.seasonId, lily));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.team).toBeNull();
    expect(res.body.teamChoices).toEqual([
      { id: ex.team[GOLD], name: GOLD, playerCount: 4 },
      { id: ex.team[NAVY], name: NAVY, playerCount: 5 },
      { id: ex.team[WHITE], name: WHITE, playerCount: 2 },
    ]);
    expect(res.body.can.setTeam).toBe(true);
    const mateo = (
      await ex.admin.get<{ team: unknown; teamChoices: unknown[]; can: { setTeam: boolean } }>(
        registrationUrl(ex.org.orgId, ex.seasonId, exReg["Mateo Cruz"] as string),
      )
    ).body;
    expect(mateo.team).toBeNull();
    expect(mateo.teamChoices).toEqual([]);
    expect(mateo.can.setTeam).toBe(false);
    // the placed child on a team shows it; 009's reads still parse
    const leo = (
      await ex.admin.get<{ team: { id: string; name: string } | null }>(
        registrationUrl(ex.org.orgId, ex.seasonId, exReg["Leo Ortega"] as string),
      )
    ).body;
    expect(leo.team).toEqual({ id: ex.team[GOLD], name: GOLD });
    await regDetail(ex.admin, ex.org.orgId, ex.seasonId, exReg["Leo Ortega"] as string);
  });
  it("an archived team is not a choice; an archived season has can.setTeam false", async () => {
    const x = await small("ro-choices");
    const white = x.rw.team[WHITE] as string;
    await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/teams/${white}/archive`, {
      expectedVersion: 1,
    });
    const d = (
      await x.rw.admin.get<{ teamChoices: { name: string }[]; can: { setTeam: boolean } }>(
        registrationUrl(x.o, x.s, x.zoe.registrationId),
      )
    ).body;
    expect(d.teamChoices.map((c) => c.name)).toEqual([GOLD, NAVY]);
    const page = await seasonDetail(x.rw.admin, x.o, x.s);
    await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
      expectedVersion: page.version,
    });
    const after = (
      await x.rw.admin.get<{ can: { setTeam: boolean } }>(
        registrationUrl(x.o, x.s, x.zoe.registrationId),
      )
    ).body;
    expect(after.can.setTeam).toBe(false);
  });
  it("[US2-AS3] Save team puts Lily on White and then No team takes her off: SetTeamResponse and one entry each", async () => {
    const x = await small("ro-save");
    const white = x.rw.team[WHITE] as string;
    const v = await versionOf(x.rw.admin, x.o, x.s, x.zoe.registrationId);
    const put = await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, v, white);
    expect(put.team).toEqual({ id: white, name: WHITE });
    const off = await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, put.version, null);
    expect(off.team).toBeNull();
    expect((await teamAudit(w, x.s)).map((a) => a.action)).toEqual([
      "registration.team_put_on",
      "registration.team_taken_off",
    ]);
  });
});

describe("[US2-AS4, US2-AS5] the division page: counts follow an Assign", () => {
  it("assigning one child from No team yet: the team's count goes up, noTeamCount and the season page follow", async () => {
    const x = await small("ro-assign");
    const navy = x.rw.team[NAVY] as string;
    const before = await x.roster();
    expect(before.noTeamCount).toBe(5);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.zoe.registrationId);
    await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, v, navy);
    const after = await x.roster();
    expect(after.noTeamCount).toBe(4);
    expect(after.teams.find((t) => t.id === navy)?.playerCount).toBe(1);
    const page = (
      await x.rw.admin.get<{
        divisions: {
          name: string;
          noTeamCount: number | null;
          teams: { id: string; playerCount: number | null }[];
        }[];
      }>(`/v1/admin/orgs/${x.o}/seasons/${x.s}`)
    ).body;
    const d = page.divisions.find((dv) => dv.name === D34);
    expect(d?.noTeamCount).toBe(4);
    expect(d?.teams.find((t) => t.id === navy)?.playerCount).toBe(1);
  });
});

describe("[US2-AS6, FR-003] two admins change the same registration's team at once", () => {
  it("the second save is a 409 naming the first admin; the child is on the first admin's team", async () => {
    const x = await small("ro-two");
    const other = await w.signIn("ro-two-other");
    await addCoAdminWithMfa(x.rw.admin, x.o, other);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.zoe.registrationId);
    await setTeamOk(x.rw.admin, x.o, x.s, x.zoe.registrationId, v, x.rw.team[NAVY] as string);
    const second = await setTeam(
      other,
      x.o,
      x.s,
      x.zoe.registrationId,
      v,
      x.rw.team[GOLD] as string,
    );
    expectError(second, 409, "edit_conflict");
    expect(conflictBody(second.body)?.changedBy).toEqual({
      name: `${x.rw.admin.firstName} ${x.rw.admin.lastName}`,
      isMe: false,
    });
    expect(await currentTeamIdOf(w, x.zoe.registrationId)).toBe(x.rw.team[NAVY]);
  });
});

describe("[FR-011] 009's reads gain only the team", () => {
  it("the division roster is the only new admin read; its player rows hold exactly the contract's keys", async () => {
    const r = (
      await ex.admin.get<{ players: Record<string, unknown>[] }>(
        `/v1/admin/orgs/${ex.org.orgId}/seasons/${ex.seasonId}/divisions/${ex.division[D34]}/roster`,
      )
    ).body;
    for (const p of r.players)
      expect(Object.keys(p).sort()).toEqual([
        "ageOnAsOf",
        "child",
        "grade",
        "outsideRange",
        "registeredAt",
        "registrationId",
        "teamId",
        "version",
      ]);
    // the list rows keep 009's keys plus `team`
    const rows = (
      await ex.admin.get<{ divisions: { rows: Record<string, unknown>[] }[] }>(
        `/v1/admin/orgs/${ex.org.orgId}/seasons/${ex.seasonId}/registrations`,
      )
    ).body.divisions.flatMap((d) => d.rows);
    for (const row of rows)
      expect(Object.keys(row).sort()).toEqual([
        "child",
        "grade",
        "guardianNames",
        "id",
        "outsideRange",
        "registeredAt",
        "team",
      ]);
  });
});

describe("[T053] later edits to the child or the division leave the roster standing", () => {
  it("a child renamed after joining a team: the admin roster, the coach roster and the next notice show the new name", async () => {
    const x = await small("ro-rename");
    const navy = x.rw.team[NAVY] as string;
    await putOn(x.rw, x.leo.registrationId, NAVY);
    const luis = (
      await coachUser(w, x.rw.admin, x.rw, navy, "head", "ro-rename-luis", {
        firstName: "Luis",
        lastName: "Ortega",
      })
    ).coach;
    const res = await x.priya.patch(`/v1/children/${x.leo.childId}`, { firstName: "Leonardo" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await x.roster()).players.map((p) => p.child.firstName)).toContain("Leonardo");
    const coach = await luis.get<{ roster: { players: { firstName: string }[] } | null }>(
      `/v1/teams/${navy}`,
    );
    expect(coach.body.roster?.players.map((p) => p.firstName)).toEqual(["Leonardo"]);
    const v = await versionOf(x.rw.admin, x.o, x.s, x.leo.registrationId);
    await setTeamOk(x.rw.admin, x.o, x.s, x.leo.registrationId, v, null);
    expect((await rosterNotices(x.priya))[0]?.params).toMatchObject({ childFirstName: "Leonardo" });
  });

  it("a division's range edited: the team and the spot stay, only outsideRange flips", async () => {
    const x = await small("ro-range");
    await putOn(x.rw, x.leo.registrationId, NAVY); // grade 3 in 3rd-4th
    const d = x.rw.division[D34] as string;
    const before = (await x.roster()).players.find(
      (p) => p.registrationId === x.leo.registrationId,
    );
    expect(before).toMatchObject({ teamId: x.rw.team[NAVY], outsideRange: false });
    const div = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions.find((y) => y.id === d);
    const edit = await x.rw.admin.patch(`/v1/admin/orgs/${x.o}/seasons/${x.s}/divisions/${d}`, {
      expectedVersion: div?.version,
      basis: "grade",
      rangeFrom: 4,
      rangeTo: 5,
    });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    const after = (await x.roster()).players.find((p) => p.registrationId === x.leo.registrationId);
    expect(after).toMatchObject({ teamId: x.rw.team[NAVY], outsideRange: true });
    expect(await currentTeamIdOf(w, x.leo.registrationId)).toBe(x.rw.team[NAVY]);
    expect(
      (await spotsOf(w, x.leo.registrationId)).filter((sp) => sp.end_reason === null),
    ).toHaveLength(1);
  });
});
