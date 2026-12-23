// areas: registration, guardians, guardian-invites
/** [047 A7] Hiding an address from one guardian, and the ways round it that are closed. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminRegistration,
  detailsUrl,
  detailsWorld,
  getDetails,
  MARKERS,
  openPrivate,
  putDetails,
  saveDetails,
  setQuestions,
  signUpOk,
  steppingClock,
  VALUES,
} from "./_details-util.js";
import type { World } from "./_harness.js";
import { officeUser } from "./_office.js";
import { addCoAdmin, expectError, isoDate, tokenFromInviteUrl } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
const clock = steppingClock();

beforeAll(async () => {
  w = await createWorld({ limiterNow: clock.limiterNow });
});
afterAll(async () => {
  await w.close();
});

/** A signed-up child whose dad is to be hidden. */
async function signedUp(tag: string) {
  const world = await detailsWorld(w, tag);
  const { club, mum, child } = world;
  await setQuestions(club, ["school"]);
  await saveDetails(mum, child.id, ["address", "contact_1", "health", "school"]);
  const url = world.at(await signUpOk(mum, club.code, child.id));
  const restriction = (adultId: string) => `${url}/guardians/${adultId}/address-restriction`;
  const order = { orderDate: isoDate(-10), holdsOrder: true, school: false };
  return { ...world, url, restriction, order };
}

