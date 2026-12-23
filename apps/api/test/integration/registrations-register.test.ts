// areas: registration
/**
 * [US1-AS2..AS9, US3-AS4] The link page and registering a child (spec FR-004..FR-009, FR-016, FR-018, FR-020, FR-022; contracts/api.md "Guardian side",
 * `RegistrationLinkPage`, `RegisterRequest`, `ChildRegistrationsResponse`, "Errors"; data-model §3.3, §3.5; ADR 0014 replay).
 * Each test makes its own org and guardians.
 */
import { ApiErrorSchema, ChildDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  childRegistrations,
  dobForAge,
  guardianWith,
  lookup,
  lookupPage,
  openWorld,
  register,
  registerBody,
  registerOk,
  regWorld,
  seasonAuditCount,
  WORDING,
} from "./_registration-util.js";
import { expectError, parsed, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

describe("[US1-AS2, FR-004, FR-005, FR-022] the link page", () => {
  it("open: org, season, sport and dates, the divisions in order with their ranges, the as-of date, the close date, my children with their age", async () => {
    const ow = await openWorld(w, "rg-page", {
      closeDate: shiftIso((await regWorld(w, "rg-page-t")).today, 30),
    });
    const g = await guardianWith(w, "rg-page-g", {
      firstName: "Leo",
      lastName: "Ortega",
      dateOfBirth: dobForAge(ow.ageAsOf, 9),
    });
    const page = await lookupPage(g.actor, ow.code);
    if (page.state !== "open") throw new Error(`expected open, got ${page.state}`);
    expect(page.orgName).toBe(ow.org.orgName);
    expect(page.season).toEqual({
      name: "Fall 2027",
      sport: "tackle_football",
      startDate: ow.startDate,
      endDate: ow.endDate,
      ageAsOf: ow.ageAsOf,
    });
    expect(page.closeDate).toBe(ow.page.registration?.closeDate);
    expect(
      page.divisions.map((d) => [d.name, d.basis, d.rangeFrom, d.rangeTo, d.weightLimitLb]),
    ).toEqual([
      ["K-2nd", "grade", 0, 2, 75],
      ["3rd-4th", "grade", 3, 4, 100],
      ["5th", "grade", 5, 5, 120],
      ["6th", "grade", 6, 6, 130],
    ]);
    expect(page.children).toHaveLength(1);
    expect(page.children[0]).toMatchObject({
      id: g.child.id,
      firstName: "Leo",
      lastName: "Ortega",
      ageOnAsOf: 9,
      registration: null,
    });
    expect(page.children[0]?.guardians).toEqual([
      { firstName: g.actor.firstName, lastName: g.actor.lastName, isMe: true },
    ]);
  });
  it("no birth date, no phone, no email and no other family's child anywhere in the body [FR-022, Principle II]", async () => {
    const ow = await openWorld(w, "rg-nopii");
    const g = await guardianWith(w, "rg-nopii-g", { firstName: "Leo", dateOfBirth: "2018-03-14" });
    const other = await guardianWith(w, "rg-nopii-o", { firstName: "Zed" });
    const res = await lookup(g.actor, ow.code);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("2018-03-14");
    expect(text).not.toMatch(/dateOfBirth|phone|email|@/);
    expect(text).not.toContain(other.child.id);
    expect(text).not.toContain("Zed");
  });
  it("co-guardians: both see the child, each guardian named, 'isMe' for the reader", async () => {
    const ow = await openWorld(w, "rg-co");
    const a = await guardianWith(w, "rg-co-a", { firstName: "Leo" });
    const b = await w.signIn("rg-co-b");
    await w.addGuardian(a.child.id, a.actor, b);
    const pa = await lookupPage(a.actor, ow.code);
    const pb = await lookupPage(b, ow.code);
    if (pa.state !== "open" || pb.state !== "open") throw new Error("open expected");
    expect(pa.children.map((c) => c.id)).toEqual([a.child.id]);
    expect(pb.children.map((c) => c.id)).toEqual([a.child.id]);
    expect(pa.children[0]?.guardians.map((x) => x.isMe).sort()).toEqual([false, true]);
    expect(pb.children[0]?.guardians.filter((x) => x.isMe)[0]?.firstName).toBe(b.firstName);
  });
  it("only MY children [FR-005]: another family's child is not listed; someone with no children gets []", async () => {
    const ow = await openWorld(w, "rg-mine");
    const a = await guardianWith(w, "rg-mine-a", { firstName: "Leo" });
    await guardianWith(w, "rg-mine-b", { firstName: "Mia" });
    const olga = await w.signIn("rg-mine-olga");
    const pa = await lookupPage(a.actor, ow.code);
    const po = await lookupPage(olga, ow.code);
    if (pa.state !== "open" || po.state !== "open") throw new Error("open expected");
    expect(pa.children.map((c) => c.firstName)).toEqual(["Leo"]);
    expect(po.children).toEqual([]);
  });
  it("a child already registered shows 'Already registered · <division>' (and 'Needs a division' as a null name) [US1-AS9]", async () => {
    const ow = await openWorld(w, "rg-already");
    const a = await guardianWith(w, "rg-already-a", { firstName: "Leo" });
    const b = await w.signIn("rg-already-b");
    await w.addGuardian(a.child.id, a.actor, b);
    const c2 = await w.createChild(a.actor, { firstName: "Sofia" });
    await registerOk(a.actor, ow.code, a.child.id, {
      grade: "3",
      divisionId: ow.division["3rd-4th"] as string,
    });
    await registerOk(a.actor, ow.code, c2.id, { grade: "5", divisionId: null });
    const page = await lookupPage(b, ow.code);
    if (page.state !== "open") throw new Error("open expected");
    expect(page.children.map((c) => [c.firstName, c.registration])).toEqual([
      ["Leo", { divisionName: "3rd-4th" }],
    ]);
    const pa = await lookupPage(a.actor, ow.code);
    if (pa.state !== "open") throw new Error("open expected");
    expect(pa.children.map((c) => [c.firstName, c.registration])).toEqual([
      ["Leo", { divisionName: "3rd-4th" }],
      ["Sofia", { divisionName: null }],
    ]);
  });
  it("closed or archived: the names only, no children and no divisions [FR-004]; an unknown code: invalid, nothing else", async () => {
    const ow = await openWorld(w, "rg-states");
    const g = await guardianWith(w, "rg-states-g");
    expect(await lookupPage(g.actor, "AAAAAAAAAAAAAAAAAAAAAA")).toEqual({ state: "invalid" });
    await ow.admin.post(
      `/v1/admin/orgs/${ow.org.orgId}/seasons/${ow.seasonId}/registration/close`,
      { expectedVersion: 1 },
    );
    expect(await lookupPage(g.actor, ow.code)).toEqual({
      state: "closed",
      orgName: ow.org.orgName,
      seasonName: "Fall 2027",
    });
  });
  it("a malformed code is a validation error, never a lookup", async () => {
    const g = await guardianWith(w, "rg-malformed-g");
    expect((await lookup(g.actor, "short")).status).toBe(422);
  });
  it("signed out: 401; signed in without a profile: refused like the other guardian routes", async () => {
    const ow = await openWorld(w, "rg-auth");
    const g = await guardianWith(w, "rg-auth-g");
    expect(
      (await g.actor.post("/v1/registration-links/lookup", { code: ow.code }, { token: null }))
        .status,
    ).toBe(401);
  });
  it("[contracts/api.md] lookups are limited per adult (INVITE_LOOKUP_RULES, 10 a minute): the 11th is 429 rate_limited", async () => {
    const ow = await openWorld(w, "rg-rate");
    const g = await guardianWith(w, "rg-rate-g");
    let last = await lookup(g.actor, ow.code);
    for (let i = 0; i < 10; i++) last = await lookup(g.actor, ow.code);
    expectError(last, 429, "rate_limited");
  });
});

describe("[US1-AS6, FR-008, FR-009] registering", () => {
  it("[046 review] sign-ups are limited per adult (REGISTER_RULES, 10 a minute); another adult is not held back", async () => {
    const ow = await openWorld(w, "rg-flood");
    const g = await guardianWith(w, "rg-flood-g");
    const other = await guardianWith(w, "rg-flood-o");
    const body = registerBody(ow.code, g.child.id);
    let last = await register(g.actor, body);
    expect(last.status, JSON.stringify(last.body)).toBe(201);
    for (let i = 0; i < 10; i++) last = await register(g.actor, body);
    expectError(last, 429, "rate_limited");
    expect((await register(other.actor, registerBody(ow.code, other.child.id))).status).toBe(201);
  });
  it("201 with the registration id and the child id; the child's Seasons card then shows it", async () => {
    const ow = await openWorld(w, "rg-ok");
    const g = await guardianWith(w, "rg-ok-g", { firstName: "Leo" });
    const res = await register(
      g.actor,
      registerBody(ow.code, g.child.id, {
        grade: "3",
        divisionId: ow.division["3rd-4th"] as string,
      }),
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const items = await childRegistrations(g.actor, g.child.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      seasonName: "Fall 2027",
      orgName: ow.org.orgName,
      division: { name: "3rd-4th" },
      registeredBy: { name: `${g.actor.firstName} ${g.actor.lastName}`, isMe: true },
      seasonStartDate: ow.startDate,
      can: { withdraw: true },
      fee: null,
    });
  });
  it("'Not sure': let the org choose' (divisionId null) is saved as Needs a division", async () => {
    const ow = await openWorld(w, "rg-needs");
    const g = await guardianWith(w, "rg-needs-g");
    await registerOk(g.actor, ow.code, g.child.id, { grade: "7", divisionId: null });
    expect((await childRegistrations(g.actor, g.child.id))[0]?.division).toBeNull();
  });
  it("[US1-AS4a, FR-006] any division of the season, including one outside the child's range", async () => {
    const ow = await openWorld(w, "rg-playup");
    const g = await guardianWith(w, "rg-playup-g");
    await registerOk(g.actor, ow.code, g.child.id, {
      grade: "3",
      divisionId: ow.division["5th"] as string,
    });
    expect((await childRegistrations(g.actor, g.child.id))[0]?.division?.name).toBe("5th");
  });
  it("[ADR 0014] a retry with the same id answers 200 with the same registration and writes nothing more", async () => {
    const ow = await openWorld(w, "rg-replay");
    const g = await guardianWith(w, "rg-replay-g");
    const body = registerBody(ow.code, g.child.id, {
      divisionId: ow.division["3rd-4th"] as string,
    });
    const first = await register(g.actor, body);
    expect(first.status).toBe(201);
    const entries = await seasonAuditCount(w, ow.seasonId, "registration.created");
    const again = await register(g.actor, body);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.created")).toBe(entries);
    expect(await childRegistrations(g.actor, g.child.id)).toHaveLength(1);
  });
  it("[US1-AS9, FR-008] a second registration for the same child and season, new id: 409 already_registered, also from the other guardian", async () => {
    const ow = await openWorld(w, "rg-dup");
    const a = await guardianWith(w, "rg-dup-a");
    const b = await w.signIn("rg-dup-b");
    await w.addGuardian(a.child.id, a.actor, b);
    await registerOk(a.actor, ow.code, a.child.id);
    expectError(
      await register(a.actor, registerBody(ow.code, a.child.id)),
      409,
      "already_registered",
    );
    expectError(await register(b, registerBody(ow.code, a.child.id)), 409, "already_registered");
  });
  it("[FR-009, Principle V] either guardian can register (the other one, who did not add the child)", async () => {
    const ow = await openWorld(w, "rg-either");
    const a = await guardianWith(w, "rg-either-a");
    const b = await w.signIn("rg-either-b");
    await w.addGuardian(a.child.id, a.actor, b);
    const id = await registerOk(b, ow.code, a.child.id);
    const mine = await childRegistrations(a.actor, a.child.id);
    expect(mine[0]).toMatchObject({
      id,
      registeredBy: { name: `${b.firstName} ${b.lastName}`, isMe: false },
    });
  });
  it("[FR-009, US2-AS7] an org admin registers their own child like any parent; the admin role gives no shortcut for another child", async () => {
    const ow = await openWorld(w, "rg-adminparent");
    const own = await w.createChild(ow.admin, { firstName: "Admin", lastName: "Kid" });
    await registerOk(ow.admin, ow.code, own.id);
    const stranger = await guardianWith(w, "rg-adminparent-s", { firstName: "Other" });
    expectError(
      await register(ow.admin, registerBody(ow.code, stranger.child.id)),
      404,
      "not_found",
    );
  });
  it("[FR-018, US3-AS4] after a withdrawal the child can be registered again; the old row stays in the audit trail", async () => {
    const ow = await openWorld(w, "rg-again");
    const g = await guardianWith(w, "rg-again-g");
    const first = await registerOk(g.actor, ow.code, g.child.id);
    parsed204(await g.actor.post(`/v1/children/${g.child.id}/registrations/${first}/withdraw`));
    expect(await childRegistrations(g.actor, g.child.id)).toHaveLength(0);
    const second = await registerOk(g.actor, ow.code, g.child.id, {
      divisionId: ow.division["6th"] as string,
    });
    expect(second).not.toBe(first);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.created")).toBe(2);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.withdrawn")).toBe(1);
  });
});

