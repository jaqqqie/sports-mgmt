// areas: rosters, registration
/**
 * [FR-001, FR-003, FR-006, FR-007, SC-005, data-model §3.2 lock order] Races. A child is on at most one team, whoever is fastest:
 *  1. two admins put one child on two different teams, fifty parallel pairs: exactly one 200 and one 409 each, one current spot, one entry and one notice per winner;
 *  2. two admins put one child on the SAME team at once (the loser holds a stale version: 409, never an 'unchanged' 200);
 *  3. two Add players saves over the same rows in opposite order (lock order: registrations in id order): one 200 and one 409, never a 500 or a deadlock;
 *  4. Add players while a guardian withdraws, and a put-on while another admin moves the division: the child never ends up on a team
 *     of a division it is not in, and no spot outlives its registration.
 * A failure under load is a bug to find (a lock, a retry loop), not a timeout to raise.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { registrationUrl } from "./_registration-util.js";
import {
  addPlayers,
  currentItems,
  currentTeamIdOf,
  D34,
  divisionRoster,
  enrol,
  GOLD,
  NAVY,
  rosterNotices,
  rosterWorld,
  setTeam,
  setTeamOk,
  spotsOf,
  teamAudit,
  versionOf,
} from "./_roster-util.js";
import { addCoAdminWithMfa, expectError } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // The pairs send hundreds of requests as two admins: a fast clock keeps the 120-a-minute default limit out of the way (as staff-race).
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

async function twoAdmins(tag: string) {
  const rw = await rosterWorld(w, tag);
  const second = await w.signIn(`${tag}-second`);
  await addCoAdminWithMfa(rw.admin, rw.org.orgId, second);
  const guardian = await w.signIn(`${tag}-guardian`);
  return { rw, a: rw.admin, b: second, guardian, o: rw.org.orgId, s: rw.seasonId };
}

describe("[FR-001, SC-005] fifty parallel pairs: one child, two teams", () => {
  it("exactly one 200 and one 409 per pair, one current spot at the end of each, one entry and one notice per winner", {
    timeout: 180_000,
  }, async () => {
    const x = await twoAdmins("rr-pairs");
    const navy = x.rw.team[NAVY] as string;
    const gold = x.rw.team[GOLD] as string;
    const kid = await enrol(w, x.rw, x.guardian, {
      first: "Leo",
      last: "Ortega",
      grade: "3",
      division: D34,
    });
    const rid = kid.registrationId;
    for (let i = 0; i < 50; i++) {
      const v = await versionOf(x.a, x.o, x.s, rid);
      const [ra, rb] = await Promise.all([
        setTeam(x.a, x.o, x.s, rid, v, navy),
        setTeam(x.b, x.o, x.s, rid, v, gold),
      ]);
      expect(
        [ra.status, rb.status].sort(),
        `${JSON.stringify(ra.body)} ${JSON.stringify(rb.body)}`,
      ).toEqual([200, 409]);
      const loser = ra.status === 409 ? ra : rb;
      expectError(loser, 409, "edit_conflict");
      const winnerTeam = ra.status === 200 ? navy : gold;
      expect(await currentTeamIdOf(w, rid)).toBe(winnerTeam);
      const spots = await spotsOf(w, rid);
      expect(spots.filter((p) => p.ended_at === null)).toHaveLength(1);
      expect(spots.find((p) => p.ended_at === null)?.team_id).toBe(winnerTeam);
      // back to no team for the next round
      await setTeamOk(x.a, x.o, x.s, rid, await versionOf(x.a, x.o, x.s, rid), null);
    }
    const audit = await teamAudit(w, x.s);
    expect(audit.filter((e) => e.action === "registration.team_put_on")).toHaveLength(50);
    expect(audit.filter((e) => e.action === "registration.team_taken_off")).toHaveLength(50);
    expect(audit.filter((e) => e.action === "registration.team_moved")).toHaveLength(0); // the loser never wrote
    // the guardian was told for every winner and every take-off, and nothing else
    const told = await rosterNotices(x.guardian);
    expect(told.filter((n) => n.kind === "registration_team_put_on")).toHaveLength(50);
    expect(told.filter((n) => n.kind === "registration_team_taken_off")).toHaveLength(50);
    expect(told).toHaveLength(100);
    const all = await spotsOf(w, rid);
    expect(all).toHaveLength(50);
    expect(all.every((p) => p.end_reason === "taken_off")).toBe(true);
  });

  it("two admins put the child on the SAME team at once: still one 200 and one 409 (version first), one entry", {
    timeout: 120_000,
  }, async () => {
    const x = await twoAdmins("rr-same");
    const navy = x.rw.team[NAVY] as string;
    const kid = await enrol(w, x.rw, x.guardian, {
      first: "Zoe",
      last: "Martinez",
      grade: "3",
      division: D34,
    });
    for (let i = 0; i < 20; i++) {
      const v = await versionOf(x.a, x.o, x.s, kid.registrationId);
      const [ra, rb] = await Promise.all([
        setTeam(x.a, x.o, x.s, kid.registrationId, v, navy),
        setTeam(x.b, x.o, x.s, kid.registrationId, v, navy),
      ]);
      expect(
        [ra.status, rb.status].sort(),
        `${JSON.stringify(ra.body)} ${JSON.stringify(rb.body)}`,
      ).toEqual([200, 409]);
      await setTeamOk(
        x.a,
        x.o,
        x.s,
        kid.registrationId,
        await versionOf(x.a, x.o, x.s, kid.registrationId),
        null,
      );
    }
    expect(
      (await teamAudit(w, x.s)).filter((e) => e.action === "registration.team_put_on"),
    ).toHaveLength(20);
  });
});

describe("[data-model §3.2 lock order] overlapping Add players saves in opposite order", () => {
  it("12 rounds: one 200 and one 409, never a 500; all four children end on the winner's team and none on the other", {
    timeout: 180_000,
  }, async () => {
    const x = await twoAdmins("rr-order");
    const navy = x.rw.team[NAVY] as string;
    const gold = x.rw.team[GOLD] as string;
    const kids = [];
    for (let i = 0; i < 4; i++)
      kids.push(
        await enrol(w, x.rw, x.guardian, {
          first: `Kid${i}`,
          last: `Order${i}`,
          grade: "3",
          division: D34,
        }),
      );
    const ids = kids.map((k) => k.registrationId);
    for (let round = 0; round < 12; round++) {
      const items = currentItems(
        await divisionRoster(x.a, x.o, x.s, x.rw.division[D34] as string),
        ids,
      );
      const [ra, rb] = await Promise.all([
        addPlayers(x.a, x.o, x.s, navy, items),
        addPlayers(x.b, x.o, x.s, gold, [...items].reverse()),
      ]);
      expect(
        [ra.status, rb.status].sort(),
        `${JSON.stringify(ra.body)} ${JSON.stringify(rb.body)}`,
      ).toEqual([200, 409]);
      const winner = ra.status === 200 ? navy : gold;
      const teams = await Promise.all(ids.map((id) => currentTeamIdOf(w, id)));
      expect(teams, `round ${round}`).toEqual(ids.map(() => winner));
      for (const id of ids)
        await setTeamOk(x.a, x.o, x.s, id, await versionOf(x.a, x.o, x.s, id), null);
    }
  });
});

describe("[FR-006, FR-007] a roster change against a withdrawal and against a division move", () => {
  it("Add players while the guardian withdraws: either order is fine (200 then cleared, or 409), the child ends on no team with no current spot", {
    timeout: 180_000,
  }, async () => {
    const x = await twoAdmins("rr-withdraw");
    const navy = x.rw.team[NAVY] as string;
    const outcomes = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const kid = await enrol(w, x.rw, x.guardian, {
        first: `Wd${i}`,
        last: "Race",
        grade: "3",
        division: D34,
      });
      const items = [{ registrationId: kid.registrationId, expectedVersion: 1 }];
      const [add, wd] = await Promise.all([
        addPlayers(x.a, x.o, x.s, navy, items),
        x.guardian.post(`/v1/children/${kid.childId}/registrations/${kid.registrationId}/withdraw`),
      ]);
      expect(wd.status, JSON.stringify(wd.body)).toBeLessThan(300);
      expect([200, 409, 410], JSON.stringify(add.body)).toContain(add.status);
      outcomes.add(add.status);
      expect(await currentTeamIdOf(w, kid.registrationId)).toBeNull();
      const spots = await spotsOf(w, kid.registrationId);
      expect(spots.filter((p) => p.ended_at === null)).toEqual([]);
      if (add.status === 200)
        expect(spots.map((p) => p.end_reason)).toEqual(["registration_ended"]);
      else expect(spots).toEqual([]);
    }
    // the withdrawn registrations are off every roster
    expect((await divisionRoster(x.a, x.o, x.s, x.rw.division[D34] as string)).players).toEqual([]);
  });

  it("a put-on while another admin moves the division: the child is never on a team of a division it is not in", {
    timeout: 180_000,
  }, async () => {
    const x = await twoAdmins("rr-move");
    const navy = x.rw.team[NAVY] as string;
    const kid = await enrol(w, x.rw, x.guardian, {
      first: "Ella",
      last: "Brooks",
      grade: "3",
      division: D34,
    });
    const rid = kid.registrationId;
    for (let i = 0; i < 12; i++) {
      const v = await versionOf(x.a, x.o, x.s, rid);
      const [put, move] = await Promise.all([
        setTeam(x.a, x.o, x.s, rid, v, navy),
        x.b.post(`${registrationUrl(x.o, x.s, rid)}/division`, {
          expectedVersion: v,
          divisionId: x.rw.division["5th"],
        }),
      ]);
      // both carry version v: exactly one of them lands
      expect(
        [put.status, move.status].sort(),
        `${JSON.stringify(put.body)} ${JSON.stringify(move.body)}`,
      ).toEqual([200, 409]);
      const rows = await w.sql<{ team_division: string | null; division_id: string | null }>(
        `select t.division_id as team_division, r.division_id
           from app.season_registration r left join app.team t on t.id = r.team_id where r.id = $1::uuid`,
        [rid],
      );
      const row = rows[0] as { team_division: string | null; division_id: string | null };
      expect(row.team_division === null || row.team_division === row.division_id).toBe(true);
      // restore: no team (if any) and back to 3rd-4th
      const cur = await currentTeamIdOf(w, rid);
      if (cur) await setTeamOk(x.a, x.o, x.s, rid, await versionOf(x.a, x.o, x.s, rid), null);
      if (row.division_id !== x.rw.division[D34]) {
        const back = await x.b.post(`${registrationUrl(x.o, x.s, rid)}/division`, {
          expectedVersion: await versionOf(x.a, x.o, x.s, rid),
          divisionId: x.rw.division[D34],
        });
        expect(back.status, JSON.stringify(back.body)).toBeLessThan(300);
      }
    }
  });
});
