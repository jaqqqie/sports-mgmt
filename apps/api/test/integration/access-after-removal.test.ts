// areas: auth, kids, guardian-invites, guardians, notices
/**
 * T058 SC-003 and sign-out everywhere (FR-021, FR-005, US3-2). Tests-first: `./setup.js` and the routes do not exist yet.
 */
import { ChildDetail, CreateInviteResponse, NoticesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { expectError, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

describe("[SC-003] after a removal the removed guardian sees nothing of the child on any phone", () => {
  it("every child-scoped route is 404 on both of Bob's sessions and the lists exclude the child", async () => {
    const alice = await w.signIn("ar-alice");
    const bob = await w.signIn("ar-bob");
    const bob2 = await w.secondSession(bob);
    const child = await w.createChild(alice, { firstName: "Removable" });
    const { inviteId } = await w.addGuardian(child.id, alice, bob, "father");
    const other = await w.signIn("ar-other");
    const pending = parsed(
      await alice.post(`/v1/children/${child.id}/invites`, {
        inviteeName: "Pending Pat",
        relationship: "other",
        contact: { kind: "email", value: other.email },
      }),
      201,
      CreateInviteResponse,
    );
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).myRole).toBe(
      "guardian",
    );
    expect(parsed(await bob2.get(`/v1/children/${child.id}`), 200, ChildDetail).myRole).toBe(
      "guardian",
    );
    const bobG = parsed(
      await alice.get(`/v1/children/${child.id}`),
      200,
      ChildDetail,
    ).guardians.find((g) => g.adultId === bob.userId)?.guardianshipId as string;
    expect((await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`)).status).toBe(
      204,
    );

    for (const phone of [bob, bob2]) {
      const id = child.id;
      const aliceG = bobG;
      for (const res of [
        await phone.get(`/v1/children/${id}`),
        await phone.patch(`/v1/children/${id}`, { firstName: "Nope" }),
        await phone.get(`/v1/children/${id}/activity`),
        await phone.post(`/v1/children/${id}/invites`, {
          inviteeName: "X",
          relationship: "other",
          contact: { kind: "email", value: "x@example.test" },
        }),
        await phone.post(`/v1/children/${id}/leave`),
        await phone.post(`/v1/children/${id}/hand-off`, { toGuardianshipId: aliceG }),
        await phone.post(`/v1/children/${id}/guardians/${aliceG}/remove`),
        await phone.get(`/v1/invites/${pending.invite.inviteId}/acceptance`),
        await phone.post(`/v1/invites/${pending.invite.inviteId}/revoke`),
        await phone.post(`/v1/invites/${pending.invite.inviteId}/reshare`),
        await phone.post(`/v1/invites/${inviteId}/confirm`),
      ]) {
        expect([403, 404], JSON.stringify(res.body)).toContain(res.status);
        expect(res.status, "must not reveal that the child exists").toBe(404);
        expect(JSON.stringify(res.body)).not.toContain("Removable");
      }
      expect(((await phone.get("/v1/children")).body as { children: unknown[] }).children).toEqual(
        [],
      );
    }
  });

  it("[FR-025, US3-2] the removal notice stays readable and opens nothing beyond itself", async () => {
    const alice = await w.signIn("ar-alice2");
    const bob = await w.signIn("ar-bob2");
    const child = await w.createChild(alice, { firstName: "Gone" });
    await w.addGuardian(child.id, alice, bob, "father");
    const bobG = parsed(
      await alice.get(`/v1/children/${child.id}`),
      200,
      ChildDetail,
    ).guardians.find((g) => g.adultId === bob.userId)?.guardianshipId as string;
    await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`);
    const list = parsed(
      await bob.get("/v1/notices", { query: { limit: 50 } }),
      200,
      NoticesResponse,
    ).items;
    const removed = list.find((n) => n.kind === "guardian_removed");
    expect(removed).toBeTruthy();
    expect(removed?.target).toEqual({ type: "none" });
    expect(removed?.params).toMatchObject({
      actorName: `${alice.firstName} ${alice.lastName}`,
      childFirstName: "Gone",
    });
    const one = await bob.get(`/v1/notices/${removed?.id}`);
    expect(one.status).toBe(200);
    expect((one.body as { target: unknown }).target).toEqual({ type: "none" });
    // an older notice about the same child (the guardian's own confirmation) also opens nothing now
    const confirmed = list.find((n) => n.kind === "acceptance_confirmed");
    expect(confirmed?.target).toEqual({ type: "none" });
    expect((await bob.post(`/v1/notices/${removed?.id}/read`)).status).toBe(204);
  });

  it("[FR-028] a notice is readable by its recipient only", async () => {
    const alice = await w.signIn("ar-alice3");
    const bob = await w.signIn("ar-bob3");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const bobNotice = parsed(await bob.get("/v1/notices"), 200, NoticesResponse).items[0];
    expect(bobNotice).toBeTruthy();
    expectError(await alice.get(`/v1/notices/${bobNotice?.id}`), 404, "not_found");
    expectError(await alice.post(`/v1/notices/${bobNotice?.id}/read`), 404, "not_found");
  });

  it("[Assumptions] re-inviting the removed guardian restores access", async () => {
    const alice = await w.signIn("ar-alice4");
    const bob = await w.signIn("ar-bob4");
    const child = await w.createChild(alice);
    await w.addGuardian(child.id, alice, bob, "father");
    const bobG = parsed(
      await alice.get(`/v1/children/${child.id}`),
      200,
      ChildDetail,
    ).guardians.find((g) => g.adultId === bob.userId)?.guardianshipId as string;
    await alice.post(`/v1/children/${child.id}/guardians/${bobG}/remove`);
    expectError(await bob.get(`/v1/children/${child.id}`), 404, "not_found");
    await w.addGuardian(child.id, alice, bob, "father");
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).id).toBe(child.id);
  });
});

describe("[FR-005, spike S1] sign out everywhere", () => {
  it("the next request from ANOTHER session of the same user is 401 unauthenticated, on every route", async () => {
    const phone1 = await w.signIn("ar-sign");
    const phone2 = await w.secondSession(phone1);
    await w.createChild(phone1);
    expect((await phone2.get("/v1/children")).status).toBe(200);
    expect((await phone1.delete("/v1/push-registrations")).status).toBe(204); // what the app does before the global sign-out
    await w.signOutEverywhere(phone1);
    for (const phone of [phone1, phone2]) {
      expectError(await phone.get("/v1/children"), 401, "unauthenticated");
      expectError(await phone.get("/v1/me"), 401, "unauthenticated");
      expectError(await phone.get("/v1/notices"), 401, "unauthenticated");
    }
  });

  it("sign out everywhere removes every push registration of the user and leaves other users' alone", async () => {
    const a = await w.signIn("ar-push-a");
    const b = await w.signIn("ar-push-b");
    for (const who of [a, b]) {
      expect(
        (
          await who.put(`/v1/push-registrations/${who.installationId}`, {
            expoPushToken: who.pushToken,
            platform: "ios",
          })
        ).status,
      ).toBe(204);
    }
    expect((await a.delete("/v1/push-registrations")).status).toBe(204);
    const rows = await w.sql<{ adult_id: string }>(
      "select adult_id from app.push_registration where adult_id in ($1, $2)",
      [a.userId, b.userId],
    );
    expect(rows.map((r) => r.adult_id)).toEqual([b.userId]);
  });
});
