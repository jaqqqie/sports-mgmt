// areas: kids, registration, notices
/** [047 A4] A child's details: any guardian reads, changes and clears; nobody else; stale saves; no value in audit or notices. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  detailsUrl,
  detailsWorld,
  fieldKeys,
  getDetails,
  leakedRows,
  MARKERS,
  putDetails,
  saveDetails,
  steppingClock,
  VALUES,
} from "./_details-util.js";
import type { Actor, World } from "./_harness.js";
import { expectError, newAdminOrg } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
const clock = steppingClock();
let world: Awaited<ReturnType<typeof detailsWorld>>;
let stranger: Actor;

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
  world = await detailsWorld(w, "child-details");
  stranger = await w.signIn("stranger");
});
afterAll(async () => {
  await w.close();
});

describe("child details", () => {
  it("lets either guardian store and read them, and nobody else", async () => {
    const { mum, dad, child, club } = world;
    await saveDetails(mum, child.id, ["address", "health", "contact_1"]);
    const seen = await getDetails(dad, child.id);
    expect(seen.items.health?.value).toMatchObject({ note: "Qznote peanut" });
    expect(seen.hidden).toBeNull();
    const other = await newAdminOrg(w, "child-details-other");
    for (const who of [stranger, club.admin, other.admin]) {
      expectError(await who.get(detailsUrl(child.id)), 404, "not_found");
      expectError(
        await who.put(detailsUrl(child.id), {
          items: { health: { version: null, value: VALUES.health } },
        }),
        404,
        "not_found",
      );
    }
    expect(await leakedRows(w, child.id)).toEqual([]);
    const activity = await dad.get(`/v1/children/${child.id}/activity`);
    expect(activity.status).toBe(200);
    expect(JSON.stringify(activity.body)).not.toMatch(MARKERS);
    const notices = await dad.get("/v1/notices");
    expect(notices.status).toBe(200);
    expect(JSON.stringify(notices.body)).not.toMatch(MARKERS);
  });

  it("refuses bad values and stores none of a save that has one", async () => {
    const { mum, child } = world;
    const res = await putDetails(mum, child.id, {
      school: VALUES.school,
      doctor: { name: "Qzdoctor", phone: "555" },
    });
    expect([400, 422], JSON.stringify(res.body)).toContain(res.status);
    expect((await getDetails(mum, child.id)).items.school ?? null).toBeNull();
    const both = await putDetails(mum, child.id, { health: { nothing: true, note: "bees" } });
    expect([400, 422], JSON.stringify(both.body)).toContain(both.status);
  });

  it("refuses a stale save, clears, and never repeats a version", async () => {
    const { mum, dad, child } = world;
    const first = (await getDetails(mum, child.id)).items.address?.version as number;
    const change = await putDetails(dad, child.id, {
      address: { ...VALUES.address, zip: "11111" },
    });
    expect(change.status, JSON.stringify(change.body)).toBe(200);
    const stale = await mum.put(detailsUrl(child.id), {
      items: { address: { version: first, value: VALUES.address } },
    });
    expectError(stale, 409, "edit_conflict");
    expect(fieldKeys(stale)).toContain("details");
    expect((await putDetails(mum, child.id, { address: null })).status).toBe(200);
    expect((await getDetails(dad, child.id)).items.address ?? null).toBeNull();
    await saveDetails(mum, child.id, ["address"]);
    expect((await getDetails(mum, child.id)).items.address?.version).toBeGreaterThan(first);
  });

  it("is never kept in a phone's HTTP cache", async () => {
    const actor = await w.signIn("cache");
    const child = await w.createChild(actor);
    const res = await actor.get(detailsUrl(child.id));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("limits how often details are saved", async () => {
    const { actor, child } = await (async () => {
      const actor = await w.signIn("busy");
      return { actor, child: await w.createChild(actor) };
    })();
    clock.stop();
    let status = 200;
    for (let i = 0; i < 31 && status !== 429; i++)
      status = (
        await actor.put(detailsUrl(child.id), { items: { school: { version: null, value: null } } })
      ).status;
    expect(status).toBe(429);
  });
});
