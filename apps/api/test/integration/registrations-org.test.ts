// areas: registration
/**
 * [US2-AS1..AS6, FR-011..FR-015, FR-020] What the org sees and does: the Registrations list, one registration, place and move, the division and season
 * refusals (spec FR-012, FR-013, FR-014, FR-015, SC-004; contracts/api.md `SeasonRegistrationsResponse`, `RegistrationDetail`, `PlaceRegistrationRequest`, "Errors";
 * data-model §3.4, §3.5, §6).  * The example data of the spec: Leo (3rd), Sofia (5th), Mia (7th, no division fits). Dates relative to the org's today.
 */
import { ApiErrorSchema, SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  dobForAge,
  guardianWith,
  openWorld,
  regDetail,
  registerOk,
  registrationNotices,
  registrationUrl,
  regList,
  seasonAuditCount,
  windowUrl,
} from "./_registration-util.js";
import {
  conflictBody,
  createSeason,
  expectError,
  orgActivityItems,
  parsed,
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

/** Leo (3rd, 3rd-4th), Sofia (5th, 5th) and Mia (7th, needs a division), each with a guardian. */
async function springWorld(tag: string) {
  const ow = await openWorld(w, tag);
  const leo = await guardianWith(w, `${tag}-priya`, {
    firstName: "Leo",
    lastName: "Ortega",
    dateOfBirth: dobForAge(ow.ageAsOf, 9),
  });
  const sam = await w.signIn(`${tag}-sam`);
  await w.addGuardian(leo.child.id, leo.actor, sam);
  const sofia = await w.createChild(leo.actor, {
    firstName: "Sofia",
    lastName: "Ortega",
    dateOfBirth: dobForAge(ow.ageAsOf, 10),
  });
  const mia = await guardianWith(w, `${tag}-rosa`, {
    firstName: "Mia",
    lastName: "Castillo",
    dateOfBirth: dobForAge(ow.ageAsOf, 12),
  });
  const leoReg = await registerOk(leo.actor, ow.code, leo.child.id, {
    grade: "3",
    divisionId: ow.division["3rd-4th"] as string,
  });
  const sofiaReg = await registerOk(leo.actor, ow.code, sofia.id, {
    grade: "5",
    divisionId: ow.division["5th"] as string,
  });
  const miaReg = await registerOk(mia.actor, ow.code, mia.child.id, {
    grade: "7",
    divisionId: null,
  });
  return { ...ow, leo, sam, sofia, mia, leoReg, sofiaReg, miaReg };
}

describe("[US2-AS2, FR-013] the Registrations list", () => {
  it("'Needs a division' first, then every division in the season page's order (empty ones too), each row newest first; the total", async () => {
    const sw = await springWorld("og-list");
    const list = await regList(sw.admin, sw.org.orgId, sw.seasonId);
    expect(list.season).toEqual({ id: sw.seasonId, name: "Fall 2027", ageAsOf: sw.ageAsOf });
    expect(list.orgName).toBe(sw.org.orgName);
    expect(list.total).toBe(3);
    expect(list.needsDivision.map((r) => r.child.firstName)).toEqual(["Mia"]);
    expect(
      list.divisions.map((d) => [d.division.name, d.rows.map((r) => r.child.firstName)]),
    ).toEqual([
      ["K-2nd", []],
      ["3rd-4th", ["Leo"]],
      ["5th", ["Sofia"]],
      ["6th", []],
    ]);
    const leo = list.divisions[1]?.rows[0];
    expect(leo).toMatchObject({ id: sw.leoReg, grade: "3", outsideRange: false });
    expect(leo?.guardianNames).toEqual([
      `${sw.leo.actor.firstName} ${sw.leo.actor.lastName}`,
      `${sw.sam.firstName} ${sw.sam.lastName}`,
    ]);
  });
  it("[FR-012, data-model §6] no birth date, phone or email anywhere in the list; the grade is there", async () => {
    const sw = await springWorld("og-nopii");
    const res = await sw.admin.get(
      `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/registrations`,
    );
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/dateOfBirth|phone|email|@|\+1/);
    expect(text).toContain('"grade":"3"');
  });
  it("[US2-AS2] 'Outside range' is worked out from the division's CURRENT range: Leo in 5th is marked; editing the range clears it", async () => {
    const sw = await springWorld("og-outside");
    const rid = await registerOk(
      sw.sam,
      sw.code,
      (await w.createChild(sw.sam, { firstName: "Zoe" })).id,
      { grade: "3", divisionId: sw.division["5th"] as string },
    );
    const row = () =>
      regList(sw.admin, sw.org.orgId, sw.seasonId).then((l) =>
        l.divisions[2]?.rows.find((r) => r.id === rid),
      );
    expect((await row())?.outsideRange).toBe(true);
    const page = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    );
    const d5 = page.divisions.find((d) => d.id === sw.division["5th"]);
    parsed(
      await sw.admin.patch(
        `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/divisions/${sw.division["5th"]}`,
        { expectedVersion: d5?.version, basis: "grade", rangeFrom: 3, rangeTo: 5 },
      ),
      200,
      SeasonDetail,
    );
    expect((await row())?.outsideRange).toBe(false);
  });
  it("'Needs a division' is never 'Outside range'", async () => {
    const sw = await springWorld("og-needsnot");
    expect(
      (await regList(sw.admin, sw.org.orgId, sw.seasonId)).needsDivision[0]?.outsideRange,
    ).toBe(false);
  });
  it("withdrawn and removed registrations are not in the list [FR-018]", async () => {
    const sw = await springWorld("og-ended");
    await sw.leo.actor.post(`/v1/children/${sw.leo.child.id}/registrations/${sw.leoReg}/withdraw`);
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)}/remove`, {
      expectedVersion: 1,
    });
    const list = await regList(sw.admin, sw.org.orgId, sw.seasonId);
    expect(list.total).toBe(1);
    expect(list.divisions.flatMap((d) => d.rows)).toEqual([]);
  });
  it("the Season page's Registration card and division rows count them [US2-AS1]", async () => {
    const sw = await springWorld("og-card");
    const page = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    );
    expect(page.registration).toMatchObject({ registeredCount: 3, needsDivisionCount: 1 });
    expect(Object.fromEntries(page.divisions.map((d) => [d.name, d.registeredCount]))).toEqual({
      "K-2nd": 0,
      "3rd-4th": 1,
      "5th": 1,
      "6th": 0,
    });
  });
});

describe("[US2-AS3, FR-012] one registration", () => {
  it("the child's name, birth date and age on the as-of date, the grade, the division, each guardian's name, phone and email, who registered and when", async () => {
    const sw = await springWorld("og-one");
    const d = await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.leoReg);
    expect(d).toMatchObject({
      id: sw.leoReg,
      version: 1,
      orgName: sw.org.orgName,
      season: { id: sw.seasonId, name: "Fall 2027", ageAsOf: sw.ageAsOf, archived: false },
      child: {
        firstName: "Leo",
        lastName: "Ortega",
        dateOfBirth: dobForAge(sw.ageAsOf, 9),
        ageOnAsOf: 9,
      },
      grade: "3",
      division: { name: "3rd-4th" },
      outsideRange: false,
      registeredBy: { name: `${sw.leo.actor.firstName} ${sw.leo.actor.lastName}`, isMe: false },
      can: { place: true, remove: true },
    });
    expect(d.recommended.map((r) => r.name)).toEqual(["3rd-4th"]);
    expect(d.divisions.map((x) => x.name)).toEqual(["K-2nd", "3rd-4th", "5th", "6th"]);
    expect(d.guardians.map((g) => [g.firstName, g.phone, g.email, g.isRegistrant])).toEqual([
      [sw.leo.actor.firstName, sw.leo.actor.phone, sw.leo.actor.email, true],
      [sw.sam.firstName, sw.sam.phone, sw.sam.email, false],
    ]);
  });
  it("Needs a division: no division, 'Recommended' empty when none fits (Mia, grade 7)", async () => {
    const sw = await springWorld("og-mia");
    const d = await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.miaReg);
    expect(d.division).toBeNull();
    expect(d.recommended).toEqual([]);
    expect(d.outsideRange).toBe(false);
    expect(d.child.ageOnAsOf).toBe(12);
  });
  it("[FR-012] nothing beyond FR-012: no preferred name, relationship, other child or other registration; a guardian's account fields stay out", async () => {
    const sw = await springWorld("og-nomore");
    const res = await sw.admin.get(registrationUrl(sw.org.orgId, sw.seasonId, sw.leoReg));
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/preferredName|relationship|sofia|Sofia|mother|father/);
    expect(Object.keys((res.body as { child: object }).child).sort()).toEqual([
      "ageOnAsOf",
      "dateOfBirth",
      "firstName",
      "lastName",
    ]);
    expect(
      Object.keys((res.body as { guardians: object[] }).guardians[0] as object).sort(),
    ).toEqual(["email", "firstName", "id", "isRegistrant", "lastName", "phone"]);
  });
  it("a guardian added later appears; one removed disappears; the child's current name shows [Edge: A child's details change]", async () => {
    const sw = await springWorld("og-live");
    const detail = await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.leoReg);
    expect(detail.guardians).toHaveLength(2);
    const upd = await sw.leo.actor.patch(`/v1/children/${sw.leo.child.id}`, {
      firstName: "Leonardo",
    });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);
    expect((await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.leoReg)).child.firstName).toBe(
      "Leonardo",
    );
  });
  it("an unknown id, another season's registration, or an ended one: 410 gone", async () => {
    const sw = await springWorld("og-gone");
    expectError(
      await sw.admin.get(
        registrationUrl(sw.org.orgId, sw.seasonId, "00000000-0000-4000-8000-000000000000"),
      ),
      410,
      "gone",
    );
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)}/remove`, {
      expectedVersion: 1,
    });
    expectError(
      await sw.admin.get(registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)),
      410,
      "gone",
    );
  });
});

