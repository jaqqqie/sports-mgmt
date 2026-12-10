// areas: guardians, kids
/**
 * T058 remove, leave, hand-off (FR-014, FR-021, FR-022, FR-025, US3-1..US3-7). Tests-first: `./setup.js` and the routes do not exist yet.
 */
import { ChildDetail, NoticesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { expectError, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function family(tag: string) {
  const alice = await w.signIn(`gd-a-${tag}`);
  const bob = await w.signIn(`gd-b-${tag}`);
  const cora = await w.signIn(`gd-c-${tag}`);
  const child = await w.createChild(alice);
  await w.addGuardian(child.id, alice, bob, "father");
  await w.addGuardian(child.id, alice, cora, "grandparent");
  return { alice, bob, cora, child };
}
async function gid(viewer: Actor, childId: string, of: Actor): Promise<string> {
  const d = parsed(await viewer.get(`/v1/children/${childId}`), 200, ChildDetail);
  const g = d.guardians.find((x) => x.adultId === of.userId);
  expect(g, `${of.label} is a guardian`).toBeTruthy();
  return (g as { guardianshipId: string }).guardianshipId;
}
async function notices(a: Actor) {
  return parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
}

describe("remove [US3-1, US3-7, FR-014, FR-021, FR-025]", () => {
  it("the managing guardian removes a guardian: access ends at once, the removed guardian and the others are notified", async () => {
    const { alice, bob, cora, child } = await family("1");
    const bobG = await gid(alice, child.id, bob);
    expect((await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`)).status).toBe(
      204,
    );
    expectError(await bob.get(`/v1/children/${child.id}`), 404, "not_found");
    expect(((await bob.get("/v1/children")).body as { children: unknown[] }).children).toEqual([]);
    const detail = parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(detail.guardians.map((g) => g.adultId).sort()).toEqual(
      [alice.userId, cora.userId].sort(),
    );
    const removed = (await notices(bob)).find((n) => n.kind === "guardian_removed");
    expect(removed).toMatchObject({
      audience: "subject",
      params: { actorName: `${alice.firstName} ${alice.lastName}` },
      target: { type: "none" },
    });
    expect((await notices(cora)).find((n) => n.kind === "guardian_removed")?.audience).toBe(
      "guardian",
    );
    expect((await notices(alice)).some((n) => n.kind === "guardian_removed")).toBe(false); // the actor is not notified
  });

  it("[US3-7] a non-managing guardian cannot remove anyone, including by calling the service directly: 403 not_managing", async () => {
    const { alice, bob, cora, child } = await family("2");
    const aliceG = await gid(bob, child.id, alice);
    const coraG = await gid(bob, child.id, cora);
    expectError(
      await bob.post(`/v1/children/${child.id}/guardians/${coraG}/remove`),
      403,
      "not_managing",
    );
    expectError(
      await bob.post(`/v1/children/${child.id}/guardians/${aliceG}/remove`),
      403,
      "not_managing",
    );
    expect(
      parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).guardians,
    ).toHaveLength(3);
  });

  it("[FR-028] a stranger gets 404; the managing guardian cannot remove themselves (409 not_eligible_target)", async () => {
    const { alice, child } = await family("3");
    const stranger = await w.signIn("gd-s-3");
    const aliceG = await gid(alice, child.id, alice);
    expectError(
      await stranger.post(`/v1/children/${child.id}/guardians/${aliceG}/remove`),
      404,
      "not_found",
    );
    expectError(
      await alice.post(`/v1/children/${child.id}/guardians/${aliceG}/remove`),
      409,
      "not_eligible_target",
    );
  });

  it("[US3-6] the only guardian cannot remove themselves: refused (409)", async () => {
    const alice = await w.signIn("gd-a-4");
    const child = await w.createChild(alice);
    const aliceG = await gid(alice, child.id, alice);
    const res = await alice.post(`/v1/children/${child.id}/guardians/${aliceG}/remove`);
    expect(res.status).toBe(409);
    expect(
      parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).guardians,
    ).toHaveLength(1);
  });

  it("[Assumptions] a removed guardian can be re-invited and gets access again", async () => {
    const { alice, bob, child } = await family("5");
    const bobG = await gid(alice, child.id, bob);
    await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`);
    await w.addGuardian(child.id, alice, bob, "father");
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).myRole).toBe(
      "guardian",
    );
  });
});

describe("leave [US3-4, US3-5, US3-6]", () => {
  it("a non-managing guardian leaves: access ends, the others are notified", async () => {
    const { alice, bob, child } = await family("6");
    expect((await bob.post(`/v1/children/${child.id}/leave`)).status).toBe(204);
    expectError(await bob.get(`/v1/children/${child.id}`), 404, "not_found");
    expect((await notices(alice)).find((n) => n.kind === "guardian_left")?.audience).toBe(
      "guardian",
    );
  });

  it("[US3-5] the managing guardian with other guardians must hand off first: 409 must_hand_off_first", async () => {
    const { alice, child } = await family("7");
    expectError(await alice.post(`/v1/children/${child.id}/leave`), 409, "must_hand_off_first");
    expect(parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).can.leave).toBe(
      false,
    );
  });

  it("[US3-6] the only guardian cannot leave: 409 last_guardian", async () => {
    const alice = await w.signIn("gd-a-8");
    const child = await w.createChild(alice);
    expectError(await alice.post(`/v1/children/${child.id}/leave`), 409, "last_guardian");
  });

  it("a stranger gets 404", async () => {
    const { child } = await family("9");
    const stranger = await w.signIn("gd-s-9");
    expectError(await stranger.post(`/v1/children/${child.id}/leave`), 404, "not_found");
  });

  it("[can.leave] a non-managing guardian sees can.leave = true; after a hand-off the former manager can leave", async () => {
    const { alice, bob, cora, child } = await family("10");
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).can.leave).toBe(
      true,
    );
    const bobG = await gid(alice, child.id, bob);
    expect(
      (await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: bobG })).status,
    ).toBe(200);
    expect((await alice.post(`/v1/children/${child.id}/leave`)).status).toBe(204);
    expect(
      parsed(await cora.get(`/v1/children/${child.id}`), 200, ChildDetail).guardians,
    ).toHaveLength(2);
  });
});

