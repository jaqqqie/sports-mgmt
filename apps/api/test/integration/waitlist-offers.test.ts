// areas: registration, seasons, fees
/** [050 A1, A5, A5b, A6, A7] Limits and settings over HTTP, offering, accepting, taking back, removing, "Pay by". */
import { NoticesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markPaid, setFee } from "./_fees-util.js";
import { openWorld } from "./_registration-util.js";
import { expectError, parsed, registerGuardianPhone, shiftIso } from "./_util.js";
import {
  childPage,
  closeSignUps,
  divisionOf,
  entryStatus,
  errorOf,
  expectRefused,
  family,
  fullDivision,
  held,
  line,
  lineRow,
  offerBody,
  offerOk,
  offersOnHome,
  placesDivision,
  postOffers,
  putSetting,
  removeFromLine,
  removeSignUp,
  runOut,
  season,
  seasonBase,
  setLimit,
  setWaitlist,
  signUp,
  signUpBodyFor,
  signUpOk,
  signUpPage,
  takeBack,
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

const kinds = async (actor: Parameters<typeof childPage>[0]) =>
  parsed(await actor.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items.map(
    (i) => i.kind as string,
  );

describe("places and settings", () => {
  it("counts what is taken and waiting, and takes a new limit below it", async () => {
    const club = await openWorld(w, "wl-places");
    const { divisionId, holders } = await fullDivision(w, club, 2);
    await waiting(w, club, divisionId);
    expect(await divisionOf(club, divisionId)).toMatchObject({
      placeLimit: 2,
      placesHeld: 2,
      waitingCount: 1,
    });
    expect((await setLimit(club, divisionId, 1)).status).toBe(200);
    expect(await divisionOf(club, divisionId)).toMatchObject({ placeLimit: 1, placesHeld: 2 });
    const kept = holders[1] as (typeof holders)[number];
    expect((await childPage(kept.actor, kept.childId)).items).toHaveLength(1);
    for (const bad of [0, 1000]) expect((await setLimit(club, divisionId, bad)).status).toBe(422);
    expect((await setLimit(club, divisionId, null)).status).toBe(200);
    expect((await divisionOf(club, divisionId)).placeLimit).toBeNull();
  });

  it("refuses to remove a division with children in line", async () => {
    const club = await openWorld(w, "wl-remove-div");
    await setWaitlist(club, { afterClose: true });
    const divisionId = await placesDivision(club, 1);
    await closeSignUps(club);
    await waiting(w, club, divisionId);
    const { version } = await divisionOf(club, divisionId);
    const res = await club.admin.post(`${seasonBase(club)}/divisions/${divisionId}/remove`, {
      expectedVersion: version,
    });
    expectRefused(res, 409, "division_has_waitlist");
  });

  it("saves the switches and the days, and refuses a stale or out-of-range write", async () => {
    const club = await openWorld(w, "wl-setting");
    expect((await season(club)).waitlist).toEqual({
      on: true,
      afterClose: false,
      offerDays: 3,
      version: 0,
    });
    await setWaitlist(club, { offerDays: 14, afterClose: true });
    expect((await season(club)).waitlist).toMatchObject({ offerDays: 14, afterClose: true });
    const stale = await club.admin.put(`${seasonBase(club)}/waitlist-setting`, {
      expectedVersion: 0,
      on: false,
      afterClose: false,
      offerDays: 1,
    });
    expectRefused(stale, 409, "edit_conflict");
    for (const offerDays of [0, 15])
      expect((await putSetting(club, { offerDays })).status).toBe(422);
  });
});

describe("offering places", () => {
  it("offers several at once or none, and only over the limit when confirmed", async () => {
    const club = await openWorld(w, "wl-offer");
    const { divisionId } = await fullDivision(w, club);
    const a = await waiting(w, club, divisionId, "Ada");
    const b = await waiting(w, club, divisionId, "Bea");
    const c = await waiting(w, club, divisionId, "Cal");
    const before = await line(club);
    const mine = before.divisions.find((d) => d.id === divisionId);
    expect(mine).toMatchObject({ placeLimit: 1, held: 1, free: 0 });
    expect(mine?.rows.map((r) => [r.id, r.position])).toEqual([
      [a.entryId, 1],
      [b.entryId, 2],
      [c.entryId, 3],
    ]);
    expect(before.can.offer).toBe(true);

    const full = await postOffers(club, await offerBody(club, [a.entryId]));
    expectRefused(full, 409, "division_full");

    expect((await setLimit(club, divisionId, 3)).status).toBe(200);
    expectRefused(
      await postOffers(club, await offerBody(club, [a.entryId, b.entryId, c.entryId])),
      409,
      "division_full",
    );
    const changed = await offerBody(club, [a.entryId, b.entryId]);
    (changed.entries[1] as { expectedVersion: number }).expectedVersion += 5;
    expectRefused(await postOffers(club, changed), 409, "edit_conflict");
    for (const f of [a, b, c]) expect(await entryStatus(w, f.entryId)).toBe("waiting");

    await offerOk(club, [a.entryId, b.entryId]);
    expect(await held(w, divisionId)).toBe(3);
    await offerOk(club, [c.entryId], true);
    expect(await held(w, divisionId)).toBe(4);
  });

  it("tells every guardian, on Home and by push, until the last day", async () => {
    const club = await openWorld(w, "wl-told");
    await setWaitlist(club, { offerDays: 5 });
    const { divisionId } = await fullDivision(w, club);
    const mum = await waiting(w, club, divisionId);
    const dad = await w.signIn("told-dad");
    await w.addGuardian(mum.child.id, mum.actor, dad);
    const bystander = await waiting(w, club, divisionId, "Sol");
    await registerGuardianPhone(mum.actor);
    await registerGuardianPhone(dad);
    await registerGuardianPhone(bystander.actor);
    await w.runDispatcher();
    w.push.clear();

    await offerOk(club, [mum.entryId], true);
    await w.runDispatcher();
    const to = w.push.messages.map((m) => m.to);
    expect(to).toContain(mum.actor.pushToken);
    expect(to).toContain(dad.pushToken);
    expect(to).not.toContain(bystander.actor.pushToken);

    const until = shiftIso(club.today, 5);
    for (const who of [mum.actor, dad]) {
      expect(await kinds(who)).toContain("place_offered");
      expect((await offersOnHome(who))[0]).toMatchObject({
        entryId: mum.entryId,
        child: { id: mum.child.id },
        orgName: club.org.orgName,
        offerUntil: until,
        code: club.code,
      });
      expect((await childPage(who, mum.child.id)).waitlist[0]?.offerUntil).toBe(until);
    }
    expect(await offersOnHome(bystander.actor)).toEqual([]);

    await setWaitlist(club, { offerDays: 1 });
    expect((await lineRow(club, mum.entryId))?.offerUntil).toBe(until);
  });

  it("frees the place when it runs out, keeps the spot, and can be sent again", async () => {
    const club = await openWorld(w, "wl-runout");
    const { divisionId, holders } = await fullDivision(w, club);
    const a = await waiting(w, club, divisionId);
    await waiting(w, club, divisionId, "Sol");
    await removeSignUp(club, holders[0]?.registrationId as string);
    await offerOk(club, [a.entryId]);
    await runOut(w, a.entryId);

    expect(await held(w, divisionId)).toBe(0);
    expect(await lineRow(club, a.entryId)).toMatchObject({ offerRanOut: true, position: 1 });
    expect(await offersOnHome(a.actor)).toEqual([]);
    expectRefused(await signUp(a.actor, club, a.child.id, divisionId), 409, "division_full");
    await offerOk(club, [a.entryId]);
    expect(await lineRow(club, a.entryId)).toMatchObject({ offerRanOut: false });
  });

  it("can be taken back, and a child can be taken off the line", async () => {
    const club = await openWorld(w, "wl-back");
    const { divisionId } = await fullDivision(w, club);
    const a = await waiting(w, club, divisionId);
    await offerOk(club, [a.entryId], true);
    const back = await takeBack(club, a.entryId);
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await kinds(a.actor)).toContain("place_offer_taken_back");
    expect(await lineRow(club, a.entryId)).toMatchObject({ position: 1, offerUntil: null });
    expectRefused(await signUp(a.actor, club, a.child.id, divisionId), 409, "division_full");

    const gone = await removeFromLine(club, a.entryId);
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(await lineRow(club, a.entryId)).toBeUndefined();
    expect(await kinds(a.actor)).toContain("waitlist_removed");
    expect((await childPage(a.actor, a.child.id)).waitlist).toEqual([]);
  });

  it("places a child over the limit only with a yes", async () => {
    const club = await openWorld(w, "wl-place");
    const { divisionId } = await fullDivision(w, club);
    const f = await family(w, "unplaced");
    const id = await signUpOk(f.actor, club, f.child.id, null);
    const url = `${seasonBase(club)}/registrations/${id}`;
    const { version } = (await club.admin.get(url)).body as { version: number };
    const body = { expectedVersion: version, divisionId };
    expectRefused(await club.admin.post(`${url}/division`, body), 409, "division_full");
    const yes = await club.admin.post(`${url}/division`, { ...body, overLimit: true });
    expect(yes.status, JSON.stringify(yes.body)).toBe(200);
    expect(await held(w, divisionId)).toBe(2);
  });
});

describe("accepting", () => {
  it("is the normal sign-up, by either guardian, after sign-ups closed, with a Pay by date and no charge", async () => {
    const club = await openWorld(w, "wl-accept");
    await setFee({ ...club }, 15_000);
    const { divisionId } = await fullDivision(w, club);
    const mum = await waiting(w, club, divisionId);
    const dad = await w.signIn("accept-dad");
    await w.addGuardian(mum.child.id, mum.actor, dad);
    const sibling = await w.createChild(mum.actor, { firstName: "Sib" });

    // nothing to pay while waiting
    expect((await childPage(mum.actor, mum.child.id)).items).toEqual([]);

    await offerOk(club, [mum.entryId], true);
    const until = (await lineRow(club, mum.entryId))?.offerUntil;
    expectRefused(await signUp(mum.actor, club, sibling.id, divisionId), 409, "division_full");
    await closeSignUps(club);
    const page = await signUpPage(dad, club);
    expect(page).toMatchObject({ state: "open", signUpsClosed: true });
    expect(page.children.find((c) => c.id === mum.child.id)?.waitlist?.offerUntil).toBe(until);

    const body = signUpBodyFor(club, mum.child.id, divisionId);
    const res = await dad.post("/v1/registrations", body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await dad.post("/v1/registrations", body)).status).toBe(200);
    expectRefused(
      await signUp(mum.actor, club, mum.child.id, divisionId),
      409,
      "registration_closed",
    );
    expect(await entryStatus(w, mum.entryId)).toBe("signed_up");

    const mine = await childPage(mum.actor, mum.child.id);
    expect(mine.waitlist).toEqual([]);
    expect(mine.items[0]?.fee).toMatchObject({ status: "unpaid", payBy: until });
    const payments = (await club.admin.get(`${seasonBase(club)}/payments`)).body;
    expect(JSON.stringify(payments)).toContain(`"payBy":"${until}"`);

    await markPaid({ ...club }, body.id);
    expect((await childPage(mum.actor, mum.child.id)).items[0]?.fee?.payBy ?? null).toBeNull();
  });

  it("after it ran out or was taken back on a closed season is refused", async () => {
    const club = await openWorld(w, "wl-closed");
    const { divisionId } = await fullDivision(w, club);
    const a = await waiting(w, club, divisionId);
    const b = await waiting(w, club, divisionId, "Sol");
    await offerOk(club, [a.entryId, b.entryId], true);
    await closeSignUps(club);
    await runOut(w, a.entryId);
    expect((await takeBack(club, b.entryId)).status).toBe(200);
    for (const f of [a, b])
      expectRefused(
        await signUp(f.actor, club, f.child.id, divisionId),
        409,
        "registration_closed",
      );
  });

  it("signing up elsewhere in the season takes the child off the line; a failed sign-up does not", async () => {
    const club = await openWorld(w, "wl-elsewhere");
    const { divisionId } = await fullDivision(w, club);
    const a = await waiting(w, club, divisionId);
    await offerOk(club, [a.entryId], true);
    const bad = {
      ...signUpBodyFor(club, a.child.id, divisionId),
      sharingWordingVersion: "registration.sharing.v3",
    };
    const failed = await a.actor.post("/v1/registrations", bad);
    expect(failed.status).toBe(422);
    expect(errorOf(failed)?.code).toBe("validation_failed");
    expect(await entryStatus(w, a.entryId)).toBe("offered");
    expect((await childPage(a.actor, a.child.id)).items).toEqual([]);

    await signUpOk(a.actor, club, a.child.id, club.division["3rd-4th"] as string);
    expect(await entryStatus(w, a.entryId)).toBe("left");
    expectError(
      await a.actor.delete(`/v1/children/${a.child.id}/waitlist/${a.entryId}`),
      410,
      "gone",
    );
  });
});