describe("address restriction", () => {
  it("hides the address from that guardian, the same with or without one stored", async () => {
    const { club, mum, dad, child, url, restriction, order } = await signedUp("hide");
    const before = await adminRegistration(club.admin, url);
    expect(before.can.hideAddress).toBe(true);
    expect(before.guardians.map((g) => g.id)).toContain(dad.userId);
    for (const bad of [{ orderDate: isoDate(3) }, { holdsOrder: false }]) {
      const res = await club.admin.put(restriction(dad.userId), { ...order, ...bad });
      expect([400, 422], JSON.stringify(res.body)).toContain(res.status);
    }
    const set = await club.admin.put(restriction(dad.userId), order);
    expect(set.status, JSON.stringify(set.body)).toBe(200);

    const theirs = await getDetails(dad, child.id);
    expect(theirs.items.address ?? null).toBeNull();
    expect(theirs.hidden?.orgNames).toContain(club.org.orgName);
    expect(theirs.items.school?.value).toBeDefined();
    const hers = await getDetails(mum, child.id);
    expect(hers.items.address?.value).toBeDefined();
    expect(hers.hiddenFrom.map((h) => h.orgName)).toContain(club.org.orgName);
    const page = await adminRegistration(club.admin, url);
    expect(page.details?.hiddenFrom.find((h) => h.guardianId === dad.userId)).toMatchObject({
      mine: true,
      orderDate: order.orderDate,
    });

    const write = (value: unknown) =>
      dad.put(detailsUrl(child.id), { items: { address: { version: null, value } } });
    expectError(await write(VALUES.address), 403, "address_hidden");
    const stored = await getDetails(dad, child.id);
    expect((await putDetails(mum, child.id, { address: null })).status).toBe(200);
    expect(await getDetails(dad, child.id)).toEqual(stored);
    expectError(await write(VALUES.address), 403, "address_hidden");
    expectError(await write(null), 403, "address_hidden");

    // nothing about a change of address reaches him
    const reads = async () => ({
      notices: JSON.stringify((await dad.get("/v1/notices")).body),
      activity: JSON.stringify((await dad.get(`/v1/children/${child.id}/activity`)).body),
    });
    const quiet = await reads();
    await saveDetails(mum, child.id, ["address"]);
    expect(await reads()).toEqual(quiet);
    expect(quiet.notices + quiet.activity).not.toMatch(MARKERS);

    const lifted = await club.admin.request("DELETE", restriction(dad.userId));
    expect(lifted.status, JSON.stringify(lifted.body)).toBe(200);
    expect((await getDetails(dad, child.id)).items.address?.value).toBeDefined();
  });

  it("holds for a hidden guardian who is an admin of the club, who can't lift it", async () => {
    const { club, mum, dad, child, url, restriction, order } = await signedUp("hide-admin");
    await addCoAdmin(club.admin, club.org.orgId, dad);
    expect((await club.admin.put(restriction(dad.userId), order)).status).toBe(200);
    const mine = await openPrivate(dad, url);
    expect(mine.address ?? null).toBeNull();
    expect(mine.hidden).toContain("address");
    expect((await openPrivate(club.admin, url)).address).not.toBeNull();
    expectError(await dad.request("DELETE", restriction(dad.userId)), 403, "own_child");
    expectError(await dad.put(restriction(mum.userId), order), 403, "own_child");
    expect((await putDetails(mum, child.id, { address: null })).status).toBe(200);
    expect(await openPrivate(dad, url)).toEqual(mine);
  });

  it("is for those who manage restrictions only", async () => {
    const { club, mum, dad, child, restriction, order } = await signedUp("hide-who");
    const registrar = (
      await officeUser(w, club, "registrar", "reg", { firstName: "Rita", lastName: "Reg" })
    ).actor;
    const stranger = await w.signIn("stranger");
    for (const who of [mum, dad, registrar, stranger]) {
      const res = await who.put(restriction(dad.userId), order);
      expect([403, 404], JSON.stringify(res.body)).toContain(res.status);
      const del = await who.request("DELETE", restriction(dad.userId));
      expect([403, 404], JSON.stringify(del.body)).toContain(del.status);
    }
    expect((await getDetails(dad, child.id)).hidden).toBeNull();
  });

  it("cancels his open invites and refuses new ones, for a sibling too", async () => {
    const { club, mum, dad, child, restriction, order } = await signedUp("hide-invites");
    const sibling = await w.createChild(mum);
    await w.addGuardian(sibling.id, mum, dad);
    const list = await w.sql<{ id: string }>(
      "select id from app.guardianship where child_id = $1::uuid and adult_id = $2::uuid and status = 'active'",
      [child.id, dad.userId],
    );
    const handOff = await mum.post(`/v1/children/${child.id}/hand-off`, {
      toGuardianshipId: list[0]?.id,
    });
    expect(handOff.status, JSON.stringify(handOff.body)).toBeLessThan(300);

    const invitee = await w.signIn("gran");
    const invite = (childId: string) =>
      dad.post(`/v1/children/${childId}/invites`, {
        inviteeName: "Gran",
        relationship: "grandparent",
        contact: { kind: "email", value: invitee.email },
      });
    const made = await invite(child.id);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const { inviteUrl, invite: sent } = made.body as {
      inviteUrl: string;
      invite: { inviteId: string };
    };
    expect((await club.admin.put(restriction(dad.userId), order)).status).toBe(200);

    const accept = await invitee.post("/v1/invites/accept", {
      token: tokenFromInviteUrl(inviteUrl),
    });
    expectError(accept, 410, "invite_invalid");
    expectError(await invite(child.id), 403, "address_hidden");
    const reshare = await dad.post(`/v1/invites/${sent.inviteId}/reshare`);
    expect([403, 410], JSON.stringify(reshare.body)).toContain(reshare.status);
    expect((await getDetails(dad, sibling.id)).hidden?.orgNames).toContain(club.org.orgName);
  });

  it("can still be lifted once the sign-up has ended", async () => {
    const { club, mum, dad, child, url, restriction, order } = await signedUp("ended");
    expect((await club.admin.put(restriction(dad.userId), order)).status).toBe(200);
    const id = url.split("/").at(-1);
    const out = await mum.post(`/v1/children/${child.id}/registrations/${id}/withdraw`);
    expect(out.status, JSON.stringify(out.body)).toBeLessThan(300);
    expect((await getDetails(dad, child.id)).hidden).not.toBeNull();
    expect((await club.admin.delete(restriction(dad.userId))).status).toBe(204);
    expect((await getDetails(dad, child.id)).hidden).toBeNull();
    expectError(await club.admin.delete(restriction(dad.userId)), 410, "gone");
  });
});
