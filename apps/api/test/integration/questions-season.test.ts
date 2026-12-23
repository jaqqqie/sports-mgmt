// areas: registration, seasons
/** [047 A1] The sign-up questions of a season: defaults, copy, stale and invalid saves, who may, and the parent's link. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Questions, questionsUrl, setQuestions, steppingClock } from "./_details-util.js";
import type { Actor, World } from "./_harness.js";
import { officeUser } from "./_office.js";
import { guardianWith, openWorld } from "./_registration-util.js";
import { createSeason, expectError, isoDate, newAdminOrg, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
const clock = steppingClock();
let club: Awaited<ReturnType<typeof openWorld>>;
let url: string;
let other: Actor;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  club = await openWorld(w, "questions");
  url = questionsUrl(club.org.orgId, club.seasonId);
  other = (await newAdminOrg(w, "questions-other")).admin;
});
afterAll(async () => {
  await w.close();
});

describe("season questions", () => {
  it("starts from the sport's list, without the always-asked items", async () => {
    const q = parsed(await club.admin.get(url), 200, Questions);
    expect(q.version).toBe(0);
    expect(q.items).toContain("helmet");
    for (const item of ["tshirt", "address", "contact_1", "health"])
      expect(q.items).not.toContain(item);
    const cheer = await createSeason(club.admin, club.org.orgId, {
      name: "Cheer",
      sport: "cheer",
      startDate: isoDate(60),
      endDate: isoDate(150),
      ageAsOf: isoDate(90),
    });
    const c = parsed(await club.admin.get(questionsUrl(club.org.orgId, cheer.id)), 200, Questions);
    expect(c.items).toContain("tshirt");
    expect(c.items).not.toContain("helmet");
  });

  it("saves, refuses a stale or invalid save, and gives the parent the list", async () => {
    const saved = await setQuestions(club, ["jersey", "school"]);
    expect(saved.version).toBe(1);
    expect(saved.items).toContain("school");
    expect(saved.items).not.toContain("helmet");
    const stale = await club.admin.put(url, { expectedVersion: 0, items: ["pants"] });
    expectError(stale, 409, "edit_conflict");
    for (const items of [["shoe"], ["jersey", "jersey"], ["health"]]) {
      const res = await club.admin.put(url, { expectedVersion: 1, items });
      expect([400, 422], JSON.stringify(res.body)).toContain(res.status);
    }
    expect(parsed(await club.admin.get(url), 200, Questions).items).toContain("school");

    const { actor: parent } = await guardianWith(w, "parent");
    const page = (await parent.post("/v1/registration-links/lookup", { code: club.code })).body as {
      questions: { version: number; items: string[] };
    };
    expect(page.questions.version).toBe(1);
    expect(page.questions.items).toContain("school");
  });

  it("is copied with a copied season", async () => {
    const copy = await createSeason(club.admin, club.org.orgId, {
      name: `Copy ${randomUUID().slice(0, 8)}`,
      startDate: isoDate(400),
      endDate: isoDate(500),
      ageAsOf: isoDate(420),
      copyFromSeasonId: club.seasonId,
    });
    const q = parsed(await club.admin.get(questionsUrl(club.org.orgId, copy.id)), 200, Questions);
    expect(q.version).toBe(1);
    expect(q.items).toContain("school");
    expect(q.items).not.toContain("helmet");
  });

  it("is closed to everyone but those who manage registration", async () => {
    const { actor: parent } = await guardianWith(w, "parent");
    const treasurer = (
      await officeUser(w, club, "treasurer", "tr", { firstName: "Tess", lastName: "Till" })
    ).actor;
    for (const who of [parent, other]) {
      expectError(await who.get(url), 404, "not_found");
      expectError(await who.put(url, { expectedVersion: 1, items: [] }), 404, "not_found");
    }
    const res = await treasurer.put(url, { expectedVersion: 1, items: [] });
    expect([403, 404]).toContain(res.status);
    // another club's admin with their own org in the path
    const theirs = await newAdminOrg(w, "questions-third");
    expectError(await theirs.admin.get(questionsUrl(theirs.org.orgId, club.seasonId)), 410, "gone");
  });
});
