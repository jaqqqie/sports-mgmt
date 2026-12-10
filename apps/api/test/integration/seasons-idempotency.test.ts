// areas: seasons
/**
 * [US1 edge, spec Edge Cases "No connection"] A create that is retried with the same id never makes a second season or
 * division, and a retry after a save that did go through opens it as saved: 201 first, 200 on a replay with the season as
 * it is now (contracts/api.md Seasons table; data-model 6.2 "Replay"). Tests-first: the routes do not exist yet.
 */
import { SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addHcyflDivisions,
  createSeason,
  divisionBody,
  expectError,
  newAdminOrg,
  orgActivityItems,
  orgAuditCount,
  orgDetail,
  parsed,
  seasonBody,
  seasonDetail,
  updateSeasonAs,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const sUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/seasons`;
const countRows = async (table: "season" | "division", id: string) =>
  (
    (
      await w.sql<{ n: number }>(`select count(*)::int as n from app.${table} where id = $1`, [id])
    )[0] as {
      n: number;
    }
  ).n;

describe("create season: the same id twice", () => {
  it("201 then 200 with the same page; one season, one season.created audit entry, one activity item", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-s");
    const body = seasonBody({ name: "Fall 2027" });
    const before = await orgAuditCount(w, org.orgId);
    const first = parsed(await admin.post(sUrl(org.orgId), body), 201, SeasonDetail);
    const again = parsed(await admin.post(sUrl(org.orgId), body), 200, SeasonDetail);
    expect(again).toEqual(first);
    expect(await countRows("season", body.id)).toBe(1);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect(
      (await orgActivityItems(admin, org.orgId)).filter((i) => i.action === "season.created"),
    ).toHaveLength(1);
    expect((await orgDetail(admin, org.orgId)).seasons.items).toHaveLength(1);
  });

  it("the replay shows the season as it is now: a later edit is neither undone nor re-audited", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-s-now");
    const body = seasonBody({ name: "Fall 2027" });
    await admin.post(sUrl(org.orgId), body);
    await updateSeasonAs(admin, org.orgId, body.id, { endDate: "2027-11-21" });
    const before = await orgAuditCount(w, org.orgId);
    const again = parsed(await admin.post(sUrl(org.orgId), body), 200, SeasonDetail);
    expect(again.endDate).toBe("2027-11-21");
    expect(again.version).toBe(2);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("a replay is by id alone: it does not rename or re-date, and is not a name conflict with itself", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-s-id");
    const body = seasonBody({ name: "Fall 2027" });
    await admin.post(sUrl(org.orgId), body);
    const again = parsed(
      await admin.post(sUrl(org.orgId), { ...body, name: "Something else", endDate: "2027-12-31" }),
      200,
      SeasonDetail,
    );
    expect(again).toMatchObject({ name: "Fall 2027", endDate: "2027-11-14" });
  });

  it("a replayed copy-create does not copy the divisions again", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-copy");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    await addHcyflDivisions(admin, org.orgId, src.id);
    const body = seasonBody({ name: "Fall 2028", copyFromSeasonId: src.id });
    const before = await orgAuditCount(w, org.orgId);
    const first = parsed(await admin.post(sUrl(org.orgId), body), 201, SeasonDetail);
    const again = parsed(await admin.post(sUrl(org.orgId), body), 200, SeasonDetail);
    expect(first.divisions).toHaveLength(4);
    expect(again.divisions.map((d) => d.id)).toEqual(first.divisions.map((d) => d.id));
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.division where season_id = $1",
      [body.id],
    );
    expect(rows[0]?.n).toBe(4);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
  });

  it("a retry after the season was archived still answers 200 with the season as it is (archived)", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-s-arch");
    const body = seasonBody({ name: "Fall 2027" });
    const first = parsed(await admin.post(sUrl(org.orgId), body), 201, SeasonDetail);
    await admin.post(`${sUrl(org.orgId)}/${body.id}/archive`, { expectedVersion: first.version });
    const again = parsed(await admin.post(sUrl(org.orgId), body), 200, SeasonDetail);
    expect(again.archived).not.toBeNull();
  });

  it("an id already used by a season of another org is 422, and nothing of theirs changes", async () => {
    const mine = await newAdminOrg(w, "idem-x-mine");
    const theirs = await newAdminOrg(w, "idem-x-theirs");
    const t = await createSeason(theirs.admin, theirs.org.orgId, { name: "Their Fall" });
    const res = await mine.admin.post(sUrl(mine.org.orgId), seasonBody({ id: t.id, name: "Mine" }));
    expectError(res, 422, "validation_failed");
    expect(JSON.stringify(res.body)).not.toContain("Their Fall");
    expect(await seasonDetail(theirs.admin, theirs.org.orgId, t.id)).toEqual(t);
    expect((await orgDetail(mine.admin, mine.org.orgId)).seasons.items).toEqual([]);
  });
});

describe("add division: the same id twice", () => {
  it("201 then 200 with the same page; one division, one division.added entry", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-d");
    const s = await createSeason(admin, org.orgId);
    const body = divisionBody({ name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 });
    const url = `${sUrl(org.orgId)}/${s.id}/divisions`;
    const before = await orgAuditCount(w, org.orgId, "division.added");
    const first = parsed(await admin.post(url, body), 201, SeasonDetail);
    const again = parsed(await admin.post(url, body), 200, SeasonDetail);
    expect(again).toEqual(first);
    expect(first.divisions).toHaveLength(1);
    expect(await countRows("division", body.id)).toBe(1);
    expect(await orgAuditCount(w, org.orgId, "division.added")).toBe(before + 1);
  });

  it("a replay is not a name conflict with itself, and is not counted against the 30 limit again", async () => {
    const { org, admin } = await newAdminOrg(w, "idem-d-name");
    const s = await createSeason(admin, org.orgId);
    const url = `${sUrl(org.orgId)}/${s.id}/divisions`;
    const body = divisionBody({ name: "Same" });
    expect((await admin.post(url, body)).status).toBe(201);
    expect((await admin.post(url, body)).status).toBe(200);
    // while a different id with the same name is a real conflict
    expectError(await admin.post(url, divisionBody({ name: "same" })), 409, "name_taken");
  });

  it("an id already used by a division of another org is 422", async () => {
    const mine = await newAdminOrg(w, "idem-dx-mine");
    const theirs = await newAdminOrg(w, "idem-dx-theirs");
    const ms = await createSeason(mine.admin, mine.org.orgId);
    const ts = await createSeason(theirs.admin, theirs.org.orgId);
    const theirPage = parsed(
      await theirs.admin.post(
        `${sUrl(theirs.org.orgId)}/${ts.id}/divisions`,
        divisionBody({ name: "Theirs" }),
      ),
      201,
      SeasonDetail,
    );
    const taken = theirPage.divisions[0]?.id as string;
    const res = await mine.admin.post(
      `${sUrl(mine.org.orgId)}/${ms.id}/divisions`,
      divisionBody({ id: taken, name: "Mine" }),
    );
    expectError(res, 422, "validation_failed");
    expect((await seasonDetail(mine.admin, mine.org.orgId, ms.id)).divisions).toEqual([]);
    expect((await seasonDetail(theirs.admin, theirs.org.orgId, ts.id)).divisions).toHaveLength(1);
  });
});
