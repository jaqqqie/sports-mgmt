// areas: registration, seasons
/**
 * [FR-008, SC-005, research R9] Two guardians tap Register for the same child at the same moment, fifty times: exactly one 201 and one 409
 * `already_registered` each time, never a 500 from the unique index; one audit entry and one notice per winner. And the other race the lock order
 * rules out: a guardian registering into a division while an admin removes it (either the registration lands and the removal is refused with the count,
 * or the removal lands and the registration is 410 gone).
 * One child, fifty rounds: after each round the admin removes the winner so the child is free again.
 * A failure under load is a bug to find (a lock, a retry loop), not a timeout to raise.
 */
import { ApiErrorSchema, SeasonDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  guardianWith,
  openWorld,
  register,
  registerBody,
  registrationNotices,
  registrationUrl,
  seasonAuditCount,
} from "./_registration-util.js";
import { parsed, seasonDetail } from "./_util.js";
import { createWorld } from "./setup.js";

/** A day per request: the race signs up more often than REGISTER_RULES allows one person (046). */
const DAY_MS = 86_400_000;
let t = Date.now();

let w: World;
beforeAll(async () => {
  w = await createWorld({ limiterNow: () => (t += DAY_MS) });
});
afterAll(async () => {
  await w.close();
});

describe("[FR-008, SC-005] fifty parallel pairs for one child", () => {
  it("exactly one 201 and one 409 per pair", { timeout: 120_000 }, async () => {
    const ow = await openWorld(w, "race");
    const a = await guardianWith(w, "race-a", { firstName: "Leo" });
    const b = await w.signIn("race-b");
    await w.addGuardian(a.child.id, a.actor, b);
    const statuses: number[][] = [];
    let wins = 0;
    for (let i = 0; i < 50; i++) {
      const [r1, r2] = await Promise.all([
        register(a.actor, registerBody(ow.code, a.child.id)),
        register(b, registerBody(ow.code, a.child.id)),
      ]);
      statuses.push([r1.status, r2.status].sort());
      const loser = r1.status === 409 ? r1 : r2;
      const winner = r1.status === 201 ? r1 : r2;
      if (loser.status === 409)
        expect(ApiErrorSchema.parse(loser.body).error.code).toBe("already_registered");
      if (winner.status === 201) {
        wins++;
        const id = (winner.body as { registrationId: string }).registrationId;
        const rm = await ow.admin.post(`${registrationUrl(ow.org.orgId, ow.seasonId, id)}/remove`, {
          expectedVersion: 1,
        });
        expect(rm.status, JSON.stringify(rm.body)).toBe(204);
      }
    }
    expect(statuses.filter((s) => s[0] === 201 && s[1] === 409)).toHaveLength(50);
    expect(wins).toBe(50);
    const rows = await w.sql<{ status: string; n: number }>(
      "select status::text, count(*)::int as n from app.season_registration where child_id = $1::uuid group by 1",
      [a.child.id],
    );
    expect(rows).toEqual([{ status: "removed", n: 50 }]);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.created")).toBe(50);
    expect(await seasonAuditCount(w, ow.seasonId, "registration.removed")).toBe(50);
    // each winner's registration told the OTHER guardian, once
    const forA = await registrationNotices(a.actor);
    const forB = await registrationNotices(b);
    expect(
      forA.filter((n) => n.kind === "registration_made").length +
        forB.filter((n) => n.kind === "registration_made").length,
    ).toBe(50);
  });
  it("two different children registered together all succeed (the lock is per child)", async () => {
    const ow = await openWorld(w, "race-two");
    const a = await guardianWith(w, "race-two-a", { firstName: "Leo" });
    const c2 = await w.createChild(a.actor, { firstName: "Sofia" });
    const res = await Promise.all([
      register(a.actor, registerBody(ow.code, a.child.id)),
      register(a.actor, registerBody(ow.code, c2.id)),
    ]);
    expect(res.map((r) => r.status)).toEqual([201, 201]);
  });
});

describe("[research R9] registering into a division while an admin removes it", () => {
  it("either the registration lands and the removal is 409 division_has_registrations, or the removal lands and the registration is 410 gone", async () => {
    const ow = await openWorld(w, "race-div");
    const g = await guardianWith(w, "race-div-g");
    const outcomes = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const page = parsed(
        await ow.admin.post(`/v1/admin/orgs/${ow.org.orgId}/seasons/${ow.seasonId}/divisions`, {
          id: crypto.randomUUID(),
          name: `Race ${i}`,
          basis: "grade",
          rangeFrom: 9,
          rangeTo: 10,
          weightLimitLb: null,
        }),
        201,
        SeasonDetail,
      );
      const d = page.divisions.find((x) => x.name === `Race ${i}`);
      const [reg, rem] = await Promise.all([
        register(g.actor, registerBody(ow.code, g.child.id, { divisionId: d?.id as string })),
        ow.admin.post(
          `/v1/admin/orgs/${ow.org.orgId}/seasons/${ow.seasonId}/divisions/${d?.id}/remove`,
          { expectedVersion: d?.version },
        ),
      ]);
      if (reg.status === 201) {
        expect(rem.status, JSON.stringify(rem.body)).toBe(409);
        expect(ApiErrorSchema.parse(rem.body).error.code).toBe("division_has_registrations");
        expect((rem.body as { error: { registrationCount: number } }).error.registrationCount).toBe(
          1,
        );
        const id = (reg.body as { registrationId: string }).registrationId;
        await ow.admin.post(`${registrationUrl(ow.org.orgId, ow.seasonId, id)}/remove`, {
          expectedVersion: 1,
        });
        const left = (await seasonDetail(ow.admin, ow.org.orgId, ow.seasonId)).divisions.find(
          (x) => x.id === d?.id,
        );
        expect(left?.registeredCount).toBe(0);
        outcomes.add("registered-first");
      } else {
        expect(reg.status).toBe(410);
        expect(rem.status, JSON.stringify(rem.body)).toBe(200);
        outcomes.add("removed-first");
      }
    }
    expect(outcomes.size).toBeGreaterThan(0);
  });
});
