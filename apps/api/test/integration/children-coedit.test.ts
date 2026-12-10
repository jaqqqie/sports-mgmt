// areas: kids, notices
/**
 * T049 co-editing and activity (FR-011, FR-026, FR-027, US2-9, Edge "two guardians editing at once").
 * Tests-first: `./setup.js` and the routes do not exist yet.
 */
import { ActivityResponse, ChildDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { expectError, parsed, yearsAgo } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function pair(tag: string) {
  const alice = await w.signIn(`ce-a-${tag}`);
  const bob = await w.signIn(`ce-b-${tag}`);
  const child = await w.createChild(alice, {
    firstName: "Sam",
    lastName: "Rivera",
    dateOfBirth: yearsAgo(9),
  });
  await w.addGuardian(child.id, alice, bob, "father");
  return { alice, bob, child };
}

describe("PATCH /v1/children/{id} [FR-011, US2-9]", () => {
  it("either guardian edits; the other sees it on the next load", async () => {
    const { alice, bob, child } = await pair("1");
    const res = await bob.patch(`/v1/children/${child.id}`, { firstName: "Samuel" });
    expect(parsed(res, 200, ChildDetail).firstName).toBe("Samuel");
    expect(parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).firstName).toBe(
      "Samuel",
    );
    expect(
      parsed(
        await alice.patch(`/v1/children/${child.id}`, { lastName: "Rivera-Stone" }),
        200,
        ChildDetail,
      ).lastName,
    ).toBe("Rivera-Stone");
    const bobView = parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail);
    expect(bobView).toMatchObject({ firstName: "Samuel", lastName: "Rivera-Stone" }); // each edit kept: only the sent keys are updated
  });

  it("[Edge] on the same field the later save wins, and null clears the preferred name", async () => {
    const { alice, bob, child } = await pair("2");
    await alice.patch(`/v1/children/${child.id}`, { preferredName: "Sammy" });
    await bob.patch(`/v1/children/${child.id}`, { preferredName: "Sam-Sam" });
    expect(
      parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).preferredName,
    ).toBe("Sam-Sam");
    expect(
      parsed(
        await alice.patch(`/v1/children/${child.id}`, { preferredName: null }),
        200,
        ChildDetail,
      ).preferredName,
    ).toBeNull();
  });

  it("[FR-011, FR-010] the date of birth can be edited by a guardian and is validated", async () => {
    const { bob, child } = await pair("3");
    expect(
      parsed(
        await bob.patch(`/v1/children/${child.id}`, { dateOfBirth: yearsAgo(10) }),
        200,
        ChildDetail,
      ).dateOfBirth,
    ).toBe(yearsAgo(10));
    const res = await bob.patch(`/v1/children/${child.id}`, { dateOfBirth: yearsAgo(19) });
    expectError(res, 422, "invalid_dob");
    expect(parsed(await bob.get(`/v1/children/${child.id}`), 200, ChildDetail).dateOfBirth).toBe(
      yearsAgo(10),
    );
  });

  it("422 for an empty patch or a blank name; 404 for a non-guardian; 401 without a token", async () => {
    const { alice, child } = await pair("4");
    const stranger = await w.signIn("ce-s-4");
    expectError(await alice.patch(`/v1/children/${child.id}`, {}), 422, "validation_failed");
    expectError(
      await alice.patch(`/v1/children/${child.id}`, { firstName: " " }),
      422,
      "validation_failed",
    );
    expectError(
      await stranger.patch(`/v1/children/${child.id}`, { firstName: "Hacked" }),
      404,
      "not_found",
    );
    expectError(
      await alice.patch(`/v1/children/${child.id}`, { firstName: "X" }, { token: null }),
      401,
      "unauthenticated",
    );
    expect(parsed(await alice.get(`/v1/children/${child.id}`), 200, ChildDetail).firstName).toBe(
      "Sam",
    );
  });

  it("[FR-024] the other guardian gets a child_updated notice naming the changed fields, not the values", async () => {
    const { alice, bob, child } = await pair("5");
    await bob.patch(`/v1/children/${child.id}`, { firstName: "Samuel", dateOfBirth: yearsAgo(10) });
    const items = (
      await alice.get<{
        items: {
          kind: string;
          audience: string;
          params: { changedFields?: string[]; actorName?: string };
        }[];
      }>("/v1/notices", { query: { limit: 50 } })
    ).body.items;
    const n = items.find((i) => i.kind === "child_updated");
    expect(n?.audience).toBe("guardian");
    expect([...(n?.params.changedFields ?? [])].sort()).toEqual(["dateOfBirth", "firstName"]);
    expect(JSON.stringify(n)).not.toContain(yearsAgo(10));
    // The child's current first name is allowed (params.childFirstName, data-model §3.8): guardians see it anyway.
    // What must never appear is a changed field's value other than that, and never the DOB.
    expect(Object.keys(n?.params ?? {}).sort()).toEqual([
      "actorName",
      "changedFields",
      "childFirstName",
    ]);
  });
});

