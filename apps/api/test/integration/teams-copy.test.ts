// areas: teams, seasons
/**
 * [US4] Carry teams into next season (spec US4-1..4, FR-008, FR-010, FR-011; contracts/api.md "CopySource gains",
 * "SeasonCreateRequest (changed)", "Changed 004 routes"; data-model 3.4 `season.created` and 6.2 `create_season`).
 * Tests-first: the team routes and migrations 30-34 do not exist yet. Each test has its own org.
 *
 * Fixture (the US4 independent test): "Fall 2027" with the four HCYFL divisions, EIGHT active teams
 *   K-2nd: 2, 3rd-4th: 3, 5th: 2, 6th: 1   (2 + 3 + 2 + 1 = 8)
 * and ONE archived team ("5th Silver", in 5th), which is never copied or counted.
 */
import { CopySourcesResponse, SeasonDetail } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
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
  seasonBody,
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

const seasonsUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/seasons`;
const copySources = async (admin: Actor, orgId: string) =>
  parsed(await admin.get(`${seasonsUrl(orgId)}/copy-sources`), 200, CopySourcesResponse);
/** division name -> its active team names, in page order */
const layout = (s: SeasonDetail) =>
  Object.fromEntries(
    s.divisions.map((d) => [d.name, d.teams.filter((t) => t.archived === null).map((t) => t.name)]),
  );

const TEAMS: Record<string, string[]> = {
  "K-2nd": ["K-2nd Gold", "K-2nd Navy"],
  "3rd-4th": ["3rd-4th Gold", "3rd-4th Navy", "3rd-4th White"],
  "5th": ["5th Gold", "5th Navy"],
  "6th": ["6th Navy"],
};

async function withSource(tag: string) {
  const ctx = await newAdminOrg(w, tag);
  const o = ctx.org.orgId;
  const src = await createSeason(ctx.admin, o, { name: "Fall 2027" });
  let page = await addHcyflDivisions(ctx.admin, o, src.id);
  for (const [dName, names] of Object.entries(TEAMS))
    for (const name of names)
      page = await addTeam(ctx.admin, o, src.id, divisionIdOf(page, dName), { name });
  page = await addTeam(ctx.admin, o, src.id, divisionIdOf(page, "5th"), { name: "5th Silver" });
  page = parsed(
    await ctx.admin.post(
      `${seasonsUrl(o)}/${src.id}/teams/${teamIdOf(page, "5th Silver")}/archive`,
      {
        expectedVersion: 1,
      },
    ),
    200,
    SeasonDetail,
  );
  expect(page.teamCount, "the fixture has eight ACTIVE teams").toBe(8);
  return { ...ctx, o, src: page };
}

describe("[US4-1, US4-2, FR-008] copy-sources show the active team counts", () => {
  it("[US4-1] the source's teamCount is 8 (the archived team is not counted), per division 2/3/2/1, in the divisions' FR-008 order", async () => {
    const { admin, o, src } = await withSource("t4-src");
    const r = await copySources(admin, o);
    expect(r.items).toHaveLength(1);
    const item = r.items[0];
    expect(item?.id).toBe(src.id);
    expect(item?.teamCount).toBe(8);
    expect(item?.divisions.map((d) => [d.name, d.teamCount])).toEqual([
      ["K-2nd", 2],
      ["3rd-4th", 3],
      ["5th", 2],
      ["6th", 1],
    ]);
    expect(Object.keys(item?.divisions[0] ?? {}).sort(), "the 004 fields plus teamCount").toEqual([
      "basis",
      "name",
      "rangeFrom",
      "rangeTo",
      "teamCount",
      "weightLimitLb",
    ]);
  });

  it("[US4-2] a source with no active teams (none at all, or only an archived one) has teamCount 0 and per-division 0, so the checkbox is not offered", async () => {
    const { admin, o } = await newAdminOrg(w, "t4-src-none").then((c) => ({
      ...c,
      o: c.org.orgId,
    }));
    const bare = await createSeason(admin, o, {
      name: "Bare",
      startDate: "2020-08-03",
      endDate: "2020-11-14",
    });
    await addDivision(admin, o, bare.id, { name: "7th" });
    const shelved = await createSeason(admin, o, {
      name: "Shelved",
      startDate: "2021-08-03",
      endDate: "2021-11-14",
    });
    const page = await addDivision(admin, o, shelved.id, { name: "8th" });
    const withTeam = await addTeam(admin, o, shelved.id, divisionIdOf(page, "8th"), {
      name: "8th Navy",
    });
    await admin.post(
      `${seasonsUrl(o)}/${shelved.id}/teams/${teamIdOf(withTeam, "8th Navy")}/archive`,
      {
        expectedVersion: 1,
      },
    );
    const r = await copySources(admin, o);
    expect(r.items.map((i) => [i.name, i.teamCount])).toEqual([
      ["Shelved", 0],
      ["Bare", 0],
    ]);
    for (const i of r.items) for (const d of i.divisions) expect(d.teamCount).toBe(0);
  });

  it("[US4-1, Edge archived source] an archived season is a source with its active team count", async () => {
    const { admin, o, src } = await withSource("t4-src-arch");
    await admin.post(`${seasonsUrl(o)}/${src.id}/archive`, { expectedVersion: src.version });
    const r = await copySources(admin, o);
    expect(r.items[0]).toMatchObject({ id: src.id, archived: true, teamCount: 8 });
  });

  it("[US4-1] the counts follow the teams: after a move and a delete they are re-read, not cached", async () => {
    const { admin, o, src } = await withSource("t4-src-live");
    await admin.patch(`${seasonsUrl(o)}/${src.id}/teams/${teamIdOf(src, "6th Navy")}`, {
      divisionId: divisionIdOf(src, "5th"),
      expectedVersion: 1,
    });
    await admin.post(`${seasonsUrl(o)}/${src.id}/teams/${teamIdOf(src, "K-2nd Gold")}/delete`, {
      expectedVersion: 1,
    });
    const item = (await copySources(admin, o)).items[0];
    expect(item?.teamCount).toBe(7);
    expect(item?.divisions.map((d) => [d.name, d.teamCount])).toEqual([
      ["K-2nd", 1],
      ["3rd-4th", 3],
      ["5th", 3],
      ["6th", 0],
    ]);
  });
});

describe("[US4 independent test, US4-3, US4-4, FR-008] copy-create with and without teams", () => {
  it("[US4 independent test 1-2] copyTeams true: four divisions and eight teams, each in the copy of its source division, same names, fresh ids, no archived team; nothing in Fall 2027 changes", async () => {
    const { org, admin, o, src } = await withSource("t4-copy");
    const body = seasonBody({
      name: "Fall 2028",
      startDate: "2028-08-01",
      endDate: "2028-11-12",
      ageAsOf: "2028-09-01",
      copyFromSeasonId: src.id,
      copyTeams: true,
    });
    const copy = parsed(await admin.post(seasonsUrl(o), body), 201, SeasonDetail);
    expect(copy.divisions.map((d) => d.name)).toEqual(["K-2nd", "3rd-4th", "5th", "6th"]);
    expect(layout(copy)).toEqual(TEAMS); // 5th Silver (archived) is not there, not even archived
    expect(copy.teamCount).toBe(8);
    expect(copy.divisions.map((d) => [d.teamCount, d.archivedTeamCount, d.teams.length])).toEqual([
      [2, 0, 2],
      [3, 0, 3],
      [2, 0, 2],
      [1, 0, 1],
    ]);
    const sourceIds = new Set(src.divisions.flatMap((d) => d.teams.map((t) => t.id)));
    for (const d of copy.divisions)
      for (const t of d.teams) {
        expect(sourceIds.has(t.id), `${t.name} is a new row`).toBe(false);
        expect(t.divisionId).toBe(d.id);
        expect(t).toMatchObject({ version: 1, archived: null, updatedBy: { isMe: true } });
        expect(t.can).toEqual({
          edit: true,
          archive: true,
          delete: true,
          restore: false,
          addStaff: true,
        });
      }
    // a fresh read says the same, and the source is exactly as it was
    expect(await seasonDetail(admin, o, copy.id)).toEqual(copy);
    expect(await seasonDetail(admin, o, src.id)).toEqual(src);
    // the rows belong to the new season and org
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.team where season_id = $1 and organization_id = $2",
      [copy.id, org.orgId],
    );
    expect(rows[0]?.n).toBe(8);
  });

  it("[US4 independent test 3] renaming (or deleting) a Fall 2028 team leaves the Fall 2027 team alone; the same name is free in both seasons", async () => {
    const { admin, o, src } = await withSource("t4-indep");
    const copy = await createSeason(admin, o, {
      name: "Fall 2028",
      copyFromSeasonId: src.id,
      copyTeams: true,
    });
    const t = teamIdOf(copy, "3rd-4th Navy");
    const ren = await admin.patch(`${seasonsUrl(o)}/${copy.id}/teams/${t}`, {
      name: "3rd-4th Navy Blue",
      expectedVersion: 1,
    });
    expect(ren.status, JSON.stringify(ren.body)).toBe(200);
    expect(
      (
        await admin.post(`${seasonsUrl(o)}/${copy.id}/teams/${teamIdOf(copy, "6th Navy")}/delete`, {
          expectedVersion: 1,
        })
      ).status,
    ).toBe(200);
    expect(await seasonDetail(admin, o, src.id)).toEqual(src);
    expect(layout(await seasonDetail(admin, o, copy.id))["3rd-4th"]).toEqual([
      "3rd-4th Gold",
      "3rd-4th Navy Blue",
      "3rd-4th White",
    ]);
  });

  it("[US4-3] copyTeams false (and the field left out): the divisions are copied as in 004 and there are no teams; the activity says '(copied 4 divisions ...)' with teamCount 0", async () => {
    const { admin, o, src } = await withSource("t4-no-teams");
    const sent = seasonBody({ name: "Fall 2028", copyFromSeasonId: src.id, copyTeams: false });
    const copy = parsed(await admin.post(seasonsUrl(o), sent), 201, SeasonDetail);
    expect(copy.divisions).toHaveLength(4);
    expect(copy.teamCount).toBe(0);
    for (const d of copy.divisions) expect(d.teams).toEqual([]);
    // the field is optional: leaving it out means false (default)
    const withoutField: Record<string, unknown> = seasonBody({
      name: "Fall 2029",
      copyFromSeasonId: src.id,
    });
    delete withoutField.copyTeams;
    const copy2 = parsed(await admin.post(seasonsUrl(o), withoutField), 201, SeasonDetail);
    expect(copy2.divisions).toHaveLength(4);
    expect(copy2.teamCount).toBe(0);
    const item = (await orgActivityItems(admin, o)).find((i) => i.season?.name === "Fall 2028");
    expect(item?.copied).toEqual({ fromName: "Fall 2027", divisionCount: 4, teamCount: 0 });
    expect(orgActivitySentence(item as never)).toBe(
      "You created Fall 2028 (copied 4 divisions from Fall 2027)",
    );
  });

  it("[FR-008, contracts superRefine] copyTeams true without a source is 422 validation_failed with fields.copyTeams; nothing is created", async () => {
    const { org, admin } = await newAdminOrg(w, "t4-nosrc");
    const before = await orgAuditCount(w, org.orgId);
    const body = seasonBody({ name: "Orphan", copyFromSeasonId: null, copyTeams: true });
    const res = await admin.post(seasonsUrl(org.orgId), body);
    expectError(res, 422, "validation_failed");
    expect(
      (res.body as { error: { fields?: Record<string, string> } }).error.fields,
    ).toHaveProperty("copyTeams");
    expect(await w.sql("select 1 from app.season where id = $1", [body.id])).toEqual([]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("[FR-008] copyTeams that is not a boolean is 422", async () => {
    const { org, admin, src } = await withSource("t4-notbool");
    for (const v of ["yes", 1, null])
      expectError(
        await admin.post(seasonsUrl(org.orgId), {
          ...seasonBody({ name: "Nope", copyFromSeasonId: src.id }),
          copyTeams: v,
        }),
        422,
        "validation_failed",
      );
  });

  it("[Edge archived source, FR-008] copying teams from an ARCHIVED season copies its active teams", async () => {
    const { admin, o, src } = await withSource("t4-arch-src");
    await admin.post(`${seasonsUrl(o)}/${src.id}/archive`, { expectedVersion: src.version });
    const copy = await createSeason(admin, o, {
      name: "Fall 2028",
      copyFromSeasonId: src.id,
      copyTeams: true,
    });
    expect(layout(copy)).toEqual(TEAMS);
    expect(copy.archived).toBeNull();
  });

  it("[FR-008] a source with divisions but no active teams: copyTeams true still creates the season and divisions, with no teams", async () => {
    const { admin, o } = await newAdminOrg(w, "t4-zero").then((c) => ({ ...c, o: c.org.orgId }));
    const src = await createSeason(admin, o, { name: "Fall 2027" });
    await addHcyflDivisions(admin, o, src.id);
    const copy = await createSeason(admin, o, {
      name: "Fall 2028",
      copyFromSeasonId: src.id,
      copyTeams: true,
    });
    expect(copy.divisions).toHaveLength(4);
    expect(copy.teamCount).toBe(0);
    const item = (await orgActivityItems(admin, o)).find((i) => i.season?.name === "Fall 2028");
    expect(item?.copied?.teamCount).toBe(0);
    expect(orgActivitySentence(item as never)).toBe(
      "You created Fall 2028 (copied 4 divisions from Fall 2027)",
    );
  });

  it("[US4-4, FR-008, atomicity] a copy that fails (season name taken) leaves no season, no divisions and no teams; the source is untouched", async () => {
    const { org, admin, o, src } = await withSource("t4-atomic");
    const before = await orgAuditCount(w, org.orgId);
    const teamsBefore = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.team where organization_id = $1",
      [org.orgId],
    );
    const body = seasonBody({ name: "FALL 2027", copyFromSeasonId: src.id, copyTeams: true });
    expectError(await admin.post(seasonsUrl(o), body), 409, "name_taken");
    const teamsAfter = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.team where organization_id = $1",
      [org.orgId],
    );
    expect(teamsAfter[0]?.n).toBe(teamsBefore[0]?.n);
    expect(teamsAfter[0]?.n).toBe(9); // 8 active + 1 archived, all in the source
    expect(await w.sql("select 1 from app.season where id = $1", [body.id])).toEqual([]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(await seasonDetail(admin, o, src.id)).toEqual(src);
  });
});

describe("[US4-4, FR-010, FR-011, SC-005] one audit entry and one activity line for a copy with teams", () => {
  it("[US4 independent test 4] exactly one new entry (season.created), no team.added, one activity item: copied {fromName, divisionCount 4, teamCount 8}", async () => {
    const { org, admin, o, src } = await withSource("t4-audit");
    const before = await orgAuditCount(w, org.orgId);
    const addedBefore = await orgAuditCount(w, org.orgId, "team.added");
    const itemsBefore = (await orgActivityItems(admin, o)).length;
    await createSeason(admin, o, { name: "Fall 2028", copyFromSeasonId: src.id, copyTeams: true });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect(await orgAuditCount(w, org.orgId, "team.added")).toBe(addedBefore);
    const items = await orgActivityItems(admin, o);
    expect(items).toHaveLength(itemsBefore + 1);
    expect(items[0]).toMatchObject({
      action: "season.created",
      season: { name: "Fall 2028" },
      copied: { fromName: "Fall 2027", divisionCount: 4, teamCount: 8 },
      team: null,
    });
    expect(orgActivitySentence(items[0] as never)).toBe(
      "You created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)",
    );
  });

  it("[FR-010, data-model 3.4] the payload carries teamCount 8 and teams [{name, divisionName}] in division then natural name order; a copy without teams has no teamCount or teams key", async () => {
    const { org, admin, o, src } = await withSource("t4-payload");
    await createSeason(admin, o, { name: "Fall 2028", copyFromSeasonId: src.id, copyTeams: true });
    await createSeason(admin, o, { name: "Fall 2029", copyFromSeasonId: src.id });
    const rows = await w.sql<{
      name: string;
      copied: {
        teamCount?: number;
        teams?: { name: string; divisionName: string }[];
        divisionCount: number;
      };
    }>(
      `select after->>'name' as name, after->'copiedFrom' as copied from audit.entry
        where organization_ids @> array[$1::uuid] and action = 'season.created' and jsonb_typeof(after->'copiedFrom') = 'object' order by after->>'name'`,
      [org.orgId],
    );
    expect(rows.map((r) => r.name)).toEqual(["Fall 2028", "Fall 2029"]);
    const [with_, without] = rows;
    expect(with_?.copied.divisionCount).toBe(4);
    expect(with_?.copied.teamCount).toBe(8);
    expect(with_?.copied.teams?.map((t) => [t.divisionName, t.name])).toEqual(
      Object.entries(TEAMS).flatMap(([d, names]) => names.map((n) => [d, n])),
    );
    expect(without?.copied).not.toHaveProperty("teamCount");
    expect(without?.copied).not.toHaveProperty("teams");
  });
});
