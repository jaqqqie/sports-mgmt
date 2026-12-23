// areas: registration
/** [050 A2, A3, A4, A8] Full divisions, joining and leaving the line, and what the family is shown. */
import { NoticesResponse, OrgActivityResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openWorld } from "./_registration-util.js";
import { expectError, parsed } from "./_util.js";
import {
  childPage,
  closeSignUps,
  entryStatus,
  errorOf,
  expectRefused,
  family,
  fullDivision,
  join,
  joinBody,
  joinOk,
  placesDivision,
  removeSignUp,
  setLimit,
  setWaitlist,
  signUp,
  signUpPage,
  waiting,
  waitlistClock,
} from "./_waitlist-util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
beforeAll(async () => {
  w = await createWorld(waitlistClock());
});
afterAll(async () => {
  await w.close();
});

const noticesOf = async (actor: Parameters<typeof childPage>[0], kind: string) =>
  parsed(
    await actor.get("/v1/notices", { query: { limit: 50 } }),
    200,
    NoticesResponse,
  ).items.filter((i) => (i.kind as string) === kind);

describe("a full division", () => {
  it("refuses a new family, naming the field, and says so on the page", async () => {
    const club = await openWorld(w, "wl-full");
    const { divisionId } = await fullDivision(w, club);
    const f = await family(w, "late");
    const res = await signUp(f.actor, club, f.child.id, divisionId);
    expectRefused(res, 409, "division_full");
    expect(errorOf(res)?.fields).toEqual({ divisionId: "full" });
    const page = await signUpPage(f.actor, club);
    expect(page.divisions.find((d) => d.id === divisionId)?.places).toEqual({
      left: null,
      full: true,
      waiting: 0,
    });
    expect(page).toMatchObject({ signUpsClosed: false, waitlistOpen: true });
    expect((await childPage(f.actor, f.child.id)).items).toEqual([]);
  });

  it("shows the places left at five or fewer", async () => {
    const club = await openWorld(w, "wl-left");
    const five = await placesDivision(club, 5);
    const six = await placesDivision(club, 6);
    const f = await family(w, "looker");
    const page = await signUpPage(f.actor, club);
    const places = (id: string) => page.divisions.find((d) => d.id === id)?.places;
    expect(places(five)).toEqual({ left: 5, full: false, waiting: null });
    expect(places(six)).toEqual({ left: null, full: false, waiting: null });
  });
});