describe("hand-off [US3-3, FR-022, US3-7]", () => {
  it("makes the other guardian managing at once; the previous one keeps equal access without the controls; everyone is notified", async () => {
    const { alice, bob, cora, child } = await family("11");
    const bobG = await gid(alice, child.id, bob);
    const res = await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: bobG });
    const detail = parsed(res, 200, ChildDetail);
    expect(detail.myRole).toBe("guardian");
    expect(detail.guardians.filter((g) => g.role === "managing").map((g) => g.adultId)).toEqual([
      bob.userId,
    ]);
    expect(detail.can).toMatchObject({ invite: false, removeGuardians: false, handOff: false });
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).can).toMatchObject({
      invite: true,
      removeGuardians: true,
      handOff: true,
    });
    expect(
      (await alice.patch(`/v1/children/${child.id}`, { firstName: "StillCanEdit" })).status,
    ).toBe(200);
    expectError(
      await alice.post(`/v1/children/${child.id}/invites`, {
        inviteeName: "X",
        relationship: "other",
        contact: { kind: "email", value: "x@example.test" },
      }),
      403,
      "not_managing",
    );
    expect(
      (
        await bob.post(`/v1/children/${child.id}/invites`, {
          inviteeName: "X",
          relationship: "other",
          contact: { kind: "email", value: "x@example.test" },
        })
      ).status,
    ).toBe(201);
    expect((await notices(bob)).find((n) => n.kind === "managing_handed_off")?.audience).toBe(
      "subject",
    );
    expect((await notices(cora)).find((n) => n.kind === "managing_handed_off")?.audience).toBe(
      "guardian",
    );
  });

  it("[US3-7] a non-managing guardian cannot hand off: 403 not_managing; unknown or invalid targets are refused", async () => {
    const { alice, bob, cora, child } = await family("12");
    const coraG = await gid(alice, child.id, cora);
    const aliceG = await gid(alice, child.id, alice);
    expectError(
      await bob.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: coraG }),
      403,
      "not_managing",
    );
    expectError(
      await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: aliceG }),
      409,
      "not_eligible_target",
    );
    expectError(
      await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: "not-a-uuid" }),
      422,
      "validation_failed",
    );
    const bobG = await gid(alice, child.id, bob);
    await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`);
    expectError(
      await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: bobG }),
      409,
      "not_eligible_target",
    );
    const other = await w.signIn("gd-o-12");
    const otherChild = await w.createChild(other);
    const foreign = await gid(other, otherChild.id, other);
    expectError(
      await alice.post(`/v1/children/${child.id}/hand-off`, { toGuardianshipId: foreign }),
      409,
      "not_eligible_target",
    );
    expect(parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).myRole).toBe(
      "managing",
    );
  });
});
