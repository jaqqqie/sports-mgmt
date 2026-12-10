// areas: teams, seasons
/**
 * [US3] Divisions once they have teams (spec US3-1..3, FR-006, FR-007, SC-006; contracts/api.md "Errors" row
 * division_not_empty, "Changed 004 routes", "Order of refusals"; data-model 5.3 and 6.2 `remove_division`).
 * Tests-first: the team routes and migrations 30-34 do not exist yet. Each test has its own org.
 *
 * Fixture (the US3 independent test): "Fall 2027" where 3rd-4th has 2 active teams and 1 archived team (3 in all) and
 * 6th has none; 5th is the move target.
 */
import { SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  addDivision,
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
const tUrl = (o: string, s: string, id: string) => `${sUrl(o, s)}/teams/${id}`;
const dUrl = (o: string, s: string, id: string) => `${sUrl(o, s)}/divisions/${id}`;
const division = (s: SeasonDetail, name: string) => {
  const d = s.divisions.find((x) => x.name === name);
  expect(d, `division ${name}`).toBeDefined();
  return d as SeasonDetail["divisions"][number];
};
const teamCountOf = (body: unknown) => (body as { error: { teamCount?: number } }).error.teamCount;

async function withTeams(tag: string) {
  const ctx = await newAdminOrg(w, tag);
  const o = ctx.org.orgId;
  const season = await createSeason(ctx.admin, o, { name: "Fall 2027" });
  let page = season;
  for (const d of [
    { name: "3rd-4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
    { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
    { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
  ])
    page = await addDivision(ctx.admin, o, season.id, { ...d, basis: "grade" });
  const d34 = divisionIdOf(page, "3rd-4th");
  for (const name of ["3rd-4th Navy", "3rd-4th Gold", "3rd-4th White"])
    page = await addTeam(ctx.admin, o, season.id, d34, { name });
  const s = season.id;
  page = parsed(
    await ctx.admin.post(`${tUrl(o, s, teamIdOf(page, "3rd-4th White"))}/archive`, {
      expectedVersion: 1,
    }),
    200,
    SeasonDetail,
  );
  return {
    ...ctx,
    o,
    s,
    season: page,
    d34,
    d5: divisionIdOf(page, "5th"),
    d6: divisionIdOf(page, "6th"),
  };
}

describe("[US3-1, FR-007, SC-006] removing a division that has teams is refused with the count", () => {
  it("2 active + 1 archived teams: 409 division_not_empty with error.teamCount 3 (archived count); the division, its teams and the audit log are untouched", async () => {
    const { org, admin, season, o, s, d34 } = await withTeams("t3-refuse");
    const v = division(season, "3rd-4th").version;
    const before = await orgAuditCount(w, org.orgId);
    const res = await admin.post(`${dUrl(o, s, d34)}/remove`, { expectedVersion: v });
    expectError(res, 409, "division_not_empty");
    expect(teamCountOf(res.body)).toBe(3);
    expect((res.body as { error: { message: string } }).error.message).toBe(
      "Move or delete this division's teams before removing it.",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(await seasonDetail(admin, o, s)).toEqual(season);
    expect(division(season, "3rd-4th").teams).toHaveLength(3);
  });

  it("[SC-006] the refusal holds with a current version (a stale app view that still thinks the division is empty): teams added by another admin do not bump the division's version", async () => {
    const o = await newAdminOrg(w, "t3-stale-view");
    const marcus = await w.signIn("t3-stale-view-marcus");
    await addCoAdminWithMfa(o.admin, o.org.orgId, marcus);
    const season = await createSeason(o.admin, o.org.orgId, { name: "Fall 2027" });
    const page = await addDivision(o.admin, o.org.orgId, season.id, { name: "6th" });
    const d = page.divisions[0];
    expect(d?.can.remove).toBe(true);
    expect(d?.teams).toEqual([]);
    // Marcus adds a team; Dana's phone still shows the empty division at the same version
    const withTeam = await addTeam(marcus, o.org.orgId, season.id, d?.id as string, {
      name: "6th Navy",
    });
    expect(division(withTeam, "6th").version).toBe(d?.version);
    const res = await o.admin.post(`${dUrl(o.org.orgId, season.id, d?.id as string)}/remove`, {
      expectedVersion: d?.version,
    });
    expectError(res, 409, "division_not_empty");
    expect(teamCountOf(res.body)).toBe(1);
    expect(division(await seasonDetail(o.admin, o.org.orgId, season.id), "6th").teams).toHaveLength(
      1,
    );
  });

  it("[SC-006] one archived team alone is enough: teamCount 1, and the division is not removed", async () => {
    const { admin, season, o, s, d6 } = await withTeams("t3-one-arch");
    const page = await addTeam(admin, o, s, d6, { name: "6th Gold" });
    await admin.post(`${tUrl(o, s, teamIdOf(page, "6th Gold"))}/archive`, { expectedVersion: 1 });
    expect(division(await seasonDetail(admin, o, s), "6th").teamCount).toBe(0); // no ACTIVE team
    const res = await admin.post(`${dUrl(o, s, d6)}/remove`, {
      expectedVersion: division(season, "6th").version,
    });
    expectError(res, 409, "division_not_empty");
    expect(teamCountOf(res.body)).toBe(1);
  });

  it("[order of refusals] a stale version is edit_conflict (before division_not_empty); an archived season is season_archived (before division_not_empty)", async () => {
    const { admin, season, o, s, d34 } = await withTeams("t3-order");
    expectError(
      await admin.post(`${dUrl(o, s, d34)}/remove`, { expectedVersion: 99 }),
      409,
      "edit_conflict",
    );
    const cur = await seasonDetail(admin, o, s);
    expect(
      (await admin.post(`${sUrl(o, s)}/archive`, { expectedVersion: cur.version })).status,
    ).toBe(200);
    expectError(
      await admin.post(`${dUrl(o, s, d34)}/remove`, {
        expectedVersion: division(season, "3rd-4th").version,
      }),
      409,
      "season_archived",
    );
  });

  it("[Edge, add vs remove race, sequential outcomes] a team added first makes the removal refused; a removal first makes the add 410 gone", async () => {
    const { admin, season, o, s, d6 } = await withTeams("t3-race");
    const v = division(season, "6th").version;
    // removal first: the empty 6th goes, then an add into it is refused ("This division was removed.")
    expect((await admin.post(`${dUrl(o, s, d6)}/remove`, { expectedVersion: v })).status).toBe(200);
    expectError(
      await admin.post(`${dUrl(o, s, d6)}/teams`, teamBody({ name: "Too late" })),
      410,
      "gone",
    );
    expect(
      await w.sql("select 1 from app.team where name = 'Too late' and season_id = $1", [s]),
    ).toEqual([]);
  });
});

describe("[US3-1, US3-2, FR-007] once the division is empty, removing works as in 004", () => {
  it("[US3 independent test 2] 6th (no teams) removes: 200 with the season page, which no longer lists it; one division.removed entry", async () => {
    const { org, admin, season, o, s, d6 } = await withTeams("t3-remove-empty");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await admin.post(`${dUrl(o, s, d6)}/remove`, {
        expectedVersion: division(season, "6th").version,
      }),
      200,
      SeasonDetail,
    );
    expect(page.divisions.map((d) => d.name)).toEqual(["3rd-4th", "5th"]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]?.action).toBe("division.removed");
  });

  it("[FR-007] after deleting the two active teams and restoring-then-deleting the archived one, the removal succeeds", async () => {
    const { admin, season, o, s, d34 } = await withTeams("t3-drain");
    const navy = teamIdOf(season, "3rd-4th Navy");
    const gold = teamIdOf(season, "3rd-4th Gold");
    const white = teamIdOf(season, "3rd-4th White"); // archived in the fixture: version 2
    const v = division(season, "3rd-4th").version;
    const stillRefused = async (n: number) => {
      const res = await admin.post(`${dUrl(o, s, d34)}/remove`, { expectedVersion: v });
      expectError(res, 409, "division_not_empty");
      expect(teamCountOf(res.body)).toBe(n);
    };
    expect((await admin.post(`${tUrl(o, s, navy)}/delete`, { expectedVersion: 1 })).status).toBe(
      200,
    );
    await stillRefused(2);
    expect((await admin.post(`${tUrl(o, s, gold)}/delete`, { expectedVersion: 1 })).status).toBe(
      200,
    );
    await stillRefused(1); // only the archived team is left, and it still counts
    expectError(
      await admin.post(`${tUrl(o, s, white)}/delete`, { expectedVersion: 2 }),
      409,
      "team_archived",
    );
    expect((await admin.post(`${tUrl(o, s, white)}/restore`, { expectedVersion: 2 })).status).toBe(
      200,
    );
    expect((await admin.post(`${tUrl(o, s, white)}/delete`, { expectedVersion: 3 })).status).toBe(
      200,
    );
    const page = parsed(
      await admin.post(`${dUrl(o, s, d34)}/remove`, { expectedVersion: v }),
      200,
      SeasonDetail,
    );
    expect(page.divisions.map((d) => d.name)).toEqual(["5th", "6th"]);
  });

  it("[US3-1 'move them to another division'] moving all three teams (the archived one restored first) to 5th empties 3rd-4th, and it removes", async () => {
    const { admin, season, o, s, d34, d5 } = await withTeams("t3-move-out");
    const v = division(season, "3rd-4th").version;
    const white = teamIdOf(season, "3rd-4th White");
    await admin.post(`${tUrl(o, s, white)}/restore`, { expectedVersion: 2 });
    for (const [name, version] of [
      ["3rd-4th Navy", 1],
      ["3rd-4th Gold", 1],
      ["3rd-4th White", 3],
    ] as const)
      expect(
        (
          await admin.patch(tUrl(o, s, teamIdOf(season, name)), {
            divisionId: d5,
            expectedVersion: version,
          })
        ).status,
        name,
      ).toBe(200);
    const page = parsed(
      await admin.post(`${dUrl(o, s, d34)}/remove`, { expectedVersion: v }),
      200,
      SeasonDetail,
    );
    expect(division(page, "5th").teamCount).toBe(3);
    expect(page.divisions.some((d) => d.name === "3rd-4th")).toBe(false);
  });

  it("[FR-007, can.remove] can.remove stays true while the division has teams (the app refuses with the count), and is false in an archived season", async () => {
    const { admin, season, o, s } = await withTeams("t3-can");
    expect(division(season, "3rd-4th").can.remove).toBe(true);
    const cur = await seasonDetail(admin, o, s);
    const archived = parsed(
      await admin.post(`${sUrl(o, s)}/archive`, { expectedVersion: cur.version }),
      200,
      SeasonDetail,
    );
    expect(division(archived, "3rd-4th").can).toMatchObject({
      remove: false,
      edit: false,
      addTeam: false,
    });
  });
});

describe("[US3-3, FR-006] editing a division with teams, and versions that are independent", () => {
  it("[US3 independent test 3] editing 3rd-4th's grade range from the API changes the division and keeps its teams; the division's version goes up, the teams' do not", async () => {
    const { org, admin, season, o, s, d34 } = await withTeams("t3-edit");
    const d = division(season, "3rd-4th");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await admin.patch(dUrl(o, s, d34), {
        basis: "grade",
        rangeFrom: 3,
        rangeTo: 5,
        expectedVersion: d.version,
      }),
      200,
      SeasonDetail,
    );
    const edited = division(page, "3rd-4th");
    expect(edited).toMatchObject({
      rangeFrom: 3,
      rangeTo: 5,
      version: d.version + 1,
      teamCount: 2,
      archivedTeamCount: 1,
    });
    expect(edited.teams).toEqual(d.teams);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]?.action).toBe("division.updated");
  });

  it("[plan: versions independent] team writes never make a division edit stale: a division save with the version read before several team writes still succeeds", async () => {
    const { admin, season, o, s, d34, d5 } = await withTeams("t3-indep");
    const d = division(season, "3rd-4th");
    await addTeam(admin, o, s, d34, { name: "3rd-4th Silver" });
    await admin.patch(tUrl(o, s, teamIdOf(season, "3rd-4th Navy")), {
      divisionId: d5,
      expectedVersion: 1,
    });
    await admin.post(`${tUrl(o, s, teamIdOf(season, "3rd-4th Gold"))}/archive`, {
      expectedVersion: 1,
    });
    const res = await admin.patch(dUrl(o, s, d34), {
      weightLimitLb: 105,
      expectedVersion: d.version,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // and the reverse: a division edit does not make a team save stale
    const ok = await admin.patch(tUrl(o, s, teamIdOf(season, "3rd-4th Navy")), {
      name: "3rd-4th Navy Blue",
      expectedVersion: 2,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });
});
