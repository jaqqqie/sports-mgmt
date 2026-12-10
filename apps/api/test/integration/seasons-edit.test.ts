// areas: seasons
/**
 * [US3] Correct, archive or remove (spec US3-1..6, FR-004, FR-005, FR-009, FR-014; contracts/api.md "Seasons" table and
 * "The conflict body"). Tests-first: the season routes and migrations 24-29 do not exist yet. Each test has its own org.
 * Version arithmetic (data-model 5.3): a version goes up by one on a change to a tracked column (season: name, sport,
 * dates, ageAsOf, archived_at; division: name, basis, range, weight); a no-op changes nothing.
 */
import { ArchivedSeasonsResponse, EditConflict, SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  addDivision,
  addHcyflDivisions,
  createSeason,
  expectError,
  membershipIdOf,
  newAdminOrg,
  orgActivityItems,
  orgAuditCount,
  orgDetail,
  parsed,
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

const sUrl = (orgId: string, seasonId?: string) =>
  `/v1/admin/orgs/${orgId}/seasons${seasonId === undefined ? "" : `/${seasonId}`}`;
const dUrl = (orgId: string, seasonId: string, divisionId: string) =>
  `${sUrl(orgId, seasonId)}/divisions/${divisionId}`;
const fullName = (a: Actor) => `${a.firstName} ${a.lastName}`;
const conflictOf = (body: unknown) =>
  EditConflict.parse((body as { error: { conflict: unknown } }).error.conflict);

/** An org with a season "Fall 2027" holding the four HCYFL divisions. */
async function withSeason(tag: string) {
  const o = await newAdminOrg(w, tag);
  const season = await createSeason(o.admin, o.org.orgId, { name: "Fall 2027" });
  const full = await addHcyflDivisions(o.admin, o.org.orgId, season.id);
  return { ...o, season: full };
}

describe("[US3-1, FR-004] edit a season", () => {
  it("a changed end date shows on the season page, bumps the version, and the activity records old and new", async () => {
    const { org, admin, season } = await withSeason("s3-edit");
    const before = await orgAuditCount(w, org.orgId);
    const page = await updateSeasonAs(admin, org.orgId, season.id, { endDate: "2027-11-21" });
    expect(page.endDate).toBe("2027-11-21");
    expect(page.version).toBe(season.version + 1);
    expect(page.divisions, "the divisions come back unchanged").toEqual(season.divisions);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    const item = (await orgActivityItems(admin, org.orgId))[0];
    expect(item).toMatchObject({
      action: "season.updated",
      season: { name: "Fall 2027" },
      division: null,
      copied: null,
      changes: [{ field: "endDate", before: "2027-11-14", after: "2027-11-21" }],
    });
  });

  it("several fields at once are one audit entry with every change, named by the new name", async () => {
    const { org, admin, season } = await withSeason("s3-edit-many");
    const before = await orgAuditCount(w, org.orgId);
    const page = await updateSeasonAs(admin, org.orgId, season.id, {
      name: "Fall 2027 Tackle",
      sport: "flag_football",
      startDate: "2027-08-10",
      ageAsOf: "2027-08-31",
    });
    expect(page).toMatchObject({
      name: "Fall 2027 Tackle",
      sport: "flag_football",
      startDate: "2027-08-10",
      ageAsOf: "2027-08-31",
    });
    expect(page.version).toBe(season.version + 1);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    const item = (await orgActivityItems(admin, org.orgId))[0];
    expect(item?.season).toEqual({ name: "Fall 2027 Tackle" });
    expect(item?.changes).toEqual([
      { field: "name", before: "Fall 2027", after: "Fall 2027 Tackle" },
      { field: "sport", before: "tackle_football", after: "flag_football" },
      { field: "startDate", before: "2027-08-03", after: "2027-08-10" },
      { field: "ageAsOf", before: "2027-09-01", after: "2027-08-31" },
    ]);
  });

  it("saving the values it already has is 200 and writes nothing (no version bump, no audit entry)", async () => {
    const { org, admin, season } = await withSeason("s3-noop");
    const before = await orgAuditCount(w, org.orgId);
    const page = await updateSeasonAs(admin, org.orgId, season.id, {
      name: season.name,
      endDate: season.endDate,
    });
    expect(page.version).toBe(season.version);
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
  });

  it("refusals: a merged end before the start is 422; a body with no field is 422; a name used by another season is 409 name_taken", async () => {
    const { org, admin, season } = await withSeason("s3-edit-bad");
    await createSeason(admin, org.orgId, { name: "Spring 2027" });
    const endBefore = await admin.patch(sUrl(org.orgId, season.id), {
      endDate: "2027-07-01", // before the stored start 2027-08-03: only the merged values show it
      expectedVersion: season.version,
    });
    expectError(endBefore, 422, "validation_failed");
    expectError(
      await admin.patch(sUrl(org.orgId, season.id), { expectedVersion: season.version }),
      422,
      "validation_failed",
    );
    const taken = await admin.patch(sUrl(org.orgId, season.id), {
      name: "spring 2027",
      expectedVersion: season.version,
    });
    expectError(taken, 409, "name_taken");
    expect((taken.body as { error: { fields: unknown } }).error.fields).toEqual({ name: "taken" });
    expect(await seasonDetail(admin, org.orgId, season.id)).toEqual(season);
  });
});

describe("[US3-2, FR-009] edit a division", () => {
  it("a weight limit 120 -> 125 shows in the list and the activity records both values, the division and the season", async () => {
    const { org, admin, season } = await withSeason("s3-div");
    const fifth = season.divisions.find((d) => d.name === "5th");
    const before = await orgAuditCount(w, org.orgId);
    const res = await admin.patch(dUrl(org.orgId, season.id, fifth?.id as string), {
      weightLimitLb: 125,
      expectedVersion: fifth?.version,
    });
    const page = parsed(res, 200, SeasonDetail);
    const after = page.divisions.find((d) => d.name === "5th");
    expect(after).toMatchObject({ weightLimitLb: 125, version: (fifth?.version ?? 0) + 1 });
    expect(page.divisions.filter((d) => d.name !== "5th")).toEqual(
      season.divisions.filter((d) => d.name !== "5th"),
    );
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "division.updated",
      season: { name: "Fall 2027" },
      division: { name: "5th" },
      changes: [{ field: "weightLimitLb", before: 120, after: 125 }],
    });
  });

  it("a range change sends basis, from and to together; the activity shows the folded range; clearing the weight records null", async () => {
    const { org, admin, season } = await withSeason("s3-div-range");
    const d = season.divisions.find((x) => x.name === "3rd-4th");
    const res1 = parsed(
      await admin.patch(dUrl(org.orgId, season.id, d?.id as string), {
        basis: "grade",
        rangeFrom: 3,
        rangeTo: 5,
        expectedVersion: 1,
      }),
      200,
      SeasonDetail,
    );
    expect(res1.divisions.find((x) => x.id === d?.id)).toMatchObject({
      rangeFrom: 3,
      rangeTo: 5,
      version: 2,
    });
    const res2 = parsed(
      await admin.patch(dUrl(org.orgId, season.id, d?.id as string), {
        weightLimitLb: null,
        expectedVersion: 2,
      }),
      200,
      SeasonDetail,
    );
    expect(res2.divisions.find((x) => x.id === d?.id)?.weightLimitLb).toBeNull();
    const items = await orgActivityItems(admin, org.orgId);
    expect(items[1]?.changes).toEqual([
      {
        field: "range",
        before: { basis: "grade", from: 3, to: 4 },
        after: { basis: "grade", from: 3, to: 5 },
      },
    ]);
    expect(items[0]?.changes).toEqual([{ field: "weightLimitLb", before: 100, after: null }]);
  });

  it("switching the basis from grade to age moves the whole range with it", async () => {
    const { org, admin, season } = await withSeason("s3-div-basis");
    const d = season.divisions.find((x) => x.name === "6th");
    const page = parsed(
      await admin.patch(dUrl(org.orgId, season.id, d?.id as string), {
        basis: "age",
        rangeFrom: 11,
        rangeTo: 12,
        expectedVersion: 1,
      }),
      200,
      SeasonDetail,
    );
    expect(page.divisions.find((x) => x.id === d?.id)).toMatchObject({
      basis: "age",
      rangeFrom: 11,
      rangeTo: 12,
    });
    expect(page.divisions.at(-1)?.name, "age divisions sort after grade ones").toBe("6th");
  });

  it("refusals: range fields sent apart are 422, a name used in the season is 409 name_taken, a bad range is 422; nothing changes", async () => {
    const { org, admin, season } = await withSeason("s3-div-bad");
    const d = season.divisions.find((x) => x.name === "5th");
    const url = dUrl(org.orgId, season.id, d?.id as string);
    expectError(
      await admin.patch(url, { rangeTo: 7, expectedVersion: 1 }),
      422,
      "validation_failed",
    );
    expectError(
      await admin.patch(url, { basis: "grade", rangeFrom: 6, rangeTo: 5, expectedVersion: 1 }),
      422,
      "validation_failed",
    );
    expectError(
      await admin.patch(url, { weightLimitLb: 10, expectedVersion: 1 }),
      422,
      "validation_failed",
    );
    expectError(await admin.patch(url, { expectedVersion: 1 }), 422, "validation_failed");
    expectError(await admin.patch(url, { name: "6TH", expectedVersion: 1 }), 409, "name_taken");
    expect(await seasonDetail(admin, org.orgId, season.id)).toEqual(season);
  });
});

