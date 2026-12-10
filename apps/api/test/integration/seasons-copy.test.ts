// areas: seasons
/**
 * [US2] Start next season from last season's divisions (spec US2-1..4, FR-002, FR-012; contracts/api.md "CopySourcesResponse"
 * and "Create"). Tests-first: the season routes and migrations 24-29 do not exist yet. Each test has its own org(s).
 */
import { CopySourcesResponse, SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addDivision,
  addHcyflDivisions,
  createSeason,
  divisionIdOf,
  expectError,
  HCYFL_DIVISIONS,
  newAdminOrg,
  orgActivityItems,
  orgAuditCount,
  orgDetail,
  orgToday,
  parsed,
  seasonBody,
  seasonDetail,
  shiftIso,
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

describe("[US2-1] copy-sources: which seasons can be copied, and which is preselected", () => {
  it("an org with no seasons: no items and no preselection (step 2 offers Start empty only)", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-src-none");
    expect(await copySources(admin, org.orgId)).toEqual({ items: [], preselectedId: null });
  });

  it("only seasons with divisions, archived included, start descending; the preselected one is the latest that has started AND has divisions", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-src");
    const today = await orgToday(admin, org.orgId);
    const mk = (name: string, startOffset: number) =>
      createSeason(admin, org.orgId, {
        name,
        startDate: shiftIso(today, startOffset),
        endDate: shiftIso(today, startOffset + 90),
      });
    const old = await mk("Old", -400);
    const archived = await mk("Archived Recent", -100);
    const empty = await mk("Empty Newer", -30); // started most recently, but has no divisions: not offered, not preselected
    const future = await mk("Future", 50); // has divisions but has not started
    await addHcyflDivisions(admin, org.orgId, old.id);
    await addDivision(admin, org.orgId, archived.id, { name: "Only", weightLimitLb: null });
    await addDivision(admin, org.orgId, future.id, { name: "Fut" });
    expect(
      (
        await admin.post(`${seasonsUrl(org.orgId)}/${archived.id}/archive`, {
          expectedVersion: archived.version,
        })
      ).status,
    ).toBe(200);

    const r = await copySources(admin, org.orgId);
    expect(r.items.map((i) => i.name)).toEqual(["Future", "Archived Recent", "Old"]);
    expect(r.items.map((i) => i.archived)).toEqual([false, true, false]);
    expect(r.items.map((i) => i.startDate)).toEqual([
      shiftIso(today, 50),
      shiftIso(today, -100),
      shiftIso(today, -400),
    ]);
    expect(r.items.some((i) => i.id === empty.id)).toBe(false);
    // latest startDate <= today among the offered: Archived Recent (-100); Future (+50) hasn't started; Empty (-30) isn't offered
    expect(r.preselectedId).toBe(archived.id);
    // the divisions of a source come in FR-008 order with only the copied fields
    const oldItem = r.items.find((i) => i.id === old.id);
    expect(oldItem?.divisions).toEqual(
      HCYFL_DIVISIONS.map((d) => ({ ...d, basis: "grade", teamCount: 0 })),
    );
    expect(Object.keys(oldItem?.divisions[0] ?? {}).sort()).toEqual(
      ["basis", "name", "rangeFrom", "rangeTo", "teamCount", "weightLimitLb"].sort(),
    );
  });

  it("none has started: the preselection is the latest start date", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-src-fut");
    const today = await orgToday(admin, org.orgId);
    const soon = await createSeason(admin, org.orgId, {
      name: "Soon",
      startDate: shiftIso(today, 10),
      endDate: shiftIso(today, 90),
    });
    const later = await createSeason(admin, org.orgId, {
      name: "Later",
      startDate: shiftIso(today, 40),
      endDate: shiftIso(today, 120),
    });
    await addDivision(admin, org.orgId, soon.id);
    await addDivision(admin, org.orgId, later.id);
    expect((await copySources(admin, org.orgId)).preselectedId).toBe(later.id);
  });

  it("the same start date: ties by creation time, newest first for the preselection; the list itself breaks the tie by name", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-src-tie");
    const today = await orgToday(admin, org.orgId);
    const common = { startDate: shiftIso(today, -5), endDate: shiftIso(today, 60) };
    const a = await createSeason(admin, org.orgId, { name: "A Tie", ...common });
    const b = await createSeason(admin, org.orgId, { name: "B Tie", ...common });
    await addDivision(admin, org.orgId, a.id);
    await addDivision(admin, org.orgId, b.id);
    const r = await copySources(admin, org.orgId);
    expect(r.items.map((i) => i.name)).toEqual(["A Tie", "B Tie"]); // start desc, then name
    expect(r.preselectedId).toBe(b.id); // createdAt desc: B Tie was created last
  });

  it("another org's seasons are never offered (copying offers only the same org's seasons)", async () => {
    const mine = await newAdminOrg(w, "s2-src-mine");
    const theirs = await newAdminOrg(w, "s2-src-theirs");
    const t = await createSeason(theirs.admin, theirs.org.orgId, { name: "Their Fall" });
    await addDivision(theirs.admin, theirs.org.orgId, t.id);
    expect(await copySources(mine.admin, mine.org.orgId)).toEqual({
      items: [],
      preselectedId: null,
    });
  });
});