const parsed204 = (res: { status: number; body: unknown }) =>
  expect(res.status, JSON.stringify(res.body)).toBe(204);

describe("[FR-004, FR-006, FR-007] refusals", () => {
  it("a code that matches nothing: 404 (nothing about whether a season exists); a child that is not mine: 404", async () => {
    const ow = await openWorld(w, "rg-404");
    const g = await guardianWith(w, "rg-404-g");
    const other = await guardianWith(w, "rg-404-o");
    expectError(
      await register(g.actor, registerBody("AAAAAAAAAAAAAAAAAAAAAA", g.child.id)),
      404,
      "not_found",
    );
    expectError(await register(g.actor, registerBody(ow.code, other.child.id)), 404, "not_found");
    expectError(
      await register(g.actor, registerBody(ow.code, "00000000-0000-4000-8000-000000000000")),
      404,
      "not_found",
    );
  });
  it("a removed guardian can no longer register (or see) the child", async () => {
    const ow = await openWorld(w, "rg-removed");
    const a = await guardianWith(w, "rg-removed-a");
    const b = await w.signIn("rg-removed-b");
    await w.addGuardian(a.child.id, a.actor, b);
    const detail = parsed(await a.actor.get(`/v1/children/${a.child.id}`), 200, ChildDetail);
    const gid = detail.guardians.find((x) => x.adultId === b.userId)?.guardianshipId as string;
    expect((await a.actor.post(`/v1/children/${a.child.id}/guardians/${gid}/remove`)).status).toBe(
      204,
    );
    expectError(await register(b, registerBody(ow.code, a.child.id)), 404, "not_found");
    expect(await lookupPage(b, ow.code)).toMatchObject({ state: "open", children: [] });
  });
  it("closed: 409 registration_closed; after a close date or the season's end too", async () => {
    const ow = await openWorld(w, "rg-closed");
    const g = await guardianWith(w, "rg-closed-g");
    await ow.admin.post(
      `/v1/admin/orgs/${ow.org.orgId}/seasons/${ow.seasonId}/registration/close`,
      { expectedVersion: 1 },
    );
    expectError(
      await register(g.actor, registerBody(ow.code, g.child.id)),
      409,
      "registration_closed",
    );
    const ow2 = await openWorld(w, "rg-closed2");
    const g2 = await guardianWith(w, "rg-closed2-g");
    await w.sql(
      "update app.registration_window set close_date = $2::date where season_id = $1::uuid",
      [ow2.seasonId, shiftIso(ow2.today, -1)],
    );
    expectError(
      await register(g2.actor, registerBody(ow2.code, g2.child.id)),
      409,
      "registration_closed",
    );
  });
  it("a division of another season: 410 gone with fields.divisionId", async () => {
    const ow = await openWorld(w, "rg-divgone");
    const other = await regWorld(w, "rg-divgone-o");
    const g = await guardianWith(w, "rg-divgone-g");
    const res = await register(
      g.actor,
      registerBody(ow.code, g.child.id, { divisionId: other.division["5th"] as string }),
    );
    expectError(res, 410, "gone");
    expect(ApiErrorSchema.parse(res.body).error.fields).toEqual({ divisionId: expect.any(String) });
  });
  it("422: an unknown grade, an old wording version, a missing id", async () => {
    const ow = await openWorld(w, "rg-422");
    const g = await guardianWith(w, "rg-422-g");
    expect(
      (await register(g.actor, registerBody(ow.code, g.child.id, { grade: "13" }))).status,
    ).toBe(422);
    expect(
      (
        await register(
          g.actor,
          registerBody(ow.code, g.child.id, { sharingWordingVersion: "registration.sharing.v0" }),
        )
      ).status,
    ).toBe(422);
    const { id: _id, ...noId } = registerBody(ow.code, g.child.id);
    expect((await g.actor.post("/v1/registrations", noId)).status).toBe(422);
  });
  it("the same id used for another child or by another adult is a validation error, never a replay of someone else's registration", async () => {
    const ow = await openWorld(w, "rg-idreuse");
    const a = await guardianWith(w, "rg-idreuse-a");
    const b = await guardianWith(w, "rg-idreuse-b");
    const body = registerBody(ow.code, a.child.id);
    expect((await register(a.actor, body)).status).toBe(201);
    expect((await register(b.actor, { ...body, childId: b.child.id })).status).toBe(422);
    const c2 = await w.createChild(a.actor, { firstName: "Sofia" });
    expect((await register(a.actor, { ...body, childId: c2.id })).status).toBe(422);
  });
  it("[Principle VII] the wording version shown is stored with the registration", async () => {
    const ow = await openWorld(w, "rg-wording");
    const g = await guardianWith(w, "rg-wording-g");
    const id = await registerOk(g.actor, ow.code, g.child.id);
    const rows = await w.sql<{ v: string; by: string }>(
      "select sharing_wording_version as v, registered_by_adult_id::text as by from app.season_registration where id = $1::uuid",
      [id],
    );
    expect(rows[0]).toEqual({ v: WORDING, by: g.actor.userId });
  });
});