describe("joining the line", () => {
  it("is created once, repeats harmlessly, and costs nothing", async () => {
    const club = await openWorld(w, "wl-join");
    const { divisionId } = await fullDivision(w, club);
    const mum = await family(w, "mum", "Wren");
    const dad = await w.signIn("dad");
    await w.addGuardian(mum.child.id, mum.actor, dad);
    const body = joinBody(club, mum.child.id, divisionId);
    const first = await mum.actor.post("/v1/registration-links/waitlist", body);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({ entryId: body.id });
    const again = await mum.actor.post("/v1/registration-links/waitlist", body);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expectRefused(await join(dad, club, mum.child.id, divisionId), 409, "already_waiting");

    const page = await childPage(dad, mum.child.id);
    expect(page.waitlist).toHaveLength(1);
    expect(page.waitlist[0]).toMatchObject({
      entryId: body.id,
      orgName: club.org.orgName,
      seasonName: club.seasonName,
      position: 1,
      offerUntil: null,
      code: club.code,
      joinedBy: { isMe: false },
    });
    expect(page.items).toEqual([]);
    const lookup = await signUpPage(mum.actor, club);
    expect(lookup.children.find((c) => c.id === mum.child.id)?.waitlist).toMatchObject({
      entryId: body.id,
      divisionId,
      position: 1,
      offerUntil: null,
    });
    expect(await noticesOf(dad, "waitlist_joined")).toHaveLength(1);
    expect(await noticesOf(mum.actor, "waitlist_joined")).toHaveLength(0);

    // both histories can still be read with the new entries in them
    expect((await mum.actor.get(`/v1/children/${mum.child.id}/activity`)).status).toBe(200);
    parsed(
      await club.admin.get(`/v1/admin/orgs/${club.org.orgId}/activity`),
      200,
      OrgActivityResponse,
    );
  });

  it("puts each family behind the ones before, and either guardian can leave", async () => {
    const club = await openWorld(w, "wl-order");
    const { divisionId } = await fullDivision(w, club);
    const first = await waiting(w, club, divisionId);
    const second = await waiting(w, club, divisionId, "Sol");
    expect((await childPage(second.actor, second.child.id)).waitlist[0]?.position).toBe(2);

    const dad = await w.signIn("leaver");
    await w.addGuardian(first.child.id, first.actor, dad);
    const url = `/v1/children/${first.child.id}/waitlist/${first.entryId}`;
    expectError(await second.actor.delete(url), 404, "not_found");
    expect((await dad.delete(url)).status).toBe(204);
    expect((await dad.delete(url)).status).toBe(410);
    expect((await childPage(first.actor, first.child.id)).waitlist).toEqual([]);
    expect((await childPage(second.actor, second.child.id)).waitlist[0]?.position).toBe(1);
  });

  it("tells the other guardian about a leave, and names a non-joiner to the family only", async () => {
    const club = await openWorld(w, "wl-leave-who");
    const { divisionId } = await fullDivision(w, club);
    const mum = await waiting(w, club, divisionId);
    const dad = await w.signIn("leave-who");
    await w.addGuardian(mum.child.id, mum.actor, dad);
    const url = `/v1/children/${mum.child.id}/waitlist/${mum.entryId}`;
    expect((await dad.delete(url)).status).toBe(204);
    expect(await noticesOf(mum.actor, "waitlist_left")).toHaveLength(1);
    expect(await noticesOf(dad, "waitlist_left")).toHaveLength(0);

    const left = (body: unknown) =>
      (body as { items: { action: string; actor: { name?: string } }[] }).items.find(
        (i) => i.action === "registration.waitlist_left",
      );
    const family = await mum.actor.get(`/v1/children/${mum.child.id}/activity`);
    expect(left(family.body)?.actor.name).toContain(dad.firstName);
    const org = await club.admin.get(`/v1/admin/orgs/${club.org.orgId}/activity`);
    expect(left(org.body)?.actor.name).toBe("A guardian");
    expect(JSON.stringify(org.body)).not.toContain(dad.lastName);
  });

  it("answers gone to a replayed join whose entry has ended", async () => {
    const club = await openWorld(w, "wl-replay-gone");
    const { divisionId } = await fullDivision(w, club);
    const f = await family(w, "replay-gone");
    const id = await joinOk(f.actor, club, f.child.id, divisionId);
    expect((await f.actor.delete(`/v1/children/${f.child.id}/waitlist/${id}`)).status).toBe(204);
    expectRefused(await join(f.actor, club, f.child.id, divisionId, id), 410, "gone");
  });

  it("keeps a new family out while anyone waits, even after the limit is raised or removed", async () => {
    const club = await openWorld(w, "wl-fair");
    const { divisionId, holders } = await fullDivision(w, club);
    await waiting(w, club, divisionId);
    const late = await family(w, "fair-late");
    for (const change of [
      () => removeSignUp(club, holders[0]?.registrationId as string),
      async () => expect((await setLimit(club, divisionId, 20)).status).toBe(200),
      async () => expect((await setLimit(club, divisionId, null)).status).toBe(200),
    ]) {
      await change();
      expectRefused(
        await signUp(late.actor, club, late.child.id, divisionId),
        409,
        "division_full",
      );
    }
  });

  it("is refused for a division that takes sign-ups, and for someone else's child", async () => {
    const club = await openWorld(w, "wl-refuse");
    const open = await placesDivision(club, 3);
    const { divisionId } = await fullDivision(w, club);
    const f = await family(w, "refused");
    const stranger = await family(w, "stranger");
    expectRefused(await join(f.actor, club, f.child.id, open), 409, "division_open");
    expectError(await join(stranger.actor, club, f.child.id, divisionId), 404, "not_found");
    const wrong = {
      ...joinBody(club, f.child.id, divisionId),
      sharingWordingVersion: "registration.sharing.v1",
    };
    expect((await f.actor.post("/v1/registration-links/waitlist", wrong)).status).toBe(422);
  });

  it("follows the season's two switches", async () => {
    const club = await openWorld(w, "wl-switch");
    const { divisionId } = await fullDivision(w, club);
    const stays = await waiting(w, club, divisionId);
    const f = await family(w, "switch");

    await setWaitlist(club, { on: false });
    expectRefused(await join(f.actor, club, f.child.id, divisionId), 409, "waitlist_off");
    expect((await signUpPage(f.actor, club)).waitlistOpen).toBe(false);
    expect(await entryStatus(w, stays.entryId)).toBe("waiting");

    await setWaitlist(club, { on: true });
    await closeSignUps(club);
    expectRefused(await join(f.actor, club, f.child.id, divisionId), 409, "registration_closed");
    const closed = await f.actor.post("/v1/registration-links/lookup", { code: club.code });
    expect(closed.body).toMatchObject({ state: "closed" });

    await setWaitlist(club, { afterClose: true });
    const page = await signUpPage(f.actor, club);
    expect(page).toMatchObject({ state: "open", signUpsClosed: true, waitlistOpen: true });
    expect(page.divisions.every((d) => d.places.full)).toBe(true);
    await joinOk(f.actor, club, f.child.id, divisionId);
    expectRefused(
      await signUp(f.actor, club, f.child.id, club.division["3rd-4th"] as string),
      409,
      "registration_closed",
    );
  });

  it("refuses 'Not sure' only when no division is open to families", async () => {
    const club = await openWorld(w, "wl-notsure");
    const a = await family(w, "notsure-a");
    expect((await signUp(a.actor, club, a.child.id, null)).status).toBe(201);
    // every division of the season takes one child, and each has its one
    for (const id of Object.values(club.division)) {
      expect((await setLimit(club, id, 1)).status).toBe(200);
      const h = await family(w, "notsure-holder");
      expect((await signUp(h.actor, club, h.child.id, id)).status).toBe(201);
    }
    const b = await family(w, "notsure-b");
    expectRefused(await signUp(b.actor, club, b.child.id, null), 409, "division_full");
  });
});