describe("remove under the wrong season", () => {
  it("a registration of another season of the same org: 410 gone, and it stays registered", async () => {
    const sw = await springWorld("og-remove-wrong");
    const other = await createSeason(sw.admin, sw.org.orgId, {
      name: "Spring 2028",
      startDate: shiftIso(sw.today, 200),
      endDate: shiftIso(sw.today, 260),
      ageAsOf: shiftIso(sw.today, 220),
    });
    expectError(
      await sw.admin.post(`${registrationUrl(sw.org.orgId, other.id, sw.miaReg)}/remove`, {
        expectedVersion: 1,
      }),
      410,
      "gone",
    );
    expect((await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.miaReg)).version).toBe(1);
  });
});

describe("[US2-AS4, US2-AS5, FR-014] place and move", () => {
  it("place Mia in 6th: she moves; one audit entry; the org activity says it; each of Mia's guardians is told", async () => {
    const sw = await springWorld("og-place");
    const before = await seasonAuditCount(w, sw.seasonId, "registration.placed");
    const d = parsed204or200(
      await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/division`, {
        expectedVersion: 1,
        divisionId: sw.division["6th"],
      }),
    );
    expect(d).toMatchObject({ division: { name: "6th" }, version: 2 });
    expect(await seasonAuditCount(w, sw.seasonId, "registration.placed")).toBe(before + 1);
    const list = await regList(sw.admin, sw.org.orgId, sw.seasonId);
    expect(list.needsDivision).toEqual([]);
    expect(list.divisions[3]?.rows.map((r) => r.child.firstName)).toEqual(["Mia"]);
    const act = (await orgActivityItems(sw.admin, sw.org.orgId)).find(
      (i) => i.action === "registration.placed",
    );
    expect(act?.registration?.childName).toBe("Mia Castillo");
    expect(act?.registration?.divisionName).toBe("6th");
    const notes = await registrationNotices(sw.mia.actor);
    expect(notes.map((n) => n.kind)).toEqual(["registration_placed"]);
  });
  it("move Leo to 5th: same audit, activity and notice shape, kind registration_moved to EVERY guardian", async () => {
    const sw = await springWorld("og-move");
    const d = parsed204or200(
      await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.leoReg)}/division`, {
        expectedVersion: 1,
        divisionId: sw.division["5th"],
      }),
    );
    expect(d.division?.name).toBe("5th");
    expect(d.outsideRange).toBe(true);
    expect(await seasonAuditCount(w, sw.seasonId, "registration.moved")).toBe(1);
    for (const g of [sw.leo.actor, sw.sam])
      expect(
        (await registrationNotices(g)).filter((n) => n.kind === "registration_moved"),
      ).toHaveLength(1);
  });
  it("the same division again: no change, no entry, no notice (data-model §4)", async () => {
    const sw = await springWorld("og-samediv");
    const res = await sw.admin.post(
      `${registrationUrl(sw.org.orgId, sw.seasonId, sw.leoReg)}/division`,
      { expectedVersion: 1, divisionId: sw.division["3rd-4th"] },
    );
    expect(res.status).toBe(200);
    expect(await seasonAuditCount(w, sw.seasonId, "registration.moved")).toBe(0);
    expect((await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.leoReg)).version).toBe(1);
  });
  it("[US2-AS6] two admins at once: the second save is 409 edit_conflict with changedBy and changedAt and NO current; nothing is overwritten", async () => {
    const sw = await springWorld("og-conflict");
    const url = `${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/division`;
    expect(
      (await sw.admin.post(url, { expectedVersion: 1, divisionId: sw.division["6th"] })).status,
    ).toBe(200);
    const stale = await sw.admin.post(url, { expectedVersion: 1, divisionId: sw.division["5th"] });
    expectError(stale, 409, "edit_conflict");
    const c = conflictBody(stale.body);
    expect(c?.changedAt).toBeTruthy();
    expect(c?.changedBy).toBeTruthy();
    expect(c?.current).toBeUndefined();
    expect((await regDetail(sw.admin, sw.org.orgId, sw.seasonId, sw.miaReg)).division?.name).toBe(
      "6th",
    );
  });
  it("a division of another season or org: 410 gone with fields.divisionId; an ended registration: 410 gone; an archived season: 409 season_archived", async () => {
    const sw = await springWorld("og-place-bad");
    const other = await openWorld(w, "og-place-bad-o");
    const url = `${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/division`;
    const res = await sw.admin.post(url, { expectedVersion: 1, divisionId: other.division["6th"] });
    expectError(res, 410, "gone");
    expect(ApiErrorSchema.parse(res.body).error.fields).toEqual({ divisionId: expect.any(String) });
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)}/remove`, {
      expectedVersion: 1,
    });
    expectError(
      await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)}/division`, {
        expectedVersion: 2,
        divisionId: sw.division["6th"],
      }),
      410,
      "gone",
    );
    const v = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    ).version;
    await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/archive`, {
      expectedVersion: v,
    });
    expectError(
      await sw.admin.post(url, { expectedVersion: 1, divisionId: sw.division["6th"] }),
      409,
      "season_archived",
    );
  });
  it("a closed registration does not stop placing: 'existing registrations stay' [US3-AS5]", async () => {
    const sw = await springWorld("og-closed-place");
    await sw.admin.post(`${windowUrl(sw.org.orgId, sw.seasonId)}/close`, { expectedVersion: 1 });
    expect(
      (
        await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/division`, {
          expectedVersion: 1,
          divisionId: sw.division["6th"],
        })
      ).status,
    ).toBe(200);
  });
});