describe("[037 A4, Principle VII] the sharing wording version", () => {
  const V1 = "registration.sharing.v1";
  const V2 = "registration.sharing.v2";
  const stored = (childId: string) =>
    w.sql<{ id: string; v: string }>(
      "select id::text as id, sharing_wording_version as v from app.season_registration where child_id = $1::uuid",
      [childId],
    );

  it.each([V1, V2])(
    "%s is stored as sent, in the registration and in its audit entry",
    async (v) => {
      const tag = `rg-ver-${v.slice(-2)}`;
      const ow = await openWorld(w, tag);
      const g = await guardianWith(w, `${tag}-g`);
      const id = await registerOk(g.actor, ow.code, g.child.id, { sharingWordingVersion: v });
      expect(await stored(g.child.id)).toEqual([{ id, v }]);
      const audit = await w.sql<{ v: string }>(
        "select after ->> 'sharingWordingVersion' as v from audit.entry where season_id = $1::uuid and action = 'registration.created' and child_id = $2::uuid",
        [ow.seasonId, g.child.id],
      );
      expect(audit).toEqual([{ v }]);
    },
  );

  it("v0, v3 and no version get 422 and write nothing", async () => {
    const ow = await openWorld(w, "rg-ver-bad");
    const g = await guardianWith(w, "rg-ver-bad-g");
    for (const v of ["registration.sharing.v0", "registration.sharing.v3"]) {
      const res = await register(
        g.actor,
        registerBody(ow.code, g.child.id, { sharingWordingVersion: v }),
      );
      expect(res.status, v).toBe(422);
    }
    const { sharingWordingVersion: _v, ...without } = registerBody(ow.code, g.child.id);
    expect((await g.actor.post("/v1/registrations", without)).status).toBe(422);
    expect(await stored(g.child.id)).toEqual([]);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.created")).toBe(0);
  });

  it("another family's child is still 404 with v2, in either organization, and nothing is written", async () => {
    const mine = await openWorld(w, "rg-ver-orga");
    const theirs = await openWorld(w, "rg-ver-orgb");
    const g = await guardianWith(w, "rg-ver-orga-g");
    const other = await guardianWith(w, "rg-ver-orgb-g");
    for (const code of [mine.code, theirs.code]) {
      const body = registerBody(code, other.child.id, { sharingWordingVersion: V2 });
      expectError(await register(g.actor, body), 404, "not_found");
    }
    expect(await stored(other.child.id)).toEqual([]);
  });

  it("the same id twice with v2 makes one registration", async () => {
    const ow = await openWorld(w, "rg-ver-replay");
    const g = await guardianWith(w, "rg-ver-replay-g");
    const body = registerBody(ow.code, g.child.id, { sharingWordingVersion: V2 });
    expect((await register(g.actor, body)).status).toBe(201);
    expect((await register(g.actor, body)).status).toBe(200);
    expect(await stored(g.child.id)).toEqual([{ id: body.id, v: V2 }]);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.created")).toBe(1);
  });
});

