// areas: teams
/**
 * [US1] Add the season's teams to its divisions (spec US1-1..5, FR-001, FR-002, FR-005, FR-009; contracts/api.md "Teams",
 * "Order of refusals on team routes", "Shared shapes"; plan "Testing strategy" > API > teams.test.ts).
 * Tests-first: the team routes and migrations 30-34 do not exist yet. Each test has its own org(s).
 *
 * Fixture: the four HCYFL divisions (K-2nd, 3rd-4th, 5th, 6th) of "Fall 2027"; the 3rd-4th page is where most teams go.
 */
import { SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addDivision,
  addHcyflDivisions,
  addTeam,
  createSeason,
  divisionIdOf,
  expectError,
  newAdminOrg,
  orgActivityItems,
  orgAuditCount,
  parsed,
  seasonDetail,
  teamBody,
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

const sUrl = (orgId: string, seasonId: string) => `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
const addUrl = (orgId: string, seasonId: string, divisionId: string) =>
  `${sUrl(orgId, seasonId)}/divisions/${divisionId}/teams`;
const fieldsOf = (b: unknown) => (b as { error: { fields?: Record<string, string> } }).error.fields;
const division = (s: SeasonDetail, name: string) => {
  const d = s.divisions.find((x) => x.name === name);
  expect(d, `division ${name}`).toBeDefined();
  return d as SeasonDetail["divisions"][number];
};
const activeNames = (s: SeasonDetail, divName: string) =>
  division(s, divName)
    .teams.filter((t) => t.archived === null)
    .map((t) => t.name);

/** An org whose "Fall 2027" has the four HCYFL divisions and no teams (the US1 independent test). */
async function withSeason(tag: string) {
  const o = await newAdminOrg(w, tag);
  const season = await createSeason(o.admin, o.org.orgId, { name: "Fall 2027" });
  const full = await addHcyflDivisions(o.admin, o.org.orgId, season.id);
  return { ...o, season: full, o: o.org.orgId, s: season.id };
}

const archiveTeam = async (admin: Actor, o: string, s: string, teamId: string, version = 1) =>
  parsed(
    await admin.post(`${sUrl(o, s)}/teams/${teamId}/archive`, { expectedVersion: version }),
    200,
    SeasonDetail,
  );

describe("[US1-1, US1-2, FR-005] a season with no teams, then three teams in 3rd-4th", () => {
  it("[US1-1] a new season's divisions all have no teams: counts 0, can.addTeam true, limit 20 in limits", async () => {
    const { season } = await withSeason("t1-empty");
    expect(season.teamCount).toBe(0);
    expect(season.limits.maxTeamsPerDivision).toBe(20);
    for (const d of season.divisions) {
      expect(d.teams, d.name).toEqual([]);
      expect(d.teamCount).toBe(0);
      expect(d.archivedTeamCount).toBe(0);
      expect(d.can.addTeam).toBe(true);
    }
  });

  it("[US1 independent test, FR-005] adding Navy, Gold and White to 3rd-4th: the page lists them in name order; 3rd-4th counts 3, the others 0, the season 3; three 'added' lines", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-three");
    const d34 = divisionIdOf(season, "3rd-4th");
    let page = season;
    for (const name of ["3rd-4th Navy", "3rd-4th Gold", "3rd-4th White"])
      page = await addTeam(admin, o, s, d34, { name });
    expect(activeNames(page, "3rd-4th")).toEqual(["3rd-4th Gold", "3rd-4th Navy", "3rd-4th White"]);
    expect(division(page, "3rd-4th").teamCount).toBe(3);
    expect(division(page, "3rd-4th").archivedTeamCount).toBe(0);
    for (const other of ["K-2nd", "5th", "6th"]) expect(division(page, other).teamCount).toBe(0);
    expect(page.teamCount).toBe(3);
    // a fresh read says the same
    expect(await seasonDetail(admin, o, s)).toEqual(page);
    const added = (await orgActivityItems(admin, org.orgId)).filter(
      (i) => i.action === "team.added",
    );
    expect(added).toHaveLength(3);
  });

  it("[FR-001] the saved team: trimmed name, its division, version 1, the admin as updatedBy, not archived, every can true", async () => {
    const { admin, season, o, s } = await withSeason("t1-shape");
    const d5 = divisionIdOf(season, "5th");
    const page = await addTeam(admin, o, s, d5, { name: "  5th Navy  " });
    const t = division(page, "5th").teams[0];
    expect(t).toMatchObject({
      name: "5th Navy",
      divisionId: d5,
      archived: null,
      version: 1,
      updatedBy: { name: `${admin.firstName} ${admin.lastName}`, isMe: true },
      can: { edit: true, archive: true, delete: true, restore: false },
    });
  });

  it("[FR-001] the team belongs to the division's season and organization (read as the owner)", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-belongs");
    const d6 = divisionIdOf(season, "6th");
    const page = await addTeam(admin, o, s, d6, { name: "6th Gold" });
    const rows = await w.sql<{ organization_id: string; season_id: string; division_id: string }>(
      "select organization_id, season_id, division_id from app.team where id = $1",
      [teamIdOf(page, "6th Gold")],
    );
    expect(rows).toEqual([{ organization_id: org.orgId, season_id: s, division_id: d6 }]);
  });

  it("[FR-005] natural name order: 'Team 2' comes before 'Team 10' (and after 'Team 1'), whatever the order they were added", async () => {
    const { admin, season, o, s } = await withSeason("t1-natural");
    const d = divisionIdOf(season, "5th");
    let page = season;
    for (const name of ["Team 10", "Team 2", "Team 1", "team 3"])
      page = await addTeam(admin, o, s, d, { name });
    expect(division(page, "5th").teams.map((t) => t.name)).toEqual([
      "Team 1",
      "Team 2",
      "team 3",
      "Team 10",
    ]);
  });

  it("[FR-005] the count and the list are per division: the same team name is never listed under another division", async () => {
    const { admin, season, o, s } = await withSeason("t1-perdiv");
    const page = await addTeam(admin, o, s, divisionIdOf(season, "6th"), { name: "Only 6th" });
    expect(activeNames(page, "6th")).toEqual(["Only 6th"]);
    for (const other of ["K-2nd", "3rd-4th", "5th"])
      expect(division(page, other).teams).toEqual([]);
  });

  it("[FR-001] adding a team does not change the division's or the season's version (versions are independent)", async () => {
    const { admin, season, o, s } = await withSeason("t1-versions");
    const d = divisionIdOf(season, "5th");
    const page = await addTeam(admin, o, s, d);
    expect(page.version).toBe(season.version);
    expect(division(page, "5th").version).toBe(division(season, "5th").version);
  });
});

describe("[US1-4, FR-001] the name: 1 to 40 characters after trimming, unique in the season", () => {
  it("[US1-4] empty, spaces only and 41 characters are 422 validation_failed with fields.name; nothing is saved", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-len");
    const d = divisionIdOf(season, "5th");
    const before = await orgAuditCount(w, org.orgId);
    for (const name of ["", "   ", "x".repeat(41), ` ${"x".repeat(41)} `]) {
      const res = await admin.post(addUrl(o, s, d), teamBody({ name }));
      expectError(res, 422, "validation_failed");
      expect(fieldsOf(res.body), JSON.stringify(name)).toHaveProperty("name");
    }
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(division(await seasonDetail(admin, o, s), "5th").teams).toEqual([]);
  });

  it("[FR-001] the limits are inclusive: 1 and 40 characters save, and 40 characters plus surrounding spaces saves trimmed", async () => {
    const { admin, season, o, s } = await withSeason("t1-incl");
    const d = divisionIdOf(season, "5th");
    await addTeam(admin, o, s, d, { name: "A" });
    await addTeam(admin, o, s, d, { name: "B".repeat(40) });
    const page = await addTeam(admin, o, s, d, { name: `  ${"C".repeat(40)}  ` });
    expect(division(page, "5th").teams.map((t) => t.name)).toEqual([
      "A",
      "B".repeat(40),
      "C".repeat(40),
    ]);
  });

  it("[US1-4, FR-001] a name used by a team of another division of the season (any case) is 409 name_taken with fields.name taken; nothing is saved", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-taken-div");
    await addTeam(admin, o, s, divisionIdOf(season, "3rd-4th"), { name: "Navy" });
    const before = await orgAuditCount(w, org.orgId);
    for (const name of ["Navy", "navy", "NAVY", " Navy "]) {
      const res = await admin.post(addUrl(o, s, divisionIdOf(season, "5th")), teamBody({ name }));
      expectError(res, 409, "name_taken");
      expect(fieldsOf(res.body), name).toEqual({ name: "taken" });
    }
    // also in the same division
    expectError(
      await admin.post(addUrl(o, s, divisionIdOf(season, "3rd-4th")), teamBody({ name: "navy" })),
      409,
      "name_taken",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(division(await seasonDetail(admin, o, s), "5th").teams).toEqual([]);
  });

  it("[US1-4, FR-001] a name held by an ARCHIVED team (another division, another case) is still taken", async () => {
    const { admin, season, o, s } = await withSeason("t1-taken-arch");
    const page = await addTeam(admin, o, s, divisionIdOf(season, "3rd-4th"), { name: "Gold" });
    const archived = await archiveTeam(admin, o, s, teamIdOf(page, "Gold"));
    expect(division(archived, "3rd-4th").teamCount).toBe(0);
    expectError(
      await admin.post(addUrl(o, s, divisionIdOf(season, "6th")), teamBody({ name: "gOLD" })),
      409,
      "name_taken",
    );
  });

  it("[FR-001] the same name in ANOTHER season of the org, and in another org, is fine", async () => {
    const mine = await withSeason("t1-name-a");
    const next = await createSeason(mine.admin, mine.o, { name: "Fall 2028" });
    const nextPage = await addDivision(mine.admin, mine.o, next.id, { name: "5th" });
    const theirs = await withSeason("t1-name-b");
    await addTeam(mine.admin, mine.o, mine.s, divisionIdOf(mine.season, "5th"), {
      name: "5th Navy",
    });
    const inNext = await addTeam(mine.admin, mine.o, next.id, divisionIdOf(nextPage, "5th"), {
      name: "5th Navy",
    });
    expect(activeNames(inNext, "5th")).toEqual(["5th Navy"]);
    const inTheirs = await addTeam(
      theirs.admin,
      theirs.o,
      theirs.s,
      divisionIdOf(theirs.season, "5th"),
      { name: "5th Navy" },
    );
    expect(activeNames(inTheirs, "5th")).toEqual(["5th Navy"]);
  });
});

describe("[US1-5, FR-002] at most 20 teams in a division, archived included", () => {
  it("the 21st team (with one of the 20 archived) is 409 team_limit; can.addTeam is true at 19 and false at 20; the division stays at 20", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-limit");
    const d = divisionIdOf(season, "3rd-4th");
    let page = season;
    for (let i = 1; i <= 19; i++) page = await addTeam(admin, o, s, d, { name: `Team ${i}` });
    expect(division(page, "3rd-4th").can.addTeam, "at 19").toBe(true);
    page = await addTeam(admin, o, s, d, { name: "Team 20" });
    expect(division(page, "3rd-4th").can.addTeam, "at 20").toBe(false);
    // archive one: still 20 in the division (archived count), so still no room (FR-002), but 19 active
    page = await archiveTeam(admin, o, s, teamIdOf(page, "Team 7"));
    expect(division(page, "3rd-4th").teamCount).toBe(19);
    expect(division(page, "3rd-4th").archivedTeamCount).toBe(1);
    expect(division(page, "3rd-4th").teams).toHaveLength(20);
    expect(division(page, "3rd-4th").can.addTeam, "20 with one archived").toBe(false);

    const before = await orgAuditCount(w, org.orgId);
    expectError(
      await admin.post(addUrl(o, s, d), teamBody({ name: "Team 21" })),
      409,
      "team_limit",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(division(await seasonDetail(admin, o, s), "3rd-4th").teams).toHaveLength(20);
    // the limit is per division: another division of the season still takes a team
    const other = await addTeam(admin, o, s, divisionIdOf(season, "5th"), { name: "Team 21" });
    expect(activeNames(other, "5th")).toEqual(["Team 21"]);
  }, 90_000);

  it("[FR-002] deleting a team makes room again", async () => {
    const { admin, season, o, s } = await withSeason("t1-limit-del");
    const d = divisionIdOf(season, "6th");
    let page = season;
    for (let i = 1; i <= 20; i++) page = await addTeam(admin, o, s, d, { name: `T${i}` });
    expect(division(page, "6th").can.addTeam).toBe(false);
    const del = parsed(
      await admin.post(`${sUrl(o, s)}/teams/${teamIdOf(page, "T3")}/delete`, {
        expectedVersion: 1,
      }),
      200,
      SeasonDetail,
    );
    expect(division(del, "6th").can.addTeam).toBe(true);
    const again = await addTeam(admin, o, s, d, { name: "T21" });
    expect(division(again, "6th").teams).toHaveLength(20);
  }, 90_000);
});

describe("[FR-001, spec Edge Cases] refusals by state and by path", () => {
  it("[Edge archived season] a team write in an archived season is 409 season_archived; can.addTeam is false; nothing changes", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-arch-season");
    const d = divisionIdOf(season, "5th");
    await addTeam(admin, o, s, d, { name: "Before" });
    const cur = await seasonDetail(admin, o, s);
    const archived = parsed(
      await admin.post(`${sUrl(o, s)}/archive`, { expectedVersion: cur.version }),
      200,
      SeasonDetail,
    );
    expect(division(archived, "5th").can.addTeam).toBe(false);
    expect(division(archived, "5th").teams[0]?.can).toEqual({
      edit: false,
      archive: false,
      delete: false,
      restore: false,
      addStaff: false,
    });
    const before = await orgAuditCount(w, org.orgId);
    expectError(
      await admin.post(addUrl(o, s, d), teamBody({ name: "After" })),
      409,
      "season_archived",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(activeNames(await seasonDetail(admin, o, s), "5th")).toEqual(["Before"]);
  });

  it("[FR-001, 410] an unknown season, an unknown division, and a division of another season of the org are 410 gone", async () => {
    const { org, admin, season, o, s } = await withSeason("t1-gone");
    const other = await createSeason(admin, o, { name: "Fall 2028" });
    const otherPage = await addDivision(admin, o, other.id, { name: "Only there" });
    const unknown = "00000000-0000-4000-8000-0000000000b1";
    const before = await orgAuditCount(w, org.orgId);
    expectError(await admin.post(addUrl(o, s, unknown), teamBody()), 410, "gone");
    expectError(
      await admin.post(addUrl(o, unknown, divisionIdOf(season, "5th")), teamBody()),
      410,
      "gone",
    );
    expectError(
      await admin.post(addUrl(o, s, divisionIdOf(otherPage, "Only there")), teamBody()),
      410,
      "gone",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("[FR-001] a malformed body (no id, a non-uuid id, no name, name not a string) is 422 validation_failed", async () => {
    const { admin, season, o, s } = await withSeason("t1-malformed");
    const url = addUrl(o, s, divisionIdOf(season, "5th"));
    for (const body of [
      { name: "No id" },
      { id: "not-a-uuid", name: "Bad id" },
      { id: teamBody().id },
      { id: teamBody().id, name: 7 },
    ])
      expectError(await admin.post(url, body), 422, "validation_failed");
  });

  it("[FR-001] the response is the whole SeasonDetail: other divisions and the season are present, version unchanged", async () => {
    const { admin, season, o, s } = await withSeason("t1-whole");
    const res = await admin.post(
      addUrl(o, s, divisionIdOf(season, "5th")),
      teamBody({ name: "X" }),
    );
    const page = parsed(res, 201, SeasonDetail);
    expect(page.divisions.map((d) => d.name)).toEqual(season.divisions.map((d) => d.name));
    expect(page.id).toBe(s);
  });
});
