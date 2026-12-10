// areas: teams
/**
 * [US2] Rename, move, archive, restore or delete a team (spec US2-1..7, FR-003, FR-004, FR-010, FR-012; contracts/api.md
 * "Teams" routes, "Errors", "Order of refusals on team routes"; data-model 5.3 and 6.2). Tests-first: the team routes and
 * migrations 30-34 do not exist yet. Each test has its own org.
 *
 * Fixture (the US2 independent test): "Fall 2027" with the four HCYFL divisions; 3rd-4th holds Navy, Gold and White, 5th holds
 * Navy and Gold. Names carry the division ("3rd-4th White") because they are unique in the season, not per division.
 * Version arithmetic (data-model 5.3): a team starts at 1 and goes up by one on a change to name, division or archived_at;
 * a no-op changes nothing.
 */
import { EditConflict, SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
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
const tUrl = (orgId: string, seasonId: string, teamId: string) =>
  `${sUrl(orgId, seasonId)}/teams/${teamId}`;
const fullName = (a: Actor) => `${a.firstName} ${a.lastName}`;
const fieldsOf = (b: unknown) => (b as { error: { fields?: Record<string, string> } }).error.fields;
const conflictOf = (body: unknown) =>
  EditConflict.parse((body as { error: { conflict: unknown } }).error.conflict);
const division = (s: SeasonDetail, name: string) => {
  const d = s.divisions.find((x) => x.name === name);
  expect(d, `division ${name}`).toBeDefined();
  return d as SeasonDetail["divisions"][number];
};
const team = (s: SeasonDetail, name: string) => {
  const t = s.divisions.flatMap((d) => d.teams).find((x) => x.name === name);
  expect(t, `team ${name}`).toBeDefined();
  return t as SeasonDetail["divisions"][number]["teams"][number];
};
const activeNames = (s: SeasonDetail, divName: string) =>
  division(s, divName)
    .teams.filter((t) => t.archived === null)
    .map((t) => t.name);

/** The US2 fixture. */
async function withTeams(tag: string) {
  const o = await newAdminOrg(w, tag);
  const season = await createSeason(o.admin, o.org.orgId, { name: "Fall 2027" });
  let page = season;
  for (const d of [
    { name: "3rd-4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
    { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
    { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
  ])
    page = await addDivision(o.admin, o.org.orgId, season.id, { ...d, basis: "grade" });
  const d34 = divisionIdOf(page, "3rd-4th");
  const d5 = divisionIdOf(page, "5th");
  for (const name of ["3rd-4th Navy", "3rd-4th Gold", "3rd-4th White"])
    page = await addTeam(o.admin, o.org.orgId, season.id, d34, { name });
  for (const name of ["5th Navy", "5th Gold"])
    page = await addTeam(o.admin, o.org.orgId, season.id, d5, { name });
  return {
    ...o,
    season: page,
    o: o.org.orgId,
    s: season.id,
    d34,
    d5,
    d6: divisionIdOf(page, "6th"),
  };
}
async function withTwoAdmins(tag: string) {
  const base = await withTeams(tag);
  const marcus = await w.signIn(`${tag}-marcus`);
  await addCoAdminWithMfa(base.admin, base.o, marcus);
  return { ...base, marcus };
}

const patch = (a: Actor, o: string, s: string, id: string, body: Record<string, unknown>) =>
  a.patch(tUrl(o, s, id), body);
const act = (a: Actor, o: string, s: string, id: string, action: string, expectedVersion: number) =>
  a.post(`${tUrl(o, s, id)}/${action}`, { expectedVersion });

describe("[US2-1, US2-2, US2-3, FR-003] rename, move, or both in one save", () => {
  it("[US2-3] rename only: the new name, version 2, one audit entry, one activity item with the name change", async () => {
    const { org, admin, season, o, s, d34 } = await withTeams("t2-rename");
    const id = teamIdOf(season, "3rd-4th Navy");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await patch(admin, o, s, id, { name: "3rd-4th Navy Blue", expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(team(page, "3rd-4th Navy Blue")).toMatchObject({ id, version: 2, divisionId: d34 });
    expect(activeNames(page, "3rd-4th")).toEqual([
      "3rd-4th Gold",
      "3rd-4th Navy Blue",
      "3rd-4th White",
    ]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "team.updated",
      season: { name: "Fall 2027" },
      division: { name: "3rd-4th" },
      team: { name: "3rd-4th Navy Blue" },
      changes: [{ field: "name", before: "3rd-4th Navy", after: "3rd-4th Navy Blue" }],
    });
  });

  it("[US2-2, US2-3] move only: gone from 3rd-4th's list, listed in 5th, counts follow, version 2, one entry with the division change", async () => {
    const { org, admin, season, o, s, d5 } = await withTeams("t2-move");
    const id = teamIdOf(season, "3rd-4th White");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await patch(admin, o, s, id, { divisionId: d5, expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(activeNames(page, "3rd-4th")).toEqual(["3rd-4th Gold", "3rd-4th Navy"]);
    expect(activeNames(page, "5th")).toEqual(["3rd-4th White", "5th Gold", "5th Navy"]);
    expect(division(page, "3rd-4th").teamCount).toBe(2);
    expect(division(page, "5th").teamCount).toBe(3);
    expect(page.teamCount).toBe(5); // the season total does not change on a move
    expect(team(page, "3rd-4th White")).toMatchObject({ divisionId: d5, version: 2 });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "team.updated",
      division: { name: "5th" },
      team: { name: "3rd-4th White" },
      changes: [{ field: "division", before: "3rd-4th", after: "5th" }],
    });
  });

  it("[US2 independent test 1, US2-3] rename AND move in one PATCH: 3rd-4th lists two, 5th lists three; ONE entry naming both changes, name first", async () => {
    const { org, admin, season, o, s, d5 } = await withTeams("t2-both");
    const id = teamIdOf(season, "3rd-4th White");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await patch(admin, o, s, id, { name: "5th White", divisionId: d5, expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(activeNames(page, "3rd-4th")).toEqual(["3rd-4th Gold", "3rd-4th Navy"]);
    expect(activeNames(page, "5th")).toEqual(["5th Gold", "5th Navy", "5th White"]);
    expect(team(page, "5th White").version, "one save is one version step").toBe(2);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect(await orgAuditCount(w, org.orgId, "team.updated")).toBe(1);
    const items = (await orgActivityItems(admin, org.orgId)).filter(
      (i) => i.action === "team.updated",
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      season: { name: "Fall 2027" },
      division: { name: "5th" },
      team: { name: "5th White" },
      changes: [
        { field: "name", before: "3rd-4th White", after: "5th White" },
        { field: "division", before: "3rd-4th", after: "5th" },
      ],
    });
  });

  it("[US2-2] a move changes no division's or season's version (the divisions' own versions are independent of their teams)", async () => {
    const { admin, season, o, s, d5 } = await withTeams("t2-move-ver");
    const page = parsed(
      await patch(admin, o, s, teamIdOf(season, "3rd-4th White"), {
        divisionId: d5,
        expectedVersion: 1,
      }),
      200,
      SeasonDetail,
    );
    expect(page.version).toBe(season.version);
    for (const d of ["3rd-4th", "5th"])
      expect(division(page, d).version, d).toBe(division(season, d).version);
  });

  it("[FR-003] a no-op PATCH (same name, same division) is 200, changes nothing and writes no entry", async () => {
    const { org, admin, season, o, s, d34 } = await withTeams("t2-noop");
    const id = teamIdOf(season, "3rd-4th Navy");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await patch(admin, o, s, id, { name: "3rd-4th Navy", divisionId: d34, expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(team(page, "3rd-4th Navy").version).toBe(1);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("[FR-003] a team can change only the CASE of its own name (it does not clash with itself); a name with spaces is trimmed", async () => {
    const { admin, season, o, s } = await withTeams("t2-case");
    const id = teamIdOf(season, "3rd-4th Navy");
    const page = parsed(
      await patch(admin, o, s, id, { name: "  3rd-4th NAVY ", expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(team(page, "3rd-4th NAVY").version).toBe(2);
  });

  it("[FR-003, US2-1] a rename to a name another team of the season holds (other division, other case, an archived team) is 409 name_taken with fields.name taken; nothing changes", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-taken");
    const id = teamIdOf(season, "3rd-4th White");
    // 5th Gold is archived: its name is still held
    expect((await act(admin, o, s, teamIdOf(season, "5th Gold"), "archive", 1)).status).toBe(200);
    const before = await orgAuditCount(w, org.orgId);
    for (const name of ["5th Navy", "5TH NAVY", "3rd-4th gold", "5th Gold"]) {
      const res = await patch(admin, o, s, id, { name, expectedVersion: 1 });
      expectError(res, 409, "name_taken");
      expect(fieldsOf(res.body), name).toEqual({ name: "taken" });
    }
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(team(await seasonDetail(admin, o, s), "3rd-4th White").version).toBe(1);
  });

  it("[FR-001, FR-003] validation: an empty or 41-character name, a body with neither field, a non-uuid divisionId and a missing expectedVersion are 422", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-422");
    const id = teamIdOf(season, "3rd-4th Navy");
    const before = await orgAuditCount(w, org.orgId);
    for (const body of [
      { name: "", expectedVersion: 1 },
      { name: "   ", expectedVersion: 1 },
      { name: "x".repeat(41), expectedVersion: 1 },
      { expectedVersion: 1 },
      { divisionId: "not-a-uuid", expectedVersion: 1 },
      { name: "Fine" },
      { name: "Fine", expectedVersion: 0 },
    ])
      expectError(await patch(admin, o, s, id, body), 422, "validation_failed");
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });
});

describe("[US2-2, FR-003] the move target", () => {
  it("[Edge, SM023 divisionId] a target division removed meanwhile is 410 gone with fields.divisionId gone; the team stays where it was", async () => {
    const { org, admin, season, o, s, d6, d34 } = await withTeams("t2-target-gone");
    const six = division(season, "6th");
    const removed = await admin.post(`${sUrl(o, s)}/divisions/${d6}/remove`, {
      expectedVersion: six.version,
    });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    const before = await orgAuditCount(w, org.orgId);
    const res = await patch(admin, o, s, teamIdOf(season, "3rd-4th Navy"), {
      divisionId: d6,
      expectedVersion: 1,
    });
    expectError(res, 410, "gone");
    expect(fieldsOf(res.body)).toEqual({ divisionId: "gone" });
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(team(await seasonDetail(admin, o, s), "3rd-4th Navy").divisionId).toBe(d34);
  });

  it("[FR-003, spec Edge 'another season'] a target division of ANOTHER season of the org is 422 validation_failed; nothing changes", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-target-season");
    const other = await createSeason(admin, o, { name: "Fall 2028" });
    const otherPage = await addDivision(admin, o, other.id, { name: "Elsewhere" });
    const before = await orgAuditCount(w, org.orgId);
    const res = await patch(admin, o, s, teamIdOf(season, "3rd-4th Navy"), {
      divisionId: divisionIdOf(otherPage, "Elsewhere"),
      expectedVersion: 1,
    });
    expectError(res, 422, "validation_failed");
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(division(await seasonDetail(admin, o, s), "3rd-4th").teamCount).toBe(3);
    expect(division(await seasonDetail(admin, o, other.id), "Elsewhere").teams).toEqual([]);
  });

  it("[Changed after approval: full target] a move into a division with 20 teams (one archived) is 409 team_limit; a taken name is refused first (name_taken before team_limit)", async () => {
    const { org, admin, season, o, s, d6, d34 } = await withTeams("t2-target-full");
    for (let i = 1; i <= 20; i++) await addTeam(admin, o, s, d6, { name: `Six ${i}` });
    const full = await seasonDetail(admin, o, s);
    expect((await act(admin, o, s, teamIdOf(full, "Six 20"), "archive", 1)).status).toBe(200); // archived still counts
    const id = teamIdOf(season, "3rd-4th Navy");
    const before = await orgAuditCount(w, org.orgId);
    // data-model 6.2 step 6 order: name_taken, then team_limit
    expectError(
      await patch(admin, o, s, id, { name: "5th Navy", divisionId: d6, expectedVersion: 1 }),
      409,
      "name_taken",
    );
    expectError(
      await patch(admin, o, s, id, { divisionId: d6, expectedVersion: 1 }),
      409,
      "team_limit",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    const after = await seasonDetail(admin, o, s);
    expect(division(after, "6th").teams).toHaveLength(20);
    expect(division(after, "3rd-4th").teamCount).toBe(3);
    // moving OUT of the full division is fine
    const out = parsed(
      await patch(admin, o, s, teamIdOf(after, "Six 1"), { divisionId: d34, expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    expect(division(out, "6th").teams).toHaveLength(19);
  }, 90_000);
});

describe("[US2-4, US2-5, US2-6, FR-004] archive, restore, delete", () => {
  it("[US2-4] archive: off the division's active list and count, 'Archived teams (N)' count up, the season total down; read-only flags; archived by the admin", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-archive");
    const id = teamIdOf(season, "5th Gold");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(await act(admin, o, s, id, "archive", 1), 200, SeasonDetail);
    expect(activeNames(page, "5th")).toEqual(["5th Navy"]);
    expect(division(page, "5th").teamCount).toBe(1);
    expect(division(page, "5th").archivedTeamCount).toBe(1);
    expect(page.teamCount).toBe(4); // 5 active before, 4 after
    const t = team(page, "5th Gold");
    expect(t.version).toBe(2);
    expect(t.archived).toMatchObject({ by: { name: fullName(admin), isMe: true } });
    expect(typeof t.archived?.at).toBe("string");
    expect(t.can).toEqual({
      edit: false,
      archive: false,
      delete: false,
      restore: true,
      addStaff: false,
    });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "team.archived",
      season: { name: "Fall 2027" },
      team: { name: "5th Gold" },
    });
  });

  it("[US2-5] restore: back on the Teams card and in the counts, version 3, archived null; one entry", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-restore");
    const id = teamIdOf(season, "5th Gold");
    await act(admin, o, s, id, "archive", 1);
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(await act(admin, o, s, id, "restore", 2), 200, SeasonDetail);
    expect(activeNames(page, "5th")).toEqual(["5th Gold", "5th Navy"]);
    expect(division(page, "5th").archivedTeamCount).toBe(0);
    expect(page.teamCount).toBe(5);
    expect(team(page, "5th Gold")).toMatchObject({
      version: 3,
      archived: null,
      can: { edit: true, archive: true, delete: true, restore: false },
    });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "team.restored",
      team: { name: "5th Gold" },
    });
  });

  it("[US2-6] delete a team that isn't archived: gone from the page and the counts (200 with the season); one entry", async () => {
    const { org, admin, season, o, s, d6 } = await withTeams("t2-delete");
    const id = teamIdOf(season, "3rd-4th White");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(await act(admin, o, s, id, "delete", 1), 200, SeasonDetail);
    expect(division(page, "3rd-4th").teams.map((t) => t.name)).toEqual([
      "3rd-4th Gold",
      "3rd-4th Navy",
    ]);
    expect(page.teamCount).toBe(4);
    expect(await w.sql("select 1 from app.team where id = $1", [id])).toEqual([]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "team.deleted",
      season: { name: "Fall 2027" },
      team: { name: "3rd-4th White" },
      division: { name: "3rd-4th" },
    });
    // the name is free again
    expect(
      division(await addTeam(admin, o, s, d6, { name: "3rd-4th White" }), "6th").teamCount,
    ).toBe(1);
  });

  it("[US2 independent test 2-4] the walk: archive 5th Gold, restore it, delete 5th White (after a move); each step wrote exactly one line", async () => {
    const { org, admin, season, o, s, d5 } = await withTeams("t2-walk");
    const before = (await orgActivityItems(admin, org.orgId)).length;
    let page = parsed(
      await patch(admin, o, s, teamIdOf(season, "3rd-4th White"), {
        name: "5th White",
        divisionId: d5,
        expectedVersion: 1,
      }),
      200,
      SeasonDetail,
    );
    page = parsed(
      await act(admin, o, s, teamIdOf(page, "5th Gold"), "archive", 1),
      200,
      SeasonDetail,
    );
    page = parsed(
      await act(admin, o, s, teamIdOf(page, "5th Gold"), "restore", 2),
      200,
      SeasonDetail,
    );
    page = parsed(
      await act(admin, o, s, teamIdOf(page, "5th White"), "delete", 2),
      200,
      SeasonDetail,
    );
    const items = await orgActivityItems(admin, org.orgId);
    expect(items).toHaveLength(before + 4);
    expect(items.slice(0, 4).map((i) => i.action)).toEqual([
      "team.deleted",
      "team.restored",
      "team.archived",
      "team.updated",
    ]);
    expect(activeNames(page, "5th")).toEqual(["5th Gold", "5th Navy"]);
  });

  it("[US2-6, FR-004, SM030] deleting an ARCHIVED team is 409 team_archived (restore first); after the restore it deletes", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-del-arch");
    const id = teamIdOf(season, "5th Gold");
    await act(admin, o, s, id, "archive", 1);
    const before = await orgAuditCount(w, org.orgId);
    expectError(await act(admin, o, s, id, "delete", 2), 409, "team_archived");
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(team(await seasonDetail(admin, o, s), "5th Gold").archived).not.toBeNull();
    await act(admin, o, s, id, "restore", 2);
    expect((await act(admin, o, s, id, "delete", 3)).status).toBe(200);
  });

  it("[FR-004, SM030] an archived team is read-only: rename, move and archive again are 409 team_archived; nothing changes", async () => {
    const { org, admin, season, o, s, d5, d6 } = await withTeams("t2-ro");
    const id = teamIdOf(season, "5th Gold");
    await act(admin, o, s, id, "archive", 1);
    const before = await orgAuditCount(w, org.orgId);
    expectError(
      await patch(admin, o, s, id, { name: "Renamed", expectedVersion: 2 }),
      409,
      "team_archived",
    );
    expectError(
      await patch(admin, o, s, id, { divisionId: d6, expectedVersion: 2 }),
      409,
      "team_archived",
    );
    expectError(await act(admin, o, s, id, "archive", 2), 409, "team_archived");
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(team(await seasonDetail(admin, o, s), "5th Gold")).toMatchObject({
      version: 2,
      divisionId: d5,
    });
  });

  it("[FR-004, 422] restoring a team that isn't archived is 422 validation_failed", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-restore-active");
    const before = await orgAuditCount(w, org.orgId);
    expectError(
      await act(admin, o, s, teamIdOf(season, "5th Gold"), "restore", 1),
      422,
      "validation_failed",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("[FR-004, 422] archive, restore and delete need an expectedVersion: a missing or zero one is 422", async () => {
    const { admin, season, o, s } = await withTeams("t2-needver");
    const id = teamIdOf(season, "5th Gold");
    for (const action of ["archive", "restore", "delete"])
      for (const body of [{}, { expectedVersion: 0 }])
        expectError(
          await admin.post(`${tUrl(o, s, id)}/${action}`, body),
          422,
          "validation_failed",
        );
  });
});

describe("[Edge archived season, FR-001, FR-004] every team write in an archived season is 409 season_archived", () => {
  it("rename, move, archive, delete and (for an archived team) restore are refused; the order is edit_conflict, then season_archived, then team_archived", async () => {
    const { org, admin, season, o, s, d5 } = await withTeams("t2-arch-season");
    const live = teamIdOf(season, "3rd-4th Navy");
    const shelved = teamIdOf(season, "5th Gold");
    await act(admin, o, s, shelved, "archive", 1);
    const cur = await seasonDetail(admin, o, s);
    expect(
      (await admin.post(`${sUrl(o, s)}/archive`, { expectedVersion: cur.version })).status,
    ).toBe(200);
    const before = await orgAuditCount(w, org.orgId);
    expectError(
      await patch(admin, o, s, live, { name: "X", expectedVersion: 1 }),
      409,
      "season_archived",
    );
    expectError(
      await patch(admin, o, s, live, { divisionId: d5, expectedVersion: 1 }),
      409,
      "season_archived",
    );
    expectError(await act(admin, o, s, live, "archive", 1), 409, "season_archived");
    expectError(await act(admin, o, s, live, "delete", 1), 409, "season_archived");
    expectError(await act(admin, o, s, shelved, "restore", 2), 409, "season_archived");
    // archived season AND archived team: SM026 comes before SM030 (data-model 6.2 step 4)
    expectError(
      await patch(admin, o, s, shelved, { name: "Y", expectedVersion: 2 }),
      409,
      "season_archived",
    );
    expectError(await act(admin, o, s, shelved, "delete", 2), 409, "season_archived");
    // a stale version beats it: edit_conflict is step 3
    expectError(
      await patch(admin, o, s, live, { name: "X", expectedVersion: 99 }),
      409,
      "edit_conflict",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    const after = await seasonDetail(admin, o, s);
    expect(team(after, "3rd-4th Navy").can).toEqual({
      edit: false,
      archive: false,
      delete: false,
      restore: false,
      addStaff: false,
    });
    expect(team(after, "5th Gold").can).toEqual({
      edit: false,
      archive: false,
      delete: false,
      restore: false,
      addStaff: false,
    });
  });
});

describe("[US2-7, FR-012] two admins editing the same team", () => {
  it("[US2-7] a stale save is 409 edit_conflict naming the other admin, with the current page holding the team; the stale values are not applied", async () => {
    const { org, admin, marcus, season, o, s } = await withTwoAdmins("t2-conf");
    const id = teamIdOf(season, "3rd-4th Navy");
    // Dana has the form open at version 1; Marcus renames first
    const marcusPage = parsed(
      await patch(marcus, o, s, id, { name: "3rd-4th Navy Blue", expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    const before = await orgAuditCount(w, org.orgId);
    const res = await patch(admin, o, s, id, { name: "Dana's name", expectedVersion: 1 });
    expectError(res, 409, "edit_conflict");
    const c = conflictOf(res.body);
    expect(c.changedBy).toEqual({ name: fullName(marcus), isMe: false });
    // contracts: changedBy/changedAt are the TEAM's updatedBy/updatedAt
    expect(c.changedAt).toBe(team(marcusPage, "3rd-4th Navy Blue").updatedAt);
    // isMe is per viewer, so compare with what the refused admin reads
    expect(c.current).toEqual(await seasonDetail(admin, o, s));
    expect(team(c.current, "3rd-4th Navy Blue")).toMatchObject({ id, version: 2 });
    expect(c.current.divisions.flatMap((d) => d.teams).some((t) => t.name === "Dana's name")).toBe(
      false,
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    // retrying on the current version works
    const retry = parsed(
      await patch(admin, o, s, id, { name: "Dana's name", expectedVersion: 2 }),
      200,
      SeasonDetail,
    );
    expect(team(retry, "Dana's name").version).toBe(3);
  });

  it("[US2-7] the conflict says isMe true when the last change was the caller's own (a second phone)", async () => {
    const { admin, season, o, s } = await withTwoAdmins("t2-conf-me");
    const id = teamIdOf(season, "3rd-4th Navy");
    await patch(admin, o, s, id, { name: "Changed once", expectedVersion: 1 });
    const res = await patch(admin, o, s, id, { name: "Changed twice", expectedVersion: 1 });
    expectError(res, 409, "edit_conflict");
    expect(conflictOf(res.body).changedBy).toEqual({ name: fullName(admin), isMe: true });
  });

  it("[US2-7] the conflict is the team's, not the division's or season's: another admin editing the DIVISION (or a sibling team) does not make a team save stale", async () => {
    const { admin, marcus, season, o, s, d34 } = await withTwoAdmins("t2-conf-indep");
    const id = teamIdOf(season, "3rd-4th Navy");
    const d = division(season, "3rd-4th");
    expect(
      (
        await marcus.patch(`${sUrl(o, s)}/divisions/${d34}`, {
          weightLimitLb: 105,
          expectedVersion: d.version,
        })
      ).status,
    ).toBe(200);
    await patch(marcus, o, s, teamIdOf(season, "3rd-4th Gold"), {
      name: "Sibling renamed",
      expectedVersion: 1,
    });
    const ok = await patch(admin, o, s, id, { name: "Mine", expectedVersion: 1 });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it("[US2-7, FR-012] stale archive, restore and delete are all 409 edit_conflict naming the other admin, and change nothing", async () => {
    const { org, admin, marcus, season, o, s } = await withTwoAdmins("t2-conf-all");
    const a = teamIdOf(season, "3rd-4th Navy"); // will be archived by Dana at v1 after Marcus renamed it
    const b = teamIdOf(season, "3rd-4th Gold"); // delete
    const c = teamIdOf(season, "5th Gold"); // restore, after Marcus archived and restored it elsewhere
    await patch(marcus, o, s, a, { name: "Marcus A", expectedVersion: 1 });
    await patch(marcus, o, s, b, { name: "Marcus B", expectedVersion: 1 });
    await act(marcus, o, s, c, "archive", 1); // v2, archived
    await act(admin, o, s, c, "restore", 2); // Dana restores: v3
    await act(marcus, o, s, c, "archive", 3); // v4, archived again; Dana still thinks v2
    const before = await orgAuditCount(w, org.orgId);
    for (const [name, res] of [
      ["archive", await act(admin, o, s, a, "archive", 1)],
      ["delete", await act(admin, o, s, b, "delete", 1)],
      ["restore", await act(admin, o, s, c, "restore", 2)],
    ] as const) {
      expectError(res, 409, "edit_conflict");
      expect(conflictOf(res.body).changedBy?.name, name).toBe(fullName(marcus));
    }
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    const now = await seasonDetail(admin, o, s);
    expect(team(now, "Marcus A").archived).toBeNull();
    expect(team(now, "Marcus B")).toBeDefined();
    expect(team(now, "5th Gold").archived).not.toBeNull();
  });

  it("[US2-7, order] on an archived team a stale version is edit_conflict, not team_archived (edit_conflict is checked first)", async () => {
    const { admin, season, o, s } = await withTwoAdmins("t2-conf-order");
    const id = teamIdOf(season, "5th Gold");
    await act(admin, o, s, id, "archive", 1);
    expectError(
      await patch(admin, o, s, id, { name: "Late", expectedVersion: 1 }),
      409,
      "edit_conflict",
    );
    expectError(await act(admin, o, s, id, "delete", 1), 409, "edit_conflict");
  });
});

describe("[US2, spec Edge 'removed by someone else'] a team that is no longer there is 410 gone", () => {
  it("edit, archive, restore and delete of a deleted team (current or stale version) are 410; so is an unknown team id", async () => {
    const { org, admin, season, o, s } = await withTeams("t2-gone");
    const id = teamIdOf(season, "3rd-4th White");
    expect((await act(admin, o, s, id, "delete", 1)).status).toBe(200);
    const before = await orgAuditCount(w, org.orgId);
    expectError(await patch(admin, o, s, id, { name: "Late", expectedVersion: 1 }), 410, "gone");
    expectError(await patch(admin, o, s, id, { name: "Late", expectedVersion: 7 }), 410, "gone");
    for (const action of ["archive", "restore", "delete"])
      expectError(await act(admin, o, s, id, action, 1), 410, "gone");
    const unknown = "00000000-0000-4000-8000-0000000000c1";
    expectError(
      await patch(admin, o, s, unknown, { name: "Late", expectedVersion: 1 }),
      410,
      "gone",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("a team id of another season of the same org, under this season's path, is 410 (requireTeamInSeason)", async () => {
    const { admin, season, o, s } = await withTeams("t2-gone-season");
    const other = await createSeason(admin, o, { name: "Fall 2028" });
    const otherPage = await addDivision(admin, o, other.id, { name: "Elsewhere" });
    const theirs = teamIdOf(
      await addTeam(admin, o, other.id, divisionIdOf(otherPage, "Elsewhere"), {
        name: "Elsewhere Navy",
      }),
      "Elsewhere Navy",
    );
    expectError(
      await patch(admin, o, s, theirs, { name: "Hijack", expectedVersion: 1 }),
      410,
      "gone",
    );
    for (const action of ["archive", "delete"])
      expectError(await act(admin, o, s, theirs, action, 1), 410, "gone");
    expect(team(await seasonDetail(admin, o, other.id), "Elsewhere Navy").version).toBe(1);
    expect(season.teamCount).toBe(5);
  });
});
