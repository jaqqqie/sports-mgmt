// areas: seasons
/**
 * [US1] Set up a season and its divisions, over HTTP (004 contracts/api.md; spec US1-1..7, FR-001..FR-003, FR-006..FR-009,
 * Edge Cases). Tests-first: the season routes and migrations 24-29 do not exist yet, so every call here is 404 today.
 * Each test builds its own org through the operator functions and an MFA-checked first admin.
 */
import { OrgDetail, SeasonDetail, SeasonsSummary } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addDivision,
  addHcyflDivisions,
  createSeason,
  divisionBody,
  expectError,
  HCYFL_DIVISIONS,
  newAdminOrg,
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
const fieldsOf = (b: unknown) => (b as { error: { fields?: Record<string, string> } }).error.fields;

describe("[US1-1] an org with no seasons", () => {
  it("the org page carries an empty Seasons summary with the org's today", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-empty");
    const d = await orgDetail(admin, org.orgId);
    expect(SeasonsSummary.safeParse(d.seasons).success).toBe(true);
    expect(d.seasons.items).toEqual([]);
    expect(d.seasons.archivedCount).toBe(0);
    expect(d.seasons.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("[US1-2, US1-3, FR-001] create a season with Start empty", () => {
  it("201 SeasonDetail with the entered fields, no divisions, version 1, and the admin as updatedBy", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-create");
    const body = seasonBody({
      name: "  Fall 2027  ", // trimmed by the schema
      sport: "tackle_football",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    });
    const s = parsed(await admin.post(seasonsUrl(org.orgId), body), 201, SeasonDetail);
    expect(s).toMatchObject({
      id: body.id,
      organizationId: org.orgId,
      name: "Fall 2027",
      sport: "tackle_football",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
      archived: null,
      copiedFrom: null,
      version: 1,
      divisions: [],
      limits: { maxDivisions: 30 },
      // FR-005 / contracts: nothing archived, no divisions -> edit, add, archive and delete; not restore
      can: { edit: true, addDivision: true, archive: true, restore: false, delete: true },
    });
    expect(s.updatedBy).toEqual({ name: `${admin.firstName} ${admin.lastName}`, isMe: true });
    // the same page is what GET returns
    expect(await seasonDetail(admin, org.orgId, body.id)).toEqual(s);
  });

  it("the org page then lists it with its dates, a status and '0 divisions' (divisionCount 0)", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-card0");
    const s = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    const d = await orgDetail(admin, org.orgId);
    expect(d.seasons.items).toEqual([
      {
        id: s.id,
        name: "Fall 2027",
        sport: "tackle_football",
        startDate: "2027-08-03",
        endDate: "2027-11-14",
        status: s.status,
        divisionCount: 0,
      },
    ]);
  });
});

describe("[US1 independent test, US1-4, FR-007, FR-008] the four HCYFL divisions", () => {
  it("added in a scrambled order they list in grade order with their weight limits; the card says 4", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-hcyfl");
    const s = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    // insertion order 5th, K-2nd, 6th, 3rd-4th: the list must not follow insertion order
    const order = [2, 0, 3, 1].map((i) => HCYFL_DIVISIONS[i]);
    let page = s;
    for (const d of order)
      page = await addDivision(admin, org.orgId, s.id, { ...d, basis: "grade" });
    expect(
      page.divisions.map((d) => [d.name, d.basis, d.rangeFrom, d.rangeTo, d.weightLimitLb]),
    ).toEqual([
      ["K-2nd", "grade", 0, 2, 75],
      ["3rd-4th", "grade", 3, 4, 100],
      ["5th", "grade", 5, 5, 120],
      ["6th", "grade", 6, 6, 130],
    ]);
    expect(page.version, "adding a division does not change the season's own version").toBe(1);
    expect(page.can).toMatchObject({ addDivision: true, delete: false, archive: true });
    for (const d of page.divisions) {
      expect(d.version).toBe(1);
      expect(d.updatedBy?.isMe).toBe(true);
    }
    expect((await orgDetail(admin, org.orgId)).seasons.items[0]?.divisionCount).toBe(4);
    expect((await seasonDetail(admin, org.orgId, s.id)).divisions).toEqual(page.divisions);
  });

  it("a division with no weight limit saves with weightLimitLb null (US1-5: by age, no weight shown)", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-age");
    const s = await createSeason(admin, org.orgId);
    const page = await addDivision(admin, org.orgId, s.id, {
      name: "8U",
      basis: "age",
      rangeFrom: 7,
      rangeTo: 8,
      weightLimitLb: null,
    });
    expect(page.divisions).toHaveLength(1);
    expect(page.divisions[0]).toMatchObject({
      name: "8U",
      basis: "age",
      rangeFrom: 7,
      rangeTo: 8,
      weightLimitLb: null,
    });
  });
});

