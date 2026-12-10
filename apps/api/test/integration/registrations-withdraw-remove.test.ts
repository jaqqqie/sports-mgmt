// areas: registration
/**
 * [US3-AS1..AS4, FR-017, FR-018, FR-020] Withdraw before the season starts, remove at any time (spec FR-017, FR-018, SC-005; contracts/api.md "Guardian side"
 * withdraw route and "Admin side" remove route; data-model §3.3, §3.4).  * "Today" is the org's today (America/Chicago); the start date is moved with SQL to put a season before, on and after its start.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  childRegistrations,
  guardianWith,
  lookupPage,
  openWorld,
  register,
  registerBody,
  registerOk,
  registrationUrl,
  regList,
  seasonAuditCount,
  windowUrl,
} from "./_registration-util.js";
import { expectError, orgActivityItems, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const wdUrl = (childId: string, id: string) =>
  `/v1/children/${childId}/registrations/${id}/withdraw`;

async function oneRegistration(tag: string) {
  const ow = await openWorld(w, tag);
  const a = await guardianWith(w, `${tag}-a`, { firstName: "Sofia", lastName: "Ortega" });
  const b = await w.signIn(`${tag}-b`);
  await w.addGuardian(a.child.id, a.actor, b);
  const id = await registerOk(a.actor, ow.code, a.child.id, {
    grade: "5",
    divisionId: ow.division["5th"] as string,
  });
  return { ...ow, a, b, id };
}

describe("[US3-AS1, FR-009] withdraw before the start date", () => {
  it("either guardian: 204; it leaves the org's list and the child's Seasons card; one audit entry; the org and child activity say so", async () => {
    const o = await oneRegistration("wr-ok");
    const res = await o.b.post(wdUrl(o.a.child.id, o.id));
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await childRegistrations(o.a.actor, o.a.child.id)).toEqual([]);
    const list = await regList(o.admin, o.org.orgId, o.seasonId);
    expect(list.total).toBe(0);
    expect(await seasonAuditCount(w, o.seasonId, "registration.withdrawn")).toBe(1);
    const act = (await orgActivityItems(o.admin, o.org.orgId)).find(
      (i) => i.action === "registration.withdrawn",
    );
    expect(act?.registration?.childName).toBe("Sofia Ortega");
  });
  it("a withdrawn registration cannot be withdrawn again: 410 gone; not my child or not its registration: 404", async () => {
    const o = await oneRegistration("wr-gone");
    expect((await o.a.actor.post(wdUrl(o.a.child.id, o.id))).status).toBe(204);
    expectError(await o.a.actor.post(wdUrl(o.a.child.id, o.id)), 410, "gone");
    const stranger = await guardianWith(w, "wr-gone-s");
    expectError(await stranger.actor.post(wdUrl(o.a.child.id, o.id)), 404, "not_found");
    expectError(await stranger.actor.post(wdUrl(stranger.child.id, o.id)), 404, "not_found");
    expectError(
      await o.a.actor.post(wdUrl(o.a.child.id, "00000000-0000-4000-8000-000000000000")),
      404,
      "not_found",
    );
  });
  it("the org's admin is no guardian: 404, no shortcut [FR-009]", async () => {
    const o = await oneRegistration("wr-admin");
    expectError(await o.admin.post(wdUrl(o.a.child.id, o.id)), 404, "not_found");
  });
  it("[FR-018] registering again while open makes a new registration; the old one stays in the audit trail and out of the card", async () => {
    const o = await oneRegistration("wr-again");
    await o.a.actor.post(wdUrl(o.a.child.id, o.id));
    const again = await registerOk(o.a.actor, o.code, o.a.child.id, { grade: "5" });
    expect(again).not.toBe(o.id);
    expect((await childRegistrations(o.a.actor, o.a.child.id)).map((i) => i.id)).toEqual([again]);
    expect(await seasonAuditCount(w, o.seasonId, "registration.created")).toBe(2);
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.season_registration where child_id = $1::uuid",
      [o.a.child.id],
    );
    expect(rows[0]?.n).toBe(2);
  });
});

describe("[US3-AS2, FR-017] on and after the start date", () => {
  it("the day before: allowed; on the start date (org today): 409 season_started and nothing changes; after: the same", async () => {
    const day = await oneRegistration("wr-day-before");
    await w.sql("update app.season set start_date = $2::date where id = $1::uuid", [
      day.seasonId,
      shiftIso(day.today, 1),
    ]);
    expect((await day.a.actor.post(wdUrl(day.a.child.id, day.id))).status).toBe(204);
    const on = await oneRegistration("wr-day-on");
    await w.sql("update app.season set start_date = $2::date where id = $1::uuid", [
      on.seasonId,
      on.today,
    ]);
    expectError(await on.a.actor.post(wdUrl(on.a.child.id, on.id)), 409, "season_started");
    expect((await childRegistrations(on.a.actor, on.a.child.id))[0]?.can.withdraw).toBe(false);
    expect(await seasonAuditCount(w, on.seasonId, "registration.withdrawn")).toBe(0);
    const after = await oneRegistration("wr-day-after");
    await w.sql("update app.season set start_date = $2::date where id = $1::uuid", [
      after.seasonId,
      shiftIso(after.today, -3),
    ]);
    expectError(await after.b.post(wdUrl(after.a.child.id, after.id)), 409, "season_started");
  });
});

describe("[US3-AS3, FR-017] the org removes a registration", () => {
  const rmUrl = (o: { org: { orgId: string }; seasonId: string }, id: string) =>
    `${registrationUrl(o.org.orgId, o.seasonId, id)}/remove`;
  it("204; it leaves the list and the card; one audit entry; the org's activity says it", async () => {
    const o = await oneRegistration("wr-rm");
    expect((await o.admin.post(rmUrl(o, o.id), { expectedVersion: 1 })).status).toBe(204);
    expect(await childRegistrations(o.a.actor, o.a.child.id)).toEqual([]);
    expect((await regList(o.admin, o.org.orgId, o.seasonId)).total).toBe(0);
    expect(await seasonAuditCount(w, o.seasonId, "registration.removed")).toBe(1);
    const act = (await orgActivityItems(o.admin, o.org.orgId)).find(
      (i) => i.action === "registration.removed",
    );
    expect(act?.registration?.childName).toBe("Sofia Ortega");
  });
  it("at any date: after the season starts, while registration is closed, and in an archived season", async () => {
    const started = await oneRegistration("wr-rm-started");
    await w.sql("update app.season set start_date = $2::date where id = $1::uuid", [
      started.seasonId,
      shiftIso(started.today, -3),
    ]);
    expect(
      (await started.admin.post(rmUrl(started, started.id), { expectedVersion: 1 })).status,
    ).toBe(204);
    const closed = await oneRegistration("wr-rm-closed");
    await closed.admin.post(`${windowUrl(closed.org.orgId, closed.seasonId)}/close`, {
      expectedVersion: 1,
    });
    expect((await closed.admin.post(rmUrl(closed, closed.id), { expectedVersion: 1 })).status).toBe(
      204,
    );
    const arch = await oneRegistration("wr-rm-archived");
    const v = (
      await arch.admin.get<{ version: number }>(
        `/v1/admin/orgs/${arch.org.orgId}/seasons/${arch.seasonId}`,
      )
    ).body.version;
    await arch.admin.post(`/v1/admin/orgs/${arch.org.orgId}/seasons/${arch.seasonId}/archive`, {
      expectedVersion: v,
    });
    expect((await arch.admin.post(rmUrl(arch, arch.id), { expectedVersion: 1 })).status).toBe(204);
  });
  it("a stale version: 409 edit_conflict; an ended registration: 410 gone; no version: 422", async () => {
    const o = await oneRegistration("wr-rm-bad");
    expectError(await o.admin.post(rmUrl(o, o.id), { expectedVersion: 5 }), 409, "edit_conflict");
    expect((await o.admin.post(rmUrl(o, o.id), {})).status).toBe(422);
    expect((await o.admin.post(rmUrl(o, o.id), { expectedVersion: 1 })).status).toBe(204);
    expectError(await o.admin.post(rmUrl(o, o.id), { expectedVersion: 2 }), 410, "gone");
  });
  it("[US3-AS4] after a removal the guardian registers the child again while registration is open", async () => {
    const o = await oneRegistration("wr-rm-again");
    await o.admin.post(rmUrl(o, o.id), { expectedVersion: 1 });
    expect(
      (await register(o.a.actor, registerBody(o.code, o.a.child.id, { grade: "5" }))).status,
    ).toBe(201);
  });
  it("the link page follows: a removed child shows the Register button again (no 'Already registered')", async () => {
    const o = await oneRegistration("wr-rm-link");
    await o.admin.post(rmUrl(o, o.id), { expectedVersion: 1 });
    const page = await lookupPage(o.a.actor, o.code);
    expect(page.state === "open" && page.children[0]?.registration).toBeNull();
  });
});
