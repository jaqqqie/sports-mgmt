// areas: registration
/**
 * [050 A2, A5] Races for the last place, with concurrent requests on separate database connections. Held never passes the
 * limit, the loser gets the documented refusal, and nothing answers 500 (a deadlock would).
 * A failure under load is a bug to find (a lock or its order), not a timeout to raise.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, ApiResponse } from "./_harness.js";
import { openWorld, registrationUrl } from "./_registration-util.js";
import {
  type Club,
  entryStatus,
  expectRefused,
  family,
  fullDivision,
  held,
  join,
  joinOk,
  offerBody,
  offerOk,
  placesDivision,
  postOffers,
  removeSignUp,
  setLimit,
  signUp,
  signUpOk,
  takeBack,
  waiting,
  waitlistClock,
} from "./_waitlist-util.js";
import { createWorld, type PaymentsWorld, readStackEnv } from "./setup.js";

const ROUNDS = 6;
const TIMEOUT = { timeout: 180_000 };

let w: PaymentsWorld;
beforeAll(async () => {
  w = await createWorld(waitlistClock());
});
afterAll(async () => {
  await w.close();
});

const no500 = (...all: ApiResponse[]) => {
  for (const r of all) expect(r.status, JSON.stringify(r.body)).toBeLessThan(500);
};
const two = (club: Club) =>
  Promise.all([family(w, `${club.org.orgName}-a`), family(w, `${club.org.orgName}-b`, "Mia")]);

describe("two sign-ups for one place", () => {
  it("exactly one gets it", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-two");
    const [a, b] = await two(club);
    for (let i = 0; i < ROUNDS; i++) {
      const divisionId = await placesDivision(club, 1);
      const res = await Promise.all([
        signUp(a.actor, club, a.child.id, divisionId),
        signUp(b.actor, club, b.child.id, divisionId),
      ]);
      no500(...res);
      expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
      const [won, lost] = res[0].status === 201 ? res : [res[1], res[0]];
      expectRefused(lost, 409, "division_full");
      expect(await held(w, divisionId)).toBe(1);
      // free both children for the next round
      await removeSignUp(club, (won.body as { registrationId: string }).registrationId);
    }
  });
});

describe("a sign-up against an offer for a freed place", () => {
  it("the offer gets it, never the newcomer, whichever comes first", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-offer");
    const newcomer = await family(w, "newcomer", "Nia");
    for (let i = 0; i < ROUNDS; i++) {
      const { divisionId, holders } = await fullDivision(w, club);
      const inLine = await waiting(w, club, divisionId);
      await removeSignUp(club, holders[0]?.registrationId as string);
      const body = await offerBody(club, [inLine.entryId]);
      const [reg, offer] = await Promise.all([
        signUp(newcomer.actor, club, newcomer.child.id, divisionId),
        postOffers(club, body),
      ]);
      no500(reg, offer);
      expectRefused(reg, 409, "division_full");
      expect(offer.status, JSON.stringify(offer.body)).toBe(200);
      expect(await held(w, divisionId)).toBe(1);
    }
  });

  it(
    "an offer to a child who is signing up elsewhere: the child ends up out of the line, holding nothing",
    TIMEOUT,
    async () => {
      const club = await openWorld(w, "wl-race-elsewhere");
      for (let i = 0; i < ROUNDS; i++) {
        const { divisionId } = await fullDivision(w, club);
        const inLine = await waiting(w, club, divisionId);
        const body = await offerBody(club, [inLine.entryId], true);
        const [reg, offer] = await Promise.all([
          signUp(inLine.actor, club, inLine.child.id, club.division["3rd-4th"] as string),
          postOffers(club, body),
        ]);
        no500(reg, offer);
        expect(reg.status, JSON.stringify(reg.body)).toBe(201);
        expect([200, 409, 410], JSON.stringify(offer.body)).toContain(offer.status);
        expect(await entryStatus(w, inLine.entryId)).toBe("left");
        expect(await held(w, divisionId)).toBe(1);
      }
    },
  );
});

describe("an admin placement against a sign-up", () => {
  it("exactly one gets the place", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-place");
    const other = await family(w, "placed", "Pia");
    const [a] = await two(club);
    const registrationId = await signUpOk(other.actor, club, other.child.id, null);
    const url = registrationUrl(club.org.orgId, club.seasonId, registrationId);
    for (let i = 0; i < ROUNDS; i++) {
      const divisionId = await placesDivision(club, 1);
      const { version } = (await club.admin.get(url)).body as { version: number };
      const [put, reg] = await Promise.all([
        club.admin.post(`${url}/division`, { expectedVersion: version, divisionId }),
        signUp(a.actor, club, a.child.id, divisionId),
      ]);
      no500(put, reg);
      expect(await held(w, divisionId)).toBe(1);
      if (reg.status === 201) {
        expectRefused(put, 409, "division_full");
        await removeSignUp(club, (reg.body as { registrationId: string }).registrationId);
      } else {
        expectRefused(reg, 409, "division_full");
        expect(put.status, JSON.stringify(put.body)).toBe(200);
      }
    }
  });
});

describe("two offers for one place", () => {
  it("exactly one is sent", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-offers");
    for (let i = 0; i < ROUNDS; i++) {
      const { divisionId, holders } = await fullDivision(w, club);
      const first = await waiting(w, club, divisionId);
      const second = await waiting(w, club, divisionId, "Sol");
      await removeSignUp(club, holders[0]?.registrationId as string);
      const bodies = [
        await offerBody(club, [first.entryId]),
        await offerBody(club, [second.entryId]),
      ];
      const res = await Promise.all(bodies.map((body) => postOffers(club, body)));
      no500(...res);
      expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
      expectRefused(res.find((r) => r.status === 409) as ApiResponse, 409, "division_full");
      expect(await held(w, divisionId)).toBe(1);
      const statuses = [
        await entryStatus(w, first.entryId),
        await entryStatus(w, second.entryId),
      ].sort();
      expect(statuses).toEqual(["offered", "waiting"]);
    }
  });
});

describe("the limit lowered while a sign-up runs", () => {
  it("the sign-up is either in before the change or refused after it", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-limit");
    for (let i = 0; i < ROUNDS; i++) {
      const divisionId = await placesDivision(club, 2);
      const holder = await family(w, "limit-holder");
      await signUpOk(holder.actor, club, holder.child.id, divisionId);
      const late = await family(w, "limit-late");
      const [patch, reg] = await Promise.all([
        setLimit(club, divisionId, 1),
        signUp(late.actor, club, late.child.id, divisionId),
      ]);
      no500(patch, reg);
      expect(patch.status, JSON.stringify(patch.body)).toBe(200);
      if (reg.status !== 201) {
        expectRefused(reg, 409, "division_full");
        expect(await held(w, divisionId)).toBe(1);
        continue;
      }
      // accepted, so it was written before the limit changed (audit ids are taken under the division lock)
      const [order] = await w.sql<{ before: boolean }>(
        `select (select max(id) from audit.entry where division_id = $1::uuid and action = 'registration.created' and child_id = $2::uuid)
              < (select max(id) from audit.entry where division_id = $1::uuid and action like 'division.%') as before`,
        [divisionId, late.child.id],
      );
      expect(order?.before).toBe(true);
      expect(await held(w, divisionId)).toBe(2);
    }
  });
});

describe("accepting an offer", () => {
  it("by both guardians at once signs the child up once", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-accept");
    for (let i = 0; i < ROUNDS; i++) {
      const { divisionId } = await fullDivision(w, club);
      const inLine = await waiting(w, club, divisionId);
      const dad = await w.signIn("race-dad");
      await w.addGuardian(inLine.child.id, inLine.actor, dad);
      await offerOk(club, [inLine.entryId], true);
      const res = await Promise.all([
        signUp(inLine.actor, club, inLine.child.id, divisionId),
        signUp(dad, club, inLine.child.id, divisionId),
      ]);
      no500(...res);
      expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
      expectRefused(res.find((r) => r.status === 409) as ApiResponse, 409, "already_registered");
      expect(await held(w, divisionId)).toBe(2);
    }
  });

  it("while the club takes it back: one of the two wins", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-takeback");
    for (let i = 0; i < ROUNDS; i++) {
      const { divisionId } = await fullDivision(w, club);
      const inLine = await waiting(w, club, divisionId);
      await offerOk(club, [inLine.entryId], true);
      const [reg, back] = await Promise.all([
        signUp(inLine.actor, club, inLine.child.id, divisionId),
        takeBack(club, inLine.entryId),
      ]);
      no500(reg, back);
      if (reg.status === 201) {
        expect(back.status).not.toBe(200);
        expect(await entryStatus(w, inLine.entryId)).toBe("signed_up");
        expect(await held(w, divisionId)).toBe(2);
      } else {
        expectRefused(reg, 409, "division_full");
        expect(back.status, JSON.stringify(back.body)).toBe(200);
        expect(await entryStatus(w, inLine.entryId)).toBe("waiting");
        expect(await held(w, divisionId)).toBe(1);
      }
    }
  });

  it(
    "two families join the line at the same moment and get different places in it",
    TIMEOUT,
    async () => {
      const club = await openWorld(w, "wl-race-join");
      const { divisionId } = await fullDivision(w, club);
      const [a, b] = await two(club);
      await Promise.all([
        joinOk(a.actor, club, a.child.id, divisionId),
        joinOk(b.actor, club, b.child.id, divisionId),
      ]);
      const rows = await w.sql<{ n: number }>(
        "select count(*)::int as n from app.waitlist_entry where division_id = $1::uuid and status = 'waiting'",
        [divisionId],
      );
      expect(rows[0]?.n).toBe(2);
    },
  );
});

describe("a guardian removed while their request waits for the child", () => {
  /** Holds the child's row, sends the request, removes the guardian once it is blocked, then lets go. */
  async function removedMeanwhile(
    childId: string,
    mum: Actor,
    dad: Actor,
    send: () => Promise<ApiResponse>,
  ) {
    const other = postgres(readStackEnv().dbUrl, { max: 1, prepare: false, onnotice: () => {} });
    try {
      let sent: Promise<ApiResponse> | undefined;
      await other.begin(async (tx) => {
        await tx`select 1 from app.child where id = ${childId}::uuid for update`;
        sent = send();
        for (let blocked = 0; blocked === 0; ) {
          await new Promise((r) => setTimeout(r, 50));
          const rows = await w.sql<{ n: number }>(
            "select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and usename = 'api_service'",
          );
          blocked = rows[0]?.n ?? 0;
        }
        const [g] = await tx<{ id: string }[]>`
          select x.id from app.guardianship x
           where x.child_id = ${childId}::uuid and x.adult_id = ${dad.userId}::uuid and x.status = 'active'`;
        const claims = JSON.stringify({
          sub: mum.userId,
          session_id: mum.sessionId,
          role: "authenticated",
          aal: "aal1",
        });
        await tx`select set_config('request.jwt.claims', ${claims}, true)`;
        await tx`select app.remove_guardian(${g?.id as string}::uuid)`;
      });
      return (await sent) as ApiResponse;
    } finally {
      await other.end({ timeout: 5 });
    }
  }

  it("joining, leaving and signing up are all refused", TIMEOUT, async () => {
    const club = await openWorld(w, "wl-race-removed");
    const { divisionId } = await fullDivision(w, club);
    const open = club.division["3rd-4th"] as string;
    const withDad = async (mum: Awaited<ReturnType<typeof family>>) => {
      const dad = await w.signIn("removed-dad");
      await w.addGuardian(mum.child.id, mum.actor, dad);
      return dad;
    };

    const a = await family(w, "removed-join");
    const dadA = await withDad(a);
    const joined = await removedMeanwhile(a.child.id, a.actor, dadA, () =>
      join(dadA, club, a.child.id, divisionId),
    );
    expectRefused(joined, 404, "not_found");

    const b = await waiting(w, club, divisionId);
    const dadB = await withDad(b);
    const left = await removedMeanwhile(b.child.id, b.actor, dadB, () =>
      dadB.delete(`/v1/children/${b.child.id}/waitlist/${b.entryId}`),
    );
    expectRefused(left, 404, "not_found");
    expect(await entryStatus(w, b.entryId)).toBe("waiting");

    const c = await family(w, "removed-signup");
    const dadC = await withDad(c);
    const signed = await removedMeanwhile(c.child.id, c.actor, dadC, () =>
      signUp(dadC, club, c.child.id, open),
    );
    expectRefused(signed, 404, "not_found");
  });
});