describe("[US2 independent test, US2-2, US2-3] copy-create", () => {
  it("Fall 2028 copies Fall 2027's four divisions field for field, with new ids; the new 'as of' applies; editing either side leaves the other alone", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-copy");
    const src = await createSeason(admin, org.orgId, {
      name: "Fall 2027",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    });
    const srcFull = await addHcyflDivisions(admin, org.orgId, src.id);

    const body = seasonBody({
      name: "Fall 2028",
      startDate: "2028-08-01",
      endDate: "2028-11-12",
      ageAsOf: "2028-09-01",
      copyFromSeasonId: src.id,
    });
    const copy = parsed(await admin.post(seasonsUrl(org.orgId), body), 201, SeasonDetail);
    expect(copy.ageAsOf).toBe("2028-09-01"); // the new season's own date; divisions carry no date of their own
    expect(copy.copiedFrom).toEqual({ id: src.id, name: "Fall 2027" });
    expect(
      copy.divisions.map((d) => [d.name, d.basis, d.rangeFrom, d.rangeTo, d.weightLimitLb]),
    ).toEqual(
      srcFull.divisions.map((d) => [d.name, d.basis, d.rangeFrom, d.rangeTo, d.weightLimitLb]),
    );
    expect(copy.divisions).toHaveLength(4);
    const srcIds = new Set(srcFull.divisions.map((d) => d.id));
    for (const d of copy.divisions) {
      expect(srcIds.has(d.id), "copies are new rows").toBe(false);
      expect(d.version).toBe(1);
      expect(d.updatedBy?.isMe).toBe(true);
    }
    expect(copy.can.delete, "has divisions").toBe(false);

    // edit the 5th in Fall 2028 to 125 lb: Fall 2027 still says 120
    const fifthCopy = divisionIdOf(copy, "5th");
    const edited = await admin.patch(`${seasonsUrl(org.orgId)}/${copy.id}/divisions/${fifthCopy}`, {
      weightLimitLb: 125,
      expectedVersion: 1,
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(
      (await seasonDetail(admin, org.orgId, copy.id)).divisions.find((d) => d.name === "5th")
        ?.weightLimitLb,
    ).toBe(125);
    expect(
      (await seasonDetail(admin, org.orgId, src.id)).divisions.find((d) => d.name === "5th")
        ?.weightLimitLb,
    ).toBe(120);

    // and the other way: remove a division from the source, the copy keeps its four
    const removed = await admin.post(
      `${seasonsUrl(org.orgId)}/${src.id}/divisions/${divisionIdOf(srcFull, "6th")}/remove`,
      { expectedVersion: 1 },
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect((await seasonDetail(admin, org.orgId, src.id)).divisions).toHaveLength(3);
    expect((await seasonDetail(admin, org.orgId, copy.id)).divisions).toHaveLength(4);
    // the card counts each season's own divisions
    const counts = Object.fromEntries(
      (await orgDetail(admin, org.orgId)).seasons.items.map((i) => [i.name, i.divisionCount]),
    );
    expect(counts).toEqual({ "Fall 2027": 3, "Fall 2028": 4 });
  });

  it("an archived season can be a source", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-copy-arch");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2026" });
    await addDivision(admin, org.orgId, src.id, { name: "7th" });
    await admin.post(`${seasonsUrl(org.orgId)}/${src.id}/archive`, { expectedVersion: 1 });
    const copy = await createSeason(admin, org.orgId, {
      name: "Fall 2027",
      copyFromSeasonId: src.id,
    });
    expect(copy.divisions.map((d) => d.name)).toEqual(["7th"]);
  });

  it("an empty source is accepted and copies nothing", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-copy-empty");
    const src = await createSeason(admin, org.orgId, { name: "Empty One" });
    const copy = await createSeason(admin, org.orgId, { name: "Next", copyFromSeasonId: src.id });
    expect(copy.divisions).toEqual([]);
    expect(copy.copiedFrom).toEqual({ id: src.id, name: "Empty One" });
  });
});

describe("[US2-3, FR-012] copiedFrom is the source row (live name); the audit entry keeps the name at copy time", () => {
  it("after the source is renamed, the copy page shows the new name and the activity item still says the old one", async () => {
    // copiedFrom is { id, name } read from the source row at page-load time (contracts/api.md: SeasonDetail.copiedFrom),
    // so it follows a rename; the audit entry keeps the name at copy time (data-model 3.4).
    const { org, admin } = await newAdminOrg(w, "s2-rename");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    await addDivision(admin, org.orgId, src.id);
    const copy = await createSeason(admin, org.orgId, {
      name: "Fall 2028",
      copyFromSeasonId: src.id,
    });
    const res = await admin.patch(`${seasonsUrl(org.orgId)}/${src.id}`, {
      name: "Fall 2027 Tackle",
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await seasonDetail(admin, org.orgId, copy.id)).copiedFrom).toEqual({
      id: src.id,
      name: "Fall 2027 Tackle",
    });
    const created = (await orgActivityItems(admin, org.orgId)).find(
      (i) => i.action === "season.created" && i.season?.name === "Fall 2028",
    );
    expect(created?.copied).toEqual({ fromName: "Fall 2027", divisionCount: 1, teamCount: 0 });
  });
});

