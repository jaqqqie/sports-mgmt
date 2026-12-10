// areas: staff
/**
 * [SC-007, FR-011, FR-022] A team never has two head coaches, including under concurrent changes: 20 rounds of two
 * admins racing for one head slot, by position change (same expected head) and by assignment (team with no head).
 * Exactly one writer wins per race; the other is 409 edit_conflict or position_taken. Tests-first: routes/staff.ts and
 * migrations 36-46 do not exist yet.
 */
import { randomUUID } from "node:crypto";
import type { TeamStaffEntry } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { addCoAdminWithMfa, coachUser, staffWorld, teamStaffOf, teamStaffUrl } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

const ROUNDS = 20;
const codeOf = (r: { body: unknown } | undefined): string =>
  ((r?.body ?? {}) as { error?: { code: string } }).error?.code ?? "none";
type Member = Extract<TeamStaffEntry, { kind: "member" }>;
const members = (e: TeamStaffEntry[]) => e.filter((x): x is Member => x.kind === "member");

describe("[SC-007] 20 rounds, two admins, one head slot", () => {
  it("never two heads, exactly one winner per race (position change, then assignment)", async () => {
    const sw = await staffWorld(w, "race");
    const o = sw.org.orgId;
    const dana = sw.admin;
    const marcus = await w.signIn("race-marcus");
    await addCoAdminWithMfa(dana, o, marcus);
    const t1 = sw.team["3rd–4th Navy"] as string;
    const t2 = sw.team["3rd–4th Gold"] as string;
    const h = await coachUser(w, dana, sw, t1, "head", "race-h");
    const x = await coachUser(w, dana, sw, t1, "assistant", "race-x");
    const y = await coachUser(w, dana, sw, t1, "assistant", "race-y");
    const heads = async (team: string) =>
      Number(
        (
          await w.sql<{ n: number }>(
            "select count(*)::int as n from app.team_assignment where team_id = $1 and position = 'head' and status = 'active'",
            [team],
          )
        )[0]?.n,
      );
    const statuses: number[][] = [];

    for (let round = 0; round < ROUNDS; round++) {
      // A: two position changes with the same expected head
      const now = members(await teamStaffOf(dana, o, sw.seasonId, t1));
      const head = now.find((m) => m.position === "head") as Member;
      const [p, q] = now.filter((m) => m.position === "assistant") as [Member, Member];
      const change = (who: typeof dana, m: Member) =>
        who.post(`${teamStaffUrl(o, sw.seasonId, t1)}/${m.assignmentId}/position`, {
          expectedVersion: m.version,
          position: "head",
          expectedHeadAssignmentId: head.assignmentId,
        });
      const a = await Promise.all([change(dana, p), change(marcus, q)]);
      const aStatus = a.map((r) => r.status).sort();
      expect(
        aStatus,
        `round ${round} A ${JSON.stringify(a.map((r) => r.body).map((b) => (b as { error?: { code: string } }).error?.code))}`,
      ).toEqual([200, 409]);
      const loserA = a.find((r) => r.status === 409);
      expect(["edit_conflict", "position_taken"]).toContain(codeOf(loserA));
      expect(await heads(t1), `round ${round} A heads`).toBe(1);

      // B: two assignments of staff from team 1 to a team with no head
      const assign = (who: typeof dana, adultId: string) =>
        who.post(teamStaffUrl(o, sw.seasonId, t2), {
          id: randomUUID(),
          adultId,
          roleKey: "coach",
          position: "head",
        });
      const b = await Promise.all([assign(dana, x.coach.userId), assign(marcus, y.coach.userId)]);
      expect(b.map((r) => r.status).sort(), `round ${round} B`).toEqual([201, 409]);
      const loserB = b.find((r) => r.status === 409);
      expect(["edit_conflict", "position_taken"]).toContain(codeOf(loserB));
      expect(await heads(t2), `round ${round} B heads`).toBe(1);
      expect(await heads(t1), `round ${round} B heads on t1`).toBe(1);
      statuses.push([...aStatus, ...b.map((r) => r.status).sort()]);

      // reset team 2: take the winner off it again
      const on2 = members(await teamStaffOf(dana, o, sw.seasonId, t2));
      expect(on2).toHaveLength(1);
      const un = await dana.post(
        `${teamStaffUrl(o, sw.seasonId, t2)}/${(on2[0] as Member).assignmentId}/remove`,
        { expectedVersion: (on2[0] as Member).version },
      );
      expect(un.status, JSON.stringify(un.body)).toBe(200);
    }
    expect(statuses).toHaveLength(ROUNDS);
    expect(await heads(t1)).toBe(1);
    expect(await heads(t2)).toBe(0);
    void h;
  }, 180_000);
});