describe("GET /v1/children/{id}/activity [FR-027, US2-9]", () => {
  it("shows who changed what and when, newest first, from either guardian's view", async () => {
    const { alice, bob, child } = await pair("6");
    await bob.patch(`/v1/children/${child.id}`, { firstName: "Samuel" });
    await alice.patch(`/v1/children/${child.id}`, { lastName: "Stone" });
    const act = parsed(await alice.get(`/v1/children/${child.id}/activity`), 200, ActivityResponse);
    const updates = act.items.filter((i) => i.action === "child.updated");
    expect(updates).toHaveLength(2);
    expect(updates[0]?.actor).toEqual({
      kind: "adult",
      name: `${alice.firstName} ${alice.lastName}`,
      isMe: true,
    });
    expect(updates[1]?.actor).toEqual({
      kind: "adult",
      name: `${bob.firstName} ${bob.lastName}`,
      isMe: false,
    });
    expect(updates[1]?.changes).toContainEqual({
      field: "firstName",
      before: "Sam",
      after: "Samuel",
    });
    expect(Date.parse(updates[0]?.at ?? "")).toBeGreaterThanOrEqual(
      Date.parse(updates[1]?.at ?? ""),
    );
    const bobAct = parsed(
      await bob.get(`/v1/children/${child.id}/activity`),
      200,
      ActivityResponse,
    );
    expect(
      bobAct.items.find(
        (i) => i.action === "child.updated" && i.actor.kind === "adult" && i.actor.isMe,
      )?.changes,
    ).toContainEqual({ field: "firstName", before: "Sam", after: "Samuel" });
    expect(act.items.map((i) => i.action)).toContain("invite.confirmed");
  });

  it("[FR-027] a date-of-birth change is shown as changed, never with a value", async () => {
    const { alice, bob, child } = await pair("7");
    await bob.patch(`/v1/children/${child.id}`, { dateOfBirth: yearsAgo(10) });
    const res = await alice.get(`/v1/children/${child.id}/activity`);
    const act = parsed(res, 200, ActivityResponse);
    const dob = act.items.find((i) => i.action === "child.updated");
    expect(dob?.changes).toContainEqual({ field: "dateOfBirth", changed: true });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(yearsAgo(10));
    expect(text).not.toContain(yearsAgo(9));
    expect(text).not.toMatch(/phone|email|contact/i);
  });

  it("paginates by cursor without overlap and ends with nextCursor null", async () => {
    const { alice, bob, child } = await pair("8");
    for (const n of ["A1", "A2", "A3"])
      await bob.patch(`/v1/children/${child.id}`, { firstName: n });
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const act = parsed(
        await alice.get(`/v1/children/${child.id}/activity`, { query: { limit: 2, cursor } }),
        200,
        ActivityResponse,
      );
      expect(act.items.length).toBeLessThanOrEqual(2);
      seen.push(...act.items.map((i) => i.id));
      if (act.nextCursor === null) break;
      cursor = act.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(6); // child.created, invite.created, accepted, confirmed, 3 updates
  });

  it("[FR-028] a stranger gets 404", async () => {
    const { child } = await pair("9");
    const stranger = await w.signIn("ce-s-9");
    expectError(await stranger.get(`/v1/children/${child.id}/activity`), 404, "not_found");
  });
});