describe("[US3-3] remove a division", () => {
  it("it leaves the list, the card count drops, and the activity names it and the season", async () => {
    const { org, admin, season } = await withSeason("s3-rm");
    const fifth = season.divisions.find((x) => x.name === "5th");
    const before = await orgAuditCount(w, org.orgId);
    const page = parsed(
      await admin.post(`${dUrl(org.orgId, season.id, fifth?.id as string)}/remove`, {
        expectedVersion: fifth?.version,
      }),
      200,
      SeasonDetail,
    );
    expect(page.divisions.map((x) => x.name)).toEqual(["K-2nd", "3rd-4th", "6th"]);
    expect((await orgDetail(admin, org.orgId)).seasons.items[0]?.divisionCount).toBe(3);
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "division.removed",
      season: { name: "Fall 2027" },
      division: { name: "5th" },
    });
    // gone for good: a second removal and an edit are 410 (the id is no longer in this org)
    expectError(
      await admin.post(`${dUrl(org.orgId, season.id, fifth?.id as string)}/remove`, {
        expectedVersion: 1,
      }),
      410,
      "gone",
    );
    expectError(
      await admin.patch(dUrl(org.orgId, season.id, fifth?.id as string), {
        name: "x",
        expectedVersion: 1,
      }),
      410,
      "gone",
    );
    // the name is free again
    expect(
      (await addDivision(admin, org.orgId, season.id, { name: "5th" })).divisions,
    ).toHaveLength(4);
  });
});