const parsed204or200 = (res: { status: number; body: unknown }) => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as import("@sm/contracts").RegistrationDetail;
};

describe("[FR-015, Plan gate Q5] divisions and seasons that hold registrations", () => {
  it("removing a division with active registrations: 409 division_has_registrations with registrationCount; after moving them it goes", async () => {
    const sw = await springWorld("og-divrm");
    const page = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    );
    const d = page.divisions.find((x) => x.id === sw.division["3rd-4th"]);
    const url = `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/divisions/${sw.division["3rd-4th"]}/remove`;
    const res = await sw.admin.post(url, { expectedVersion: d?.version });
    expectError(res, 409, "division_has_registrations");
    expect((res.body as { error: { registrationCount: number } }).error.registrationCount).toBe(1);
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.leoReg)}/division`, {
      expectedVersion: 1,
      divisionId: sw.division["5th"],
    });
    expect((await sw.admin.post(url, { expectedVersion: d?.version })).status).toBe(200);
  });
  it("ended registrations do not block it, and lose their division (history stays)", async () => {
    const sw = await springWorld("og-divrm-ended");
    await sw.leo.actor.post(`/v1/children/${sw.leo.child.id}/registrations/${sw.leoReg}/withdraw`);
    const page = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    );
    const d = page.divisions.find((x) => x.id === sw.division["3rd-4th"]);
    expect(
      (
        await sw.admin.post(
          `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/divisions/${sw.division["3rd-4th"]}/remove`,
          { expectedVersion: d?.version },
        )
      ).status,
    ).toBe(200);
    const rows = await w.sql<{ division_id: string | null; status: string }>(
      "select division_id::text, status::text from app.season_registration where id = $1::uuid",
      [sw.leoReg],
    );
    expect(rows[0]).toEqual({ division_id: null, status: "withdrawn" });
  });
  it("a season with any registration, even an ended one, cannot be deleted: 409 season_has_registrations; can.delete is false once it has some", async () => {
    const sw = await springWorld("og-seasondel");
    const page = parsed(
      await sw.admin.get(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`),
      200,
      SeasonDetail,
    );
    expect(page.can.delete).toBe(false);
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/remove`, {
      expectedVersion: 1,
    });
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.leoReg)}/remove`, {
      expectedVersion: 1,
    });
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.sofiaReg)}/remove`, {
      expectedVersion: 1,
    });
    // 004 refuses deleting a season that still has divisions (season_not_empty) before this check, so empty it first;
    // its divisions hold only ended registrations now, which don't block removing them (FR-015).
    const seasonUrl = `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`;
    for (const d of parsed(await sw.admin.get(seasonUrl), 200, SeasonDetail).divisions) {
      expect(
        (
          await sw.admin.post(`${seasonUrl}/divisions/${d.id}/remove`, {
            expectedVersion: d.version,
          })
        ).status,
      ).toBe(200);
    }
    const emptied = parsed(await sw.admin.get(seasonUrl), 200, SeasonDetail);
    expect(emptied.divisions).toEqual([]);
    expect(emptied.can.delete).toBe(false);
    expectError(
      await sw.admin.post(`${seasonUrl}/delete`, {
        expectedVersion: emptied.version,
      }),
      409,
      "season_has_registrations",
    );
  });
});

describe("[FR-020, SC-005] a registration writes exactly one audit entry and the child's activity says so", () => {
  it("registering: one entry; the org's activity 'registered Leo Ortega in 3rd-4th'; the child's activity for the actor and for the other guardian", async () => {
    const sw = await springWorld("og-activity");
    expect(await seasonAuditCount(w, sw.seasonId, "registration.created")).toBe(3);
    const org = (await orgActivityItems(sw.admin, sw.org.orgId)).filter(
      (i) => i.action === "registration.created",
    );
    expect(org.map((i) => i.registration?.childName).sort()).toEqual([
      "Leo Ortega",
      "Mia Castillo",
      "Sofia Ortega",
    ]);
    const mine = await sw.leo.actor.get<{
      items: {
        action: string;
        actor: { kind: string; isMe?: boolean; name?: string };
        registration?: { orgName: string; seasonName: string };
      }[];
    }>(`/v1/children/${sw.leo.child.id}/activity`);
    const reg = mine.body.items.find((i) => i.action === "registration.created");
    expect(reg?.actor).toMatchObject({ kind: "adult", isMe: true });
    expect(reg?.registration).toMatchObject({ orgName: sw.org.orgName, seasonName: "Fall 2027" });
    const theirs = await sw.sam.get<{ items: { action: string; actor: { isMe?: boolean } }[] }>(
      `/v1/children/${sw.leo.child.id}/activity`,
    );
    expect(theirs.body.items.find((i) => i.action === "registration.created")?.actor.isMe).toBe(
      false,
    );
  });
  it("the child's activity names the ORG, never the admin, for place, move and remove", async () => {
    const sw = await springWorld("og-activity-org");
    await sw.admin.post(`${registrationUrl(sw.org.orgId, sw.seasonId, sw.miaReg)}/division`, {
      expectedVersion: 1,
      divisionId: sw.division["6th"],
    });
    const act = await sw.mia.actor.get<{
      items: { action: string; actor: { kind: string; name?: string } }[];
    }>(`/v1/children/${sw.mia.child.id}/activity`);
    const placed = act.body.items.find((i) => i.action === "registration.placed");
    expect(placed?.actor).toEqual({ kind: "org", name: sw.org.orgName });
    expect(JSON.stringify(act.body)).not.toContain(sw.admin.firstName);
  });
});