describe("[FR-008] division order: grade by lowest grade, then age by lowest age, then name (case-insensitive), then id", () => {
  it("grade divisions all precede age divisions (even a 3U before a 5th), and equal ranges sort by name ignoring case", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-order");
    const s = await createSeason(admin, org.orgId);
    const adds: [string, "grade" | "age", number, number][] = [
      ["8U", "age", 7, 8],
      ["b-team", "grade", 3, 4],
      ["4U", "age", 3, 4], // lowest rangeFrom of all (3), but by age
      ["5th", "grade", 5, 5],
      ["A-team", "grade", 3, 4], // same range as b-team; "A" before "b" only when case is ignored
      ["K", "grade", 0, 0],
    ];
    let page = s;
    for (const [name, basis, rangeFrom, rangeTo] of adds)
      page = await addDivision(admin, org.orgId, s.id, {
        name,
        basis,
        rangeFrom,
        rangeTo,
        weightLimitLb: null,
      });
    expect(page.divisions.map((d) => d.name)).toEqual(["K", "A-team", "b-team", "5th", "4U", "8U"]);
  });
});

describe("[Edge Cases] what the spec allows", () => {
  it("overlapping divisions (3rd-4th and 4th-5th) both save with 201", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-overlap");
    const s = await createSeason(admin, org.orgId);
    await addDivision(admin, org.orgId, s.id, { name: "3rd-4th", rangeFrom: 3, rangeTo: 4 });
    const page = await addDivision(admin, org.orgId, s.id, {
      name: "4th-5th",
      rangeFrom: 4,
      rangeTo: 5,
    });
    expect(page.divisions.map((d) => d.name)).toEqual(["3rd-4th", "4th-5th"]);
  });

  it("an 'as of' date before the start (Sep 1 for a Sep 15 start) and one after the end both save with 201", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-asof");
    const before = await createSeason(admin, org.orgId, {
      startDate: "2027-09-15",
      endDate: "2027-12-15",
      ageAsOf: "2027-09-01",
    });
    expect(before.ageAsOf).toBe("2027-09-01");
    const after = await createSeason(admin, org.orgId, {
      startDate: "2027-09-15",
      endDate: "2027-12-15",
      ageAsOf: "2028-01-31",
    });
    expect(after.ageAsOf).toBe("2028-01-31");
  });

  it("a season spanning a new year (Nov to Feb) saves; only end >= start is required (end == start also saves)", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-span");
    const winter = await createSeason(admin, org.orgId, {
      startDate: "2027-11-01",
      endDate: "2028-02-28",
    });
    expect(winter.endDate).toBe("2028-02-28");
    const oneDay = await createSeason(admin, org.orgId, {
      startDate: "2027-12-04",
      endDate: "2027-12-04",
    });
    expect(oneDay.startDate).toBe(oneDay.endDate);
  });

  it("the date bounds are inclusive: 2000-01-01 and 2099-12-31 save", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-bounds");
    const s = await createSeason(admin, org.orgId, {
      startDate: "2000-01-01",
      endDate: "2099-12-31",
      ageAsOf: "2000-01-01",
    });
    expect([s.startDate, s.endDate]).toEqual(["2000-01-01", "2099-12-31"]);
  });
});

describe("[US1-7, FR-003, FR-006] status and order on the card, relative to the org's today", () => {
  it("current from start to end inclusive, upcoming, ended; two seasons at once are both current; order is current, upcoming, ended, start descending", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-status");
    const today = await orgToday(admin, org.orgId);
    const mk = (name: string, start: number, end: number) =>
      createSeason(admin, org.orgId, {
        name,
        startDate: shiftIso(today, start),
        endDate: shiftIso(today, end),
      });
    // created in an order that is neither the expected one nor sorted
    const ended = await mk("Ended Ten", -40, -1); // ended yesterday
    const upcoming = await mk("Upcoming", 1, 30); // starts tomorrow
    const endsToday = await mk("Ends Today", -10, 0); // last day is still current
    const startsToday = await mk("Starts Today", 0, 30); // first day is current; newer start than Ends Today
    const earlierUpcoming = await mk("Later Upcoming", 20, 60);
    expect([ended, upcoming, endsToday, startsToday, earlierUpcoming].map((s) => s.status)).toEqual(
      ["ended", "upcoming", "current", "current", "upcoming"],
    );
    const card = (await orgDetail(admin, org.orgId)).seasons;
    expect(card.today).toBe(today);
    // current: Starts Today (start desc: today, then today-10); upcoming: start desc = today+20, today+1; ended
    expect(card.items.map((i) => i.name)).toEqual([
      "Starts Today",
      "Ends Today",
      "Later Upcoming",
      "Upcoming",
      "Ended Ten",
    ]);
    expect(card.items.map((i) => i.status)).toEqual([
      "current",
      "current",
      "upcoming",
      "upcoming",
      "ended",
    ]);
    // the season page agrees with the card and carries the same today
    const page = await seasonDetail(admin, org.orgId, endsToday.id);
    expect(page.status).toBe("current");
    expect(page.today).toBe(today);
  });

  it("each season carries its own division count on the card", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-counts");
    const a = await createSeason(admin, org.orgId, { name: "Has Two", startDate: "2027-08-03" });
    const b = await createSeason(admin, org.orgId, {
      name: "Has None",
      startDate: "2026-08-03",
      endDate: "2026-11-14",
    });
    await addDivision(admin, org.orgId, a.id, { name: "One" });
    await addDivision(admin, org.orgId, a.id, { name: "Two" });
    const items = (await orgDetail(admin, org.orgId)).seasons.items;
    expect(items.find((i) => i.id === a.id)?.divisionCount).toBe(2);
    expect(items.find((i) => i.id === b.id)?.divisionCount).toBe(0);
  });
});