describe("[US3-4, FR-005] archive and restore", () => {
  it("archive: off the card, counted, listed under archived; the page is read-only with only Restore; restore brings it back", async () => {
    const { org, admin } = await withSeason("s3-arch");
    const keep = await createSeason(admin, org.orgId, {
      name: "Fall 2026",
      startDate: "2026-08-03",
      endDate: "2026-11-14",
    });
    const before = await orgAuditCount(w, org.orgId);

    const archived = parsed(
      await admin.post(`${sUrl(org.orgId, keep.id)}/archive`, { expectedVersion: keep.version }),
      200,
      SeasonDetail,
    );
    expect(archived.archived).toMatchObject({ by: { name: fullName(admin), isMe: true } });
    expect(Number.isNaN(Date.parse(archived.archived?.at as string))).toBe(false);
    expect(archived.version).toBe(keep.version + 1); // archived_at is a tracked column
    expect(archived.can).toEqual({
      edit: false,
      addDivision: false,
      archive: false,
      restore: true,
      delete: false,
    });
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);

    const card = (await orgDetail(admin, org.orgId)).seasons;
    expect(card.items.map((i) => i.name)).toEqual(["Fall 2027"]);
    expect(card.archivedCount).toBe(1);
    const list = parsed(
      await admin.get(`${sUrl(org.orgId)}/archived`),
      200,
      ArchivedSeasonsResponse,
    );
    expect(list.items.map((i) => i.name)).toEqual(["Fall 2026"]);
    // an archived season still opens
    expect((await seasonDetail(admin, org.orgId, keep.id)).archived).not.toBeNull();
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "season.archived",
      season: { name: "Fall 2026" },
    });

    const restored = parsed(
      await admin.post(`${sUrl(org.orgId, keep.id)}/restore`, {
        expectedVersion: archived.version,
      }),
      200,
      SeasonDetail,
    );
    expect(restored.archived).toBeNull();
    expect(restored.can).toMatchObject({ edit: true, archive: true, restore: false });
    expect((await orgDetail(admin, org.orgId)).seasons.items.map((i) => i.name).sort()).toEqual([
      "Fall 2026",
      "Fall 2027",
    ]);
    expect((await orgDetail(admin, org.orgId)).seasons.archivedCount).toBe(0);
    expect((await orgActivityItems(admin, org.orgId))[0]?.action).toBe("season.restored");
  });

  it("every change to an archived season or its divisions is 409 season_archived, and nothing changes", async () => {
    const { org, admin, season } = await withSeason("s3-frozen");
    const frozen = parsed(
      await admin.post(`${sUrl(org.orgId, season.id)}/archive`, {
        expectedVersion: season.version,
      }),
      200,
      SeasonDetail,
    );
    const v = frozen.version;
    const div = frozen.divisions[0]?.id as string;
    const before = await orgAuditCount(w, org.orgId);
    const attempts: [string, Promise<{ status: number; body: unknown }>][] = [
      [
        "edit season",
        admin.patch(sUrl(org.orgId, season.id), { name: "Nope", expectedVersion: v }),
      ],
      [
        "archive again",
        admin.post(`${sUrl(org.orgId, season.id)}/archive`, { expectedVersion: v }),
      ],
      [
        "delete (restore first)",
        admin.post(`${sUrl(org.orgId, season.id)}/delete`, { expectedVersion: v }),
      ],
      [
        "add division",
        admin.post(`${sUrl(org.orgId, season.id)}/divisions`, {
          id: crypto.randomUUID(),
          name: "New",
          basis: "grade",
          rangeFrom: 1,
          rangeTo: 2,
          weightLimitLb: null,
        }),
      ],
      [
        "edit division",
        admin.patch(dUrl(org.orgId, season.id, div), { name: "Nope", expectedVersion: 1 }),
      ],
      [
        "remove division",
        admin.post(`${dUrl(org.orgId, season.id, div)}/remove`, { expectedVersion: 1 }),
      ],
    ];
    for (const [name, p] of attempts) {
      const res = await p;
      expectError(res as never, 409, "season_archived");
      expect(res.status, name).toBe(409);
    }
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    expect(await seasonDetail(admin, org.orgId, season.id)).toEqual(frozen);
  });

  it("restoring a season that is not archived is 422 validation_failed", async () => {
    const { org, admin, season } = await withSeason("s3-restore-live");
    expectError(
      await admin.post(`${sUrl(org.orgId, season.id)}/restore`, {
        expectedVersion: season.version,
      }),
      422,
      "validation_failed",
    );
  });
});

