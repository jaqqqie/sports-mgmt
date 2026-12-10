// areas: teams, seasons
/**
 * [US1 edge, spec Edge Cases "Retry after a lost connection", FR-012, ADR 0014] Adding a team, or creating a season with
 * teams, can be retried with the same id without making duplicates: 201 first, 200 on a replay with the page as it is now
 * (contracts/api.md Teams table; data-model 6.2 `add_team` and `create_season` "Replay"). Tests-first: the team routes and
 * migrations 30-34 do not exist yet.
 */
import { SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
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

const sUrl = (orgId: string, seasonId?: string) =>
  `/v1/admin/orgs/${orgId}/seasons${seasonId === undefined ? "" : `/${seasonId}`}`;
const addUrl = (o: string, s: string, d: string) => `${sUrl(o, s)}/divisions/${d}/teams`;
const countTeams = async (id: string) =>
  (
    (
      await w.sql<{ n: number }>("select count(*)::int as n from app.team where id = $1", [id])
    )[0] as {
      n: number;
    }
  ).n;
const division = (s: SeasonDetail, name: string) => {
  const d = s.divisions.find((x) => x.name === name);
  expect(d, `division ${name}`).toBeDefined();
  return d as SeasonDetail["divisions"][number];
};

async function withSeason(tag: string) {
  const ctx = await newAdminOrg(w, tag);
  const o = ctx.org.orgId;
  const season = await createSeason(ctx.admin, o, { name: "Fall 2027" });
  const page = await addHcyflDivisions(ctx.admin, o, season.id);
  return {
    ...ctx,
    o,
    s: season.id,
    page,
    d5: divisionIdOf(page, "5th"),
    d6: divisionIdOf(page, "6th"),
  };
}

describe("[FR-012, ADR 0014] add team: the same id twice", () => {
  it("201 then 200 with the same page; one team, one team.added entry, one activity item", async () => {
    const { org, admin, o, s, d5 } = await withSeason("t-idem");
    const body = teamBody({ name: "5th Navy" });
    const before = await orgAuditCount(w, org.orgId, "team.added");
    const first = parsed(await admin.post(addUrl(o, s, d5), body), 201, SeasonDetail);
    const again = parsed(await admin.post(addUrl(o, s, d5), body), 200, SeasonDetail);
    expect(again).toEqual(first);
    expect(division(first, "5th").teams).toHaveLength(1);
    expect(await countTeams(body.id)).toBe(1);
    expect(await orgAuditCount(w, org.orgId, "team.added")).toBe(before + 1);
    expect(
      (await orgActivityItems(admin, o)).filter((i) => i.action === "team.added"),
    ).toHaveLength(1);
  });

  it("the replay shows the team as it is now: a later rename is neither undone nor re-audited", async () => {
    const { org, admin, o, s, d5 } = await withSeason("t-idem-now");
    const body = teamBody({ name: "5th Navy" });
    await admin.post(addUrl(o, s, d5), body);
    const ren = await admin.patch(`${sUrl(o, s)}/teams/${body.id}`, {
      name: "5th Navy Blue",
      expectedVersion: 1,
    });
    expect(ren.status).toBe(200);
    const before = await orgAuditCount(w, org.orgId);
    const again = parsed(await admin.post(addUrl(o, s, d5), body), 200, SeasonDetail);
    expect(division(again, "5th").teams.map((t) => [t.name, t.version])).toEqual([
      ["5th Navy Blue", 2],
    ]);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("a replay is by id alone: a different name or division in the body changes nothing, and it is not a name conflict with itself", async () => {
    const { org, admin, o, s, d5, d6 } = await withSeason("t-idem-id");
    const body = teamBody({ name: "5th Navy" });
    await admin.post(addUrl(o, s, d5), body);
    const before = await orgAuditCount(w, org.orgId);
    const again = parsed(
      await admin.post(addUrl(o, s, d5), { ...body, name: "Something else" }),
      200,
      SeasonDetail,
    );
    expect(division(again, "5th").teams.map((t) => t.name)).toEqual(["5th Navy"]);
    // same id aimed at another division of the season
    const elsewhere = parsed(await admin.post(addUrl(o, s, d6), body), 200, SeasonDetail);
    expect(division(elsewhere, "6th").teams).toEqual([]);
    expect(division(elsewhere, "5th").teams.map((t) => t.name)).toEqual(["5th Navy"]);
    // while a DIFFERENT id with the same name is a real conflict
    expectError(
      await admin.post(addUrl(o, s, d5), teamBody({ name: "5TH NAVY" })),
      409,
      "name_taken",
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("a replay of a team that has since been moved or archived is still 200 and shows it as it is", async () => {
    const { admin, o, s, d5, d6 } = await withSeason("t-idem-moved");
    const body = teamBody({ name: "5th Navy" });
    await admin.post(addUrl(o, s, d5), body);
    await admin.patch(`${sUrl(o, s)}/teams/${body.id}`, { divisionId: d6, expectedVersion: 1 });
    const moved = parsed(await admin.post(addUrl(o, s, d5), body), 200, SeasonDetail);
    expect(division(moved, "6th").teams.map((t) => t.id)).toEqual([body.id]);
    await admin.post(`${sUrl(o, s)}/teams/${body.id}/archive`, { expectedVersion: 2 });
    const archived = parsed(await admin.post(addUrl(o, s, d5), body), 200, SeasonDetail);
    expect(division(archived, "6th").teams[0]?.archived).not.toBeNull();
    expect(await countTeams(body.id)).toBe(1);
  });

  it("a replay is not counted against the 20 limit again", async () => {
    const { admin, o, s, d6 } = await withSeason("t-idem-limit");
    let last = teamBody({ name: "T0" });
    await admin.post(addUrl(o, s, d6), last);
    for (let i = 1; i < 20; i++) {
      last = teamBody({ name: `T${i}` });
      expect((await admin.post(addUrl(o, s, d6), last)).status).toBe(201);
    }
    parsed(await admin.post(addUrl(o, s, d6), last), 200, SeasonDetail); // the 20th again: a replay, not a 21st
    expectError(await admin.post(addUrl(o, s, d6), teamBody({ name: "T20" })), 409, "team_limit");
    expect(division(await seasonDetail(admin, o, s), "6th").teams).toHaveLength(20);
  }, 90_000);

  it("a retry after the season was archived still answers 200 (the first attempt was saved); a NEW id is season_archived", async () => {
    const { admin, o, s, d5 } = await withSeason("t-idem-arch");
    const body = teamBody({ name: "5th Navy" });
    await admin.post(addUrl(o, s, d5), body);
    const cur = await seasonDetail(admin, o, s);
    await admin.post(`${sUrl(o, s)}/archive`, { expectedVersion: cur.version });
    const again = parsed(await admin.post(addUrl(o, s, d5), body), 200, SeasonDetail);
    expect(again.archived).not.toBeNull();
    expectError(
      await admin.post(addUrl(o, s, d5), teamBody({ name: "New" })),
      409,
      "season_archived",
    );
  });

  it("an id already used by a team of another org is 422 validation_failed, and nothing of theirs is shown or changed", async () => {
    const mine = await withSeason("t-idem-x-mine");
    const theirs = await withSeason("t-idem-x-theirs");
    const theirPage = await addTeam(theirs.admin, theirs.o, theirs.s, theirs.d5, {
      name: "Their Navy",
    });
    const taken = division(theirPage, "5th").teams[0]?.id as string;
    const before = await orgAuditCount(w, mine.org.orgId);
    const res = await mine.admin.post(
      addUrl(mine.o, mine.s, mine.d5),
      teamBody({ id: taken, name: "Mine" }),
    );
    expectError(res, 422, "validation_failed");
    expect(JSON.stringify(res.body)).not.toContain("Their Navy");
    expect(await orgAuditCount(w, mine.org.orgId)).toBe(before);
    expect(division(await seasonDetail(mine.admin, mine.o, mine.s), "5th").teams).toEqual([]);
    expect(await seasonDetail(theirs.admin, theirs.o, theirs.s)).toEqual(theirPage);
  });
});

describe("[FR-012, spec Edge Cases] create season with teams: the same id twice", () => {
  it("201 then 200; the divisions and teams appear once (same ids), one season.created entry", async () => {
    const { org, admin, o, s } = await withSeason("t-idem-copy");
    for (const [name, d] of [
      ["5th Navy", "5th"],
      ["5th Gold", "5th"],
      ["6th Navy", "6th"],
    ] as const)
      await addTeam(admin, o, s, divisionIdOf(await seasonDetail(admin, o, s), d), { name });
    const body = seasonBody({ name: "Fall 2028", copyFromSeasonId: s, copyTeams: true });
    const before = await orgAuditCount(w, org.orgId);
    const first = parsed(await admin.post(sUrl(o), body), 201, SeasonDetail);
    const again = parsed(await admin.post(sUrl(o), body), 200, SeasonDetail);
    expect(first.teamCount).toBe(3);
    expect(again).toEqual(first);
    expect(again.divisions.flatMap((d) => d.teams.map((t) => t.id)).sort()).toEqual(
      first.divisions.flatMap((d) => d.teams.map((t) => t.id)).sort(),
    );
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.team where season_id = $1",
      [body.id],
    );
    expect(rows[0]?.n).toBe(3);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect(
      (await orgActivityItems(admin, o)).filter((i) => i.season?.name === "Fall 2028"),
    ).toHaveLength(1);
  });

  it("a replay is by id alone: sent with copyTeams false (or a different source) it still answers 200 with the season as it is, teams included, and adds nothing", async () => {
    const { org, admin, o, s, d5 } = await withSeason("t-idem-copy-flag");
    await addTeam(admin, o, s, d5, { name: "5th Navy" });
    const body = seasonBody({ name: "Fall 2028", copyFromSeasonId: s, copyTeams: true });
    const first = parsed(await admin.post(sUrl(o), body), 201, SeasonDetail);
    const before = await orgAuditCount(w, org.orgId);
    const again = parsed(
      await admin.post(sUrl(o), { ...body, copyTeams: false }),
      200,
      SeasonDetail,
    );
    expect(again.teamCount).toBe(1);
    expect(again.divisions.flatMap((d) => d.teams.map((t) => t.id))).toEqual(
      first.divisions.flatMap((d) => d.teams.map((t) => t.id)),
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("a replay after a copied team was edited shows the season as it is now, and does not copy the source's teams in again", async () => {
    const { admin, o, s, d5 } = await withSeason("t-idem-copy-now");
    await addTeam(admin, o, s, d5, { name: "5th Navy" });
    const body = seasonBody({ name: "Fall 2028", copyFromSeasonId: s, copyTeams: true });
    const first = parsed(await admin.post(sUrl(o), body), 201, SeasonDetail);
    await admin.post(`${sUrl(o, body.id)}/teams/${teamIdOf(first, "5th Navy")}/delete`, {
      expectedVersion: 1,
    });
    const again = parsed(await admin.post(sUrl(o), body), 200, SeasonDetail);
    expect(again.teamCount).toBe(0);
  });

  it("a replay of a divisions-only create adds no teams either", async () => {
    const { admin, o, s, d5 } = await withSeason("t-idem-nocopy");
    await addTeam(admin, o, s, d5, { name: "5th Navy" });
    const body = seasonBody({ name: "Fall 2028", copyFromSeasonId: s });
    parsed(await admin.post(sUrl(o), body), 201, SeasonDetail);
    const again = parsed(
      await admin.post(sUrl(o), { ...body, copyTeams: true }),
      200,
      SeasonDetail,
    );
    expect(again.teamCount).toBe(0);
    expect(again.divisions).toHaveLength(4);
  });
});