describe("[US2-4, FR-012, SC-004] one audit entry for a copy, not one per division", () => {
  it("copying four divisions adds exactly one season.created entry, no division.added, and one activity item naming the source", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-audit");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    await addHcyflDivisions(admin, org.orgId, src.id);
    const before = await orgAuditCount(w, org.orgId);
    const addedBefore = await orgAuditCount(w, org.orgId, "division.added");
    expect(addedBefore).toBe(4);
    await createSeason(admin, org.orgId, { name: "Fall 2028", copyFromSeasonId: src.id });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect(await orgAuditCount(w, org.orgId, "division.added")).toBe(addedBefore);
    expect(await orgAuditCount(w, org.orgId, "season.created")).toBe(2);

    const items = await orgActivityItems(admin, org.orgId);
    const copied = items.filter((i) => i.action === "season.created" && i.copied !== null);
    expect(copied).toHaveLength(1);
    expect(copied[0]?.copied).toEqual({ fromName: "Fall 2027", divisionCount: 4, teamCount: 0 });
    expect(copied[0]?.season).toEqual({ name: "Fall 2028" });
    expect(copied[0]?.actor).toEqual({
      kind: "adult",
      name: `${admin.firstName} ${admin.lastName}`,
      isMe: true,
    });
    // the plain create has copied: null
    expect(
      items.find((i) => i.action === "season.created" && i.season?.name === "Fall 2027")?.copied,
    ).toBeNull();
  });

  it("the audit payload of the copy lists every copied division and weight limit (Principle IV)", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-payload");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    await addHcyflDivisions(admin, org.orgId, src.id);
    await createSeason(admin, org.orgId, { name: "Fall 2028", copyFromSeasonId: src.id });
    const rows = await w.sql<{
      after: {
        copiedFrom: {
          name: string;
          divisionCount: number;
          divisions: { name: string; weightLimitLb: number }[];
        };
      };
    }>(
      `select after from audit.entry
        where organization_ids @> array[$1::uuid] and action = 'season.created' and after->>'name' = 'Fall 2028'`,
      [org.orgId],
    );
    expect(rows).toHaveLength(1);
    const c = rows[0]?.after.copiedFrom;
    expect(c?.name).toBe("Fall 2027");
    expect(c?.divisionCount).toBe(4);
    expect(c?.divisions.map((d) => [d.name, d.weightLimitLb])).toEqual([
      ["K-2nd", 75],
      ["3rd-4th", 100],
      ["5th", 120],
      ["6th", 130],
    ]);
  });
});

describe("[FR-011, SC-003, FR-002] copying never crosses orgs, and a failed copy creates nothing", () => {
  it("a source season of another org is 410 gone: no season, no divisions, no audit entry", async () => {
    const mine = await newAdminOrg(w, "s2-x-mine");
    const theirs = await newAdminOrg(w, "s2-x-theirs");
    const t = await createSeason(theirs.admin, theirs.org.orgId, { name: "Their Fall" });
    await addHcyflDivisions(theirs.admin, theirs.org.orgId, t.id);
    const before = await orgAuditCount(w, mine.org.orgId);
    const body = seasonBody({ name: "Stolen", copyFromSeasonId: t.id });
    expectError(await mine.admin.post(seasonsUrl(mine.org.orgId), body), 410, "gone");
    expect((await orgDetail(mine.admin, mine.org.orgId)).seasons.items).toEqual([]);
    expect(await orgAuditCount(w, mine.org.orgId)).toBe(before);
    const rows = await w.sql("select 1 from app.season where id = $1", [body.id]);
    expect(rows).toEqual([]);
    // theirs is untouched
    expect((await seasonDetail(theirs.admin, theirs.org.orgId, t.id)).divisions).toHaveLength(4);
  });

  it("a source id that exists nowhere is 410 gone", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-x-none");
    expectError(
      await admin.post(
        seasonsUrl(org.orgId),
        seasonBody({ copyFromSeasonId: "00000000-0000-4000-8000-00000000beef" }),
      ),
      410,
      "gone",
    );
  });

  it("a copy whose name is taken is 409 name_taken and copies no divisions", async () => {
    const { org, admin } = await newAdminOrg(w, "s2-x-name");
    const src = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    await addHcyflDivisions(admin, org.orgId, src.id);
    const body = seasonBody({ name: "FALL 2027", copyFromSeasonId: src.id });
    expectError(await admin.post(seasonsUrl(org.orgId), body), 409, "name_taken");
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.division where season_id = $1 or season_id = $2",
      [body.id, "00000000-0000-4000-8000-000000000000"],
    );
    expect(rows[0]?.n).toBe(0);
    const total = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.division where organization_id = $1",
      [org.orgId],
    );
    expect(total[0]?.n, "only the source's four").toBe(4);
  });
});