describe("[US3-5, FR-005] delete a season", () => {
  it("an empty season is deleted (204), leaves the card and the archived list, and is 410 afterwards; the activity names it", async () => {
    const { org, admin } = await newAdminOrg(w, "s3-del");
    const s = await createSeason(admin, org.orgId, { name: "Spring 2027 Flag" });
    const before = await orgAuditCount(w, org.orgId);
    const res = await admin.post(`${sUrl(org.orgId, s.id)}/delete`, { expectedVersion: s.version });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect((await orgDetail(admin, org.orgId)).seasons).toMatchObject({
      items: [],
      archivedCount: 0,
    });
    expectError(await admin.get(sUrl(org.orgId, s.id)), 410, "gone");
    expect(await orgAuditCount(w, org.orgId)).toBe(before + 1);
    expect((await orgActivityItems(admin, org.orgId))[0]).toMatchObject({
      action: "season.deleted",
      season: { name: "Spring 2027 Flag" },
    });
    expect(await w.sql("select 1 from app.season where id = $1", [s.id])).toEqual([]);
  });

  it("a season with divisions cannot be deleted: 409 season_not_empty, until every division is removed", async () => {
    const { org, admin, season } = await withSeason("s3-del-full");
    expect(season.can.delete).toBe(false);
    expectError(
      await admin.post(`${sUrl(org.orgId, season.id)}/delete`, { expectedVersion: season.version }),
      409,
      "season_not_empty",
    );
    expect(await seasonDetail(admin, org.orgId, season.id)).toEqual(season);
    let page = season;
    for (const d of season.divisions)
      page = parsed(
        await admin.post(`${dUrl(org.orgId, season.id, d.id)}/remove`, {
          expectedVersion: d.version,
        }),
        200,
        SeasonDetail,
      );
    expect(page.can.delete).toBe(true);
    expect(
      (await admin.post(`${sUrl(org.orgId, season.id)}/delete`, { expectedVersion: page.version }))
        .status,
    ).toBe(204);
  });

  it("an archived empty season must be restored before it can be deleted (409 season_archived)", async () => {
    const { org, admin } = await newAdminOrg(w, "s3-del-arch");
    const s = await createSeason(admin, org.orgId);
    const a = parsed(
      await admin.post(`${sUrl(org.orgId, s.id)}/archive`, { expectedVersion: s.version }),
      200,
      SeasonDetail,
    );
    expectError(
      await admin.post(`${sUrl(org.orgId, s.id)}/delete`, { expectedVersion: a.version }),
      409,
      "season_archived",
    );
    const r = parsed(
      await admin.post(`${sUrl(org.orgId, s.id)}/restore`, { expectedVersion: a.version }),
      200,
      SeasonDetail,
    );
    expect(
      (await admin.post(`${sUrl(org.orgId, s.id)}/delete`, { expectedVersion: r.version })).status,
    ).toBe(204);
  });
});