describe("[Edge Cases, FR-001, FR-007] names are unique, case-insensitively", () => {
  it("a season name already used in the org (any case, archived included) is 409 name_taken with fields.name taken, and nothing is created", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-sname");
    const first = await createSeason(admin, org.orgId, { name: "Fall 2027" });
    for (const name of ["Fall 2027", "FALL 2027", "fall 2027"]) {
      const res = await admin.post(seasonsUrl(org.orgId), seasonBody({ name }));
      expectError(res, 409, "name_taken");
      expect(fieldsOf(res.body)).toEqual({ name: "taken" });
    }
    // archived seasons keep their name
    const arch = await admin.post(`${seasonsUrl(org.orgId)}/${first.id}/archive`, {
      expectedVersion: first.version,
    });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    expectError(
      await admin.post(seasonsUrl(org.orgId), seasonBody({ name: "fall 2027" })),
      409,
      "name_taken",
    );
    const d = await orgDetail(admin, org.orgId);
    expect(d.seasons.items).toEqual([]);
    expect(d.seasons.archivedCount).toBe(1);
  });

  it("the same season name in another org is fine", async () => {
    const one = await newAdminOrg(w, "s1-sname-a");
    const two = await newAdminOrg(w, "s1-sname-b");
    await createSeason(one.admin, one.org.orgId, { name: "Fall 2027" });
    expect((await createSeason(two.admin, two.org.orgId, { name: "Fall 2027" })).name).toBe(
      "Fall 2027",
    );
  });

  it("a division name already used in the season (any case) is 409 name_taken with fields.name taken; another season may reuse it", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-dname");
    const s1 = await createSeason(admin, org.orgId);
    const s2 = await createSeason(admin, org.orgId);
    await addDivision(admin, org.orgId, s1.id, { name: "5th" });
    for (const name of ["5th", "5TH"]) {
      const res = await admin.post(
        `${seasonsUrl(org.orgId)}/${s1.id}/divisions`,
        divisionBody({ name }),
      );
      expectError(res, 409, "name_taken");
      expect(fieldsOf(res.body)).toEqual({ name: "taken" });
    }
    expect((await seasonDetail(admin, org.orgId, s1.id)).divisions).toHaveLength(1);
    expect((await addDivision(admin, org.orgId, s2.id, { name: "5th" })).divisions).toHaveLength(1);
  });
});

