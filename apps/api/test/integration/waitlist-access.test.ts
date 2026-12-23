// areas: registration
/** [050 A9] Only the club's admins and the child's guardians see a waitlist entry, or can do anything with it. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "./_harness.js";
import { setUpLeagueAdmin } from "./_league-util.js";
import { officeUser } from "./_office.js";
import { openWorld } from "./_registration-util.js";
import { addTeam, coachUser, expectError } from "./_util.js";
import {
  type Club,
  childPage,
  entryStatus,
  family,
  fullDivision,
  join,
  lineUrl,
  offerBody,
  offerOk,
  offersOnHome,
  season,
  seasonBase,
  signUp,
  waiting,
  waitlistClock,
} from "./_waitlist-util.js";
import { createWorld, type PaymentsWorld } from "./setup.js";

let w: PaymentsWorld;
let club: Club;
let other: Club;
let divisionId: string;
let kid: Awaited<ReturnType<typeof waiting>>;
let others: Record<string, Actor>;

const NAME = "Zebedee";

beforeAll(async () => {
  w = await createWorld(waitlistClock());
  club = await openWorld(w, "wl-access");
  other = await openWorld(w, "wl-access-other");
});
afterAll(async () => {
  await w.close();
});

/** Everyone who must see nothing: each invited for real. */
async function outsiders() {
  const registrar = await officeUser(w, club, "registrar", "reg", {
    firstName: "Rita",
    lastName: "Reg",
  });
  const treasurer = await officeUser(w, club, "treasurer", "tre", {
    firstName: "Tom",
    lastName: "Till",
  });
  const page = await addTeam(
    club.admin,
    club.org.orgId,
    club.seasonId,
    club.division["3rd-4th"] as string,
    { name: "Navy" },
  );
  const team = page.divisions.flatMap((d) => d.teams).find((t) => t.name === "Navy");
  const { coach } = await coachUser(w, club.admin, club, team?.id as string, "head", "coach");
  const leagueAdmin = await w.signIn("league");
  await setUpLeagueAdmin(w, leagueAdmin, club.org.leagueId);
  const stranger = await family(w, "unrelated");
  return {
    coach,
    registrar: registrar.actor,
    treasurer: treasurer.actor,
    leagueAdmin,
    otherAdmin: other.admin,
    unrelated: stranger.actor,
  };
}

describe("a waiting child", () => {
  it("premise: waits, with every other role invited", async () => {
    others = await outsiders();
    ({ divisionId } = await fullDivision(w, club));
    kid = await waiting(w, club, divisionId, NAME);
    expect(await entryStatus(w, kid.entryId)).toBe("waiting");
  });

  it("is shown to the club with name, grade and age, and no contact details or birth date", async () => {
    const res = await club.admin.get(lineUrl(club));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).toContain(NAME);
    expect(text).toContain(kid.actor.firstName);
    expect(text).not.toContain(kid.actor.email);
    expect(text).not.toContain(kid.actor.phone);
    expect(text).not.toContain(kid.child.dateOfBirth);
  });

  it("can't be read or changed by any other role", async () => {
    const body = await offerBody(club, [kid.entryId], true);
    const [entry] = body.entries;
    for (const [role, who] of Object.entries(others)) {
      const calls = [
        await who.get(lineUrl(club)),
        await who.post(`${lineUrl(club)}/offers`, body),
        await who.post(`${lineUrl(club)}/${kid.entryId}/take-back`, {
          expectedVersion: entry?.expectedVersion,
        }),
        await who.delete(`${lineUrl(club)}/${kid.entryId}`, {
          query: { expectedVersion: entry?.expectedVersion },
        }),
        await who.put(`${seasonBase(club)}/waitlist-setting`, {
          expectedVersion: 0,
          on: false,
          afterClose: false,
          offerDays: 1,
        }),
        await who.get(`/v1/children/${kid.child.id}/registrations`),
        await who.delete(`/v1/children/${kid.child.id}/waitlist/${kid.entryId}`),
        await join(who, club, kid.child.id, divisionId),
      ];
      for (const [i, res] of calls.entries()) {
        const what = `${role}, call ${i}: ${JSON.stringify(res.body)}`;
        // the child's page answers an outsider with an empty list or 404; everything else is 404
        if (i === 5 && res.status === 200)
          expect(JSON.stringify(res.body), what).not.toContain(club.seasonName);
        else expect(res.status, what).toBe(404);
      }
      expect(await offersOnHome(who), role).toEqual([]);
      for (const url of [
        `/v1/admin/orgs/${club.org.orgId}/activity`,
        seasonBase(club),
        `${seasonBase(club)}/registrations`,
        `${seasonBase(club)}/payments`,
      ])
        expect(JSON.stringify((await who.get(url)).body), `${role} ${url}`).not.toContain(NAME);
    }
    expect(await entryStatus(w, kid.entryId)).toBe("waiting");
  });

  it("another club's admin can't reach it through their own club", async () => {
    const body = await offerBody(club, [kid.entryId], true);
    const res = await other.admin.post(`${lineUrl(other)}/offers`, body);
    expect([404, 410], JSON.stringify(res.body)).toContain(res.status);
    const theirs = await other.admin.get(lineUrl(other));
    expect(theirs.status).toBe(200);
    expect(JSON.stringify(theirs.body)).not.toContain(NAME);
    expect(await entryStatus(w, kid.entryId)).toBe("waiting");
  });

  it("hides the counts from staff who can't see registrations", async () => {
    const mine = await season(club, others.registrar as Actor);
    const d = mine.divisions.find((x) => x.id === divisionId);
    expect(d).toMatchObject({ placeLimit: 1, placesHeld: null, waitingCount: null });
  });

  it("is closed to a guardian who was removed, offer and all", async () => {
    const dad = await w.signIn("removed-dad");
    const { inviteId } = await w.addGuardian(kid.child.id, kid.actor, dad);
    expect((await childPage(dad, kid.child.id)).waitlist).toHaveLength(1);
    await offerOk(club, [kid.entryId], true);
    const rows = await w.sql<{ id: string }>(
      "select id from app.guardianship where child_id = $1::uuid and adult_id = $2::uuid and status = 'active'",
      [kid.child.id, dad.userId],
    );
    const gone = await kid.actor.post(
      `/v1/children/${kid.child.id}/guardians/${rows[0]?.id}/remove`,
    );
    expect(gone.status, `${inviteId} ${JSON.stringify(gone.body)}`).toBeLessThan(300);
    expect(await offersOnHome(dad)).toEqual([]);
    expectError(await signUp(dad, club, kid.child.id, divisionId), 404, "not_found");
    expectError(
      await dad.delete(`/v1/children/${kid.child.id}/waitlist/${kid.entryId}`),
      404,
      "not_found",
    );
    expect(await entryStatus(w, kid.entryId)).toBe("offered");
  });
});