describe("[US3-6, FR-014] two admins editing the same thing: the second save is refused, nothing is overwritten", () => {
  async function twoAdmins(tag: string) {
    const base = await withSeason(tag);
    const marcus = await w.signIn(`${tag}-marcus`);
    await addCoAdminWithMfa(base.admin, base.org.orgId, marcus);
    return { ...base, marcus };
  }

  it("a stale season save is 409 edit_conflict naming the other admin, with the current page; the stale values are not applied", async () => {
    const { org, admin, marcus, season } = await twoAdmins("s3-conf");
    // Dana (admin) has the page open at version 1; Marcus saves first
    const marcusPage = await updateSeasonAs(marcus, org.orgId, season.id, {
      endDate: "2027-11-21",
    });
    const before = await orgAuditCount(w, org.orgId);
    const res = await admin.patch(sUrl(org.orgId, season.id), {
      name: "Dana's rename",
      expectedVersion: season.version,
    });
    expectError(res, 409, "edit_conflict");
    const c = conflictOf(res.body);
    expect(c.changedBy).toEqual({ name: fullName(marcus), isMe: false });
    expect(Math.abs(Date.parse(c.changedAt) - Date.parse(marcusPage.updatedAt))).toBeLessThan(1000);
    // `isMe` is relative to the viewer, so the page is compared with what the refused admin reads, not Marcus's copy
    const danaView = await seasonDetail(admin, org.orgId, season.id);
    expect(c.current).toEqual(danaView);
    expect(danaView.version).toBe(marcusPage.version);
    expect(danaView.endDate).toBe(marcusPage.endDate);
    expect(c.current.name, "Dana's rename was not applied").toBe("Fall 2027");
    expect(c.current.endDate).toBe("2027-11-21");
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    // retrying on the current version works
    expect(
      (
        await updateSeasonAs(
          admin,
          org.orgId,
          season.id,
          { name: "Dana's rename" },
          c.current.version,
        )
      ).name,
    ).toBe("Dana's rename");
  });

  it("the conflict says isMe true when the last change was the caller's own (a second phone)", async () => {
    const { org, admin, season } = await twoAdmins("s3-conf-me");
    await updateSeasonAs(admin, org.orgId, season.id, { endDate: "2027-11-21" });
    const res = await admin.patch(sUrl(org.orgId, season.id), {
      endDate: "2027-12-01",
      expectedVersion: season.version,
    });
    expectError(res, 409, "edit_conflict");
    expect(conflictOf(res.body).changedBy).toEqual({ name: fullName(admin), isMe: true });
  });

  it("the other admin's name survives their removal from the org (read from the audit entry, data-model 6.4)", async () => {
    const { org, admin, marcus, season } = await twoAdmins("s3-conf-gone");
    await updateSeasonAs(marcus, org.orgId, season.id, { endDate: "2027-11-21" });
    const membershipId = await membershipIdOf(admin, org.orgId, marcus);
    expect(
      (await admin.post(`/v1/admin/orgs/${org.orgId}/admins/${membershipId}/remove`)).status,
    ).toBe(204);
    const res = await admin.patch(sUrl(org.orgId, season.id), {
      name: "Late",
      expectedVersion: season.version,
    });
    expectError(res, 409, "edit_conflict");
    expect(conflictOf(res.body).changedBy).toEqual({ name: fullName(marcus), isMe: false });
  });

  it("a stale division edit is 409 with the division's last editor and the whole season page as current", async () => {
    const { org, admin, marcus, season } = await twoAdmins("s3-conf-div");
    const fifth = season.divisions.find((d) => d.name === "5th");
    const url = dUrl(org.orgId, season.id, fifth?.id as string);
    const marcusSaved = parsed(
      await marcus.patch(url, { weightLimitLb: 125, expectedVersion: 1 }),
      200,
      SeasonDetail,
    );
    const res = await admin.patch(url, { weightLimitLb: 110, expectedVersion: 1 });
    expectError(res, 409, "edit_conflict");
    const c = conflictOf(res.body);
    expect(c.changedBy).toEqual({ name: fullName(marcus), isMe: false });
    expect(c.current).toEqual(await seasonDetail(admin, org.orgId, season.id)); // the viewer's own copy: isMe is per viewer
    expect(c.current.divisions.find((d) => d.id === fifth?.id)?.weightLimitLb).toBe(125);
    expect(c.changedAt).toBe(marcusSaved.divisions.find((d) => d.id === fifth?.id)?.updatedAt);
  });

  it("stale archive, restore, delete and division removal are all 409 edit_conflict and change nothing", async () => {
    const { org, admin, marcus, season } = await twoAdmins("s3-conf-all");
    const fifth = season.divisions.find((d) => d.name === "5th");
    const empty = await createSeason(admin, org.orgId, { name: "Empty" });
    // Marcus changes the season, a division and the empty season; Dana still holds the old versions
    await updateSeasonAs(marcus, org.orgId, season.id, { endDate: "2027-11-21" });
    await marcus.patch(dUrl(org.orgId, season.id, fifth?.id as string), {
      weightLimitLb: 125,
      expectedVersion: 1,
    });
    await updateSeasonAs(marcus, org.orgId, empty.id, { endDate: "2027-12-31" });
    const before = await orgAuditCount(w, org.orgId);
    for (const [name, res] of [
      [
        "archive",
        await admin.post(`${sUrl(org.orgId, season.id)}/archive`, { expectedVersion: 1 }),
      ],
      ["delete", await admin.post(`${sUrl(org.orgId, empty.id)}/delete`, { expectedVersion: 1 })],
      [
        "remove division",
        await admin.post(`${dUrl(org.orgId, season.id, fifth?.id as string)}/remove`, {
          expectedVersion: 1,
        }),
      ],
    ] as const) {
      expectError(res, 409, "edit_conflict");
      expect(conflictOf(res.body).changedBy?.name, name).toBe(fullName(marcus));
    }
    expect(await orgAuditCount(w, org.orgId)).toBe(before);
    const now = await seasonDetail(admin, org.orgId, season.id);
    expect(now.archived).toBeNull();
    expect(now.divisions).toHaveLength(4);
    // restore with a stale version: archive properly, then restore against the pre-archive version
    const archived = parsed(
      await admin.post(`${sUrl(org.orgId, season.id)}/archive`, { expectedVersion: now.version }),
      200,
      SeasonDetail,
    );
    expectError(
      await admin.post(`${sUrl(org.orgId, season.id)}/restore`, { expectedVersion: now.version }),
      409,
      "edit_conflict",
    );
    expect((await seasonDetail(admin, org.orgId, season.id)).archived).not.toBeNull();
    expect(archived.version).toBe(now.version + 1);
  });
});