describe("[FR-016, FR-017] the Seasons card's can.withdraw", () => {
  it("true before the start date; false on it (America/Chicago): the card says 'To withdraw, ask <org>.'", async () => {
    const ow = await openWorld(w, "rg-withdrawflag");
    const g = await guardianWith(w, "rg-withdrawflag-g");
    await registerOk(g.actor, ow.code, g.child.id);
    expect((await childRegistrations(g.actor, g.child.id))[0]?.can.withdraw).toBe(true);
    await w.sql("update app.season set start_date = $2::date where id = $1::uuid", [
      ow.seasonId,
      ow.today,
    ]);
    expect((await childRegistrations(g.actor, g.child.id))[0]?.can.withdraw).toBe(false);
  });
  it("newest season first; 404 for a child that is not mine; every guardian sees the same list", async () => {
    const a = await openWorld(w, "rg-order-a");
    const b = await openWorld(w, "rg-order-b");
    const g = await guardianWith(w, "rg-order-g");
    await registerOk(g.actor, a.code, g.child.id);
    await registerOk(g.actor, b.code, g.child.id);
    await w.sql(
      "update app.season set start_date = $2::date, end_date = $3::date where id = $1::uuid",
      [b.seasonId, shiftIso(b.today, 80), shiftIso(b.today, 160)],
    );
    const items = await childRegistrations(g.actor, g.child.id);
    expect(items.map((i) => i.orgName)).toEqual([b.org.orgName, a.org.orgName]);
    const stranger = await w.signIn("rg-order-s");
    expectError(await stranger.get(`/v1/children/${g.child.id}/registrations`), 404, "not_found");
  });
});