describe("[US1-6, FR-001, FR-007] validation: 422 validation_failed with the field named, and nothing saved", () => {
  const seasonCases: [string, Record<string, unknown>, string][] = [
    ["end before start", { startDate: "2027-11-14", endDate: "2027-08-03" }, "endDate"],
    ["blank name", { name: "   " }, "name"],
    ["name of 61 characters", { name: "x".repeat(61) }, "name"],
    ["unknown sport", { sport: "baseball" }, "sport"],
    ["start before 2000", { startDate: "1999-12-31" }, "startDate"],
    ["end after 2099", { endDate: "2100-01-01" }, "endDate"],
    ["a date that is not on the calendar", { ageAsOf: "2027-02-30" }, "ageAsOf"],
    ["a malformed date", { startDate: "08/03/2027" }, "startDate"],
  ];
  it.each(seasonCases)("create season: %s", async (_n, over, field) => {
    const { org, admin } = await newAdminOrg(w, "s1-v-season");
    const res = await admin.post(seasonsUrl(org.orgId), { ...seasonBody(), ...over });
    expectError(res, 422, "validation_failed");
    expect(fieldsOf(res.body), JSON.stringify(res.body)).toHaveProperty(field);
    expect((await orgDetail(admin, org.orgId)).seasons.items).toEqual([]);
  });

  it("a 60-character name and a 1-character name save (the limits are inclusive)", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-v-name");
    expect((await createSeason(admin, org.orgId, { name: "x".repeat(60) })).name).toHaveLength(60);
    expect((await createSeason(admin, org.orgId, { name: "y" })).name).toBe("y");
  });

  const divisionCases: [string, Record<string, unknown>, string][] = [
    ["grade 'to' below 'from'", { basis: "grade", rangeFrom: 4, rangeTo: 3 }, "rangeTo"],
    ["age 'to' below 'from'", { basis: "age", rangeFrom: 8, rangeTo: 7 }, "rangeTo"],
    ["grade above 12", { basis: "grade", rangeFrom: 12, rangeTo: 13 }, "rangeTo"],
    ["grade below K", { basis: "grade", rangeFrom: -1, rangeTo: 2 }, "rangeFrom"],
    ["age below 3", { basis: "age", rangeFrom: 2, rangeTo: 5 }, "rangeFrom"],
    ["age above 19", { basis: "age", rangeFrom: 18, rangeTo: 20 }, "rangeTo"],
    ["weight 39 lb", { weightLimitLb: 39 }, "weightLimitLb"],
    ["weight 301 lb", { weightLimitLb: 301 }, "weightLimitLb"],
    ["a fractional weight", { weightLimitLb: 99.5 }, "weightLimitLb"],
    ["blank name", { name: " " }, "name"],
    ["name of 41 characters", { name: "x".repeat(41) }, "name"],
    ["unknown basis", { basis: "weight" }, "basis"],
  ];
  it.each(divisionCases)("add division: %s", async (_n, over, field) => {
    const { org, admin } = await newAdminOrg(w, "s1-v-div");
    const s = await createSeason(admin, org.orgId);
    const res = await admin.post(`${seasonsUrl(org.orgId)}/${s.id}/divisions`, {
      ...divisionBody(),
      ...over,
    });
    expectError(res, 422, "validation_failed");
    expect(fieldsOf(res.body), JSON.stringify(res.body)).toHaveProperty(field);
    expect((await seasonDetail(admin, org.orgId, s.id)).divisions).toEqual([]);
  });

  it("the inclusive limits save: grade 0 to 12, ages 3 to 19, weights 40 and 300", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-v-edge");
    const s = await createSeason(admin, org.orgId);
    await addDivision(admin, org.orgId, s.id, {
      name: "All grades",
      basis: "grade",
      rangeFrom: 0,
      rangeTo: 12,
      weightLimitLb: 40,
    });
    const page = await addDivision(admin, org.orgId, s.id, {
      name: "All ages",
      basis: "age",
      rangeFrom: 3,
      rangeTo: 19,
      weightLimitLb: 300,
    });
    expect(page.divisions).toHaveLength(2);
  });
});

describe("[FR-009] at most 30 divisions per season", () => {
  it("the 31st is 409 division_limit and the season stays at 30; can.addDivision turns false at 30", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-limit");
    const s = await createSeason(admin, org.orgId);
    let page = s;
    for (let i = 1; i <= 29; i++)
      page = await addDivision(admin, org.orgId, s.id, { name: `Div ${i}`, weightLimitLb: null });
    expect(page.can.addDivision).toBe(true);
    page = await addDivision(admin, org.orgId, s.id, { name: "Div 30", weightLimitLb: null });
    expect(page.divisions).toHaveLength(30);
    expect(page.can.addDivision).toBe(false);
    expect(page.limits.maxDivisions).toBe(30);
    expectError(
      await admin.post(
        `${seasonsUrl(org.orgId)}/${s.id}/divisions`,
        divisionBody({ name: "Div 31" }),
      ),
      409,
      "division_limit",
    );
    expect((await seasonDetail(admin, org.orgId, s.id)).divisions).toHaveLength(30);
  }, 60_000);
});

describe("[FR-010 / US1] the org page payload", () => {
  it("OrgDetail still parses as a whole with seasons on it, and GET of an unknown season id is 410 gone", async () => {
    const { org, admin } = await newAdminOrg(w, "s1-gone");
    const s = await createSeason(admin, org.orgId);
    await addHcyflDivisions(admin, org.orgId, s.id);
    expect(OrgDetail.safeParse((await admin.get(`/v1/admin/orgs/${org.orgId}`)).body).success).toBe(
      true,
    );
    expectError(
      await admin.get(`${seasonsUrl(org.orgId)}/00000000-0000-4000-8000-00000000dead`),
      410,
      "gone",
    );
  });
});