describe("[FR-011, SC-003] ids that are not in the path's season or org are 410 gone (for an admin of the path org)", () => {
  it("a division of another season of the same org under this season's path is 410, and so is a division or season of another org", async () => {
    const mine = await withSeason("s3-path-a");
    const other = await createSeason(mine.admin, mine.org.orgId, { name: "Fall 2028" });
    await addDivision(mine.admin, mine.org.orgId, other.id, { name: "Only here" });
    const theirs = await withSeason("s3-path-b");
    const otherPage = await seasonDetail(mine.admin, mine.org.orgId, other.id);
    const foreignDivision = otherPage.divisions[0]?.id as string;
    const o = mine.org.orgId;
    const s = mine.season.id;

    expectError(
      await mine.admin.patch(dUrl(o, s, foreignDivision), { name: "x", expectedVersion: 1 }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${dUrl(o, s, foreignDivision)}/remove`, { expectedVersion: 1 }),
      410,
      "gone",
    );
    // another org's season and division under my org's path
    const theirDiv = theirs.season.divisions[0]?.id as string;
    expectError(await mine.admin.get(sUrl(o, theirs.season.id)), 410, "gone");
    expectError(
      await mine.admin.patch(sUrl(o, theirs.season.id), { name: "x", expectedVersion: 1 }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${sUrl(o, theirs.season.id)}/archive`, { expectedVersion: 1 }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${sUrl(o, theirs.season.id)}/restore`, { expectedVersion: 1 }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${sUrl(o, theirs.season.id)}/delete`, { expectedVersion: 1 }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${sUrl(o, theirs.season.id)}/divisions`, {
        id: crypto.randomUUID(),
        name: "x",
        basis: "grade",
        rangeFrom: 1,
        rangeTo: 2,
        weightLimitLb: null,
      }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.patch(dUrl(o, theirs.season.id, theirDiv), {
        name: "x",
        expectedVersion: 1,
      }),
      410,
      "gone",
    );
    expectError(
      await mine.admin.post(`${dUrl(o, theirs.season.id, theirDiv)}/remove`, {
        expectedVersion: 1,
      }),
      410,
      "gone",
    );
    // theirs and mine are exactly as they were
    expect(await seasonDetail(theirs.admin, theirs.org.orgId, theirs.season.id)).toEqual(
      theirs.season,
    );
    expect(await seasonDetail(mine.admin, o, s)).toEqual(mine.season);
    expect((await seasonDetail(mine.admin, o, other.id)).divisions).toHaveLength(1);
  });
});
