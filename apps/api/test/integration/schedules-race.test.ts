// areas: schedules
/**
 * [FR-006, ADR 0014, US3-8, US4, research R19/R20] Races, fifty parallel pairs each:
 *  1. the admin and the head coach change one practice at once, both with version 1: exactly one 200 and one 409 `edit_conflict` per pair, one
 *     version bump, one audit entry, the coach's 409 carries `changedBy: null` unless the coach was the winner (R24);
 *  2. the same `addId` sent twice at once: exactly one 201 and one 200 `replayed: true`, one set of events, one audit entry.
 * The pairs run in blocks of ten, one test per block, so each test stays well inside the 15 s limit (010's race file raised it to 180 s
 * for fifty sequential rounds; a failure under load is a lock or a loop to find, not a timeout to raise).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addCoaches,
  addEvents,
  addOk,
  adminScope,
  type Coaches,
  changeEvent,
  coachScope,
  errorOf,
  eventAudit,
  eventRows,
  NAVY,
  repeatBody,
  type ScheduleWorld,
  scheduleWorld,
  WHITE,
} from "./_schedule-util.js";
import { shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // Hundreds of requests from three people: a fast clock keeps the default rate limit out of the way (as rosters-race, staff-race).
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

const PAIRS = 50;
const BLOCK = 10;
let sw: ScheduleWorld;
let luis: NonNullable<Coaches["luis"]>;
let practiceIds: string[] = [];

beforeAll(async () => {
  sw = await scheduleWorld(w, "srace", { teams: [NAVY, WHITE] });
  luis = (await addCoaches(w, sw, "srace", ["luis"])).luis as NonNullable<Coaches["luis"]>;
  // fifty practices: fifty consecutive days, every weekday picked
  const r = await addOk(
    sw.admin,
    adminScope(sw, sw.team[NAVY] as string),
    repeatBody({
      firstDate: shiftIso(sw.today, 2),
      untilDate: shiftIso(sw.today, 2 + PAIRS - 1),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    }),
  );
  expect(r.out.added.count).toBe(PAIRS);
  practiceIds = r.out.eventIds;
}, 120_000);

describe("[FR-006, US3-8, US4] the admin and the head coach change one practice at once: fifty pairs", () => {
  for (let b = 0; b < PAIRS / BLOCK; b++) {
    it(`pairs ${b * BLOCK + 1}-${(b + 1) * BLOCK}: exactly one 200 and one 409 edit_conflict each; one bump, one audit entry`, async () => {
      const navy = sw.team[NAVY] as string;
      for (let i = b * BLOCK; i < (b + 1) * BLOCK; i++) {
        const id = practiceIds[i] as string;
        const changedBefore = (await eventAudit(w, sw.seasonId, "team\\_event.changed")).filter(
          (a) => a.team_event_ids?.includes(id),
        ).length;
        const [ra, rc] = await Promise.all([
          changeEvent(sw.admin, adminScope(sw, navy), id, 1, { location: "Admin's field" }),
          changeEvent(luis, coachScope(navy), id, 1, { location: "Coach's field" }),
        ]);
        expect(
          [ra.status, rc.status].sort(),
          `${JSON.stringify(ra.body)} ${JSON.stringify(rc.body)}`,
        ).toEqual([200, 409]);
        const loser = ra.status === 409 ? ra : rc;
        expect(errorOf(loser).code).toBe("edit_conflict");
        expect(errorOf(loser)).not.toHaveProperty("conflict.current");
        if (loser === rc) {
          // the coach lost to the admin: a coach is never told who changed it unless it was them (R24)
          expect(errorOf(loser).conflict?.changedBy ?? null).toBeNull();
        } else {
          // the admin lost to the coach: admins may see the name
          expect(errorOf(loser).conflict?.changedBy).toMatchObject({ isMe: false });
        }
        const winnerLocation = ra.status === 200 ? "Admin's field" : "Coach's field";
        const row = (await eventRows(w, navy)).find((r) => r.id === id);
        expect(row?.version).toBe(2);
        const location = (
          await w.sql<{ location: string }>(
            "select location from app.team_event where id = $1::uuid",
            [id],
          )
        )[0]?.location;
        expect(location).toBe(winnerLocation);
        const changedAfter = (await eventAudit(w, sw.seasonId, "team\\_event.changed")).filter(
          (a) => a.team_event_ids?.includes(id),
        ).length;
        expect(changedAfter).toBe(changedBefore + 1);
      }
    });
  }
});

describe("[FR-006, ADR 0014] the same addId sent twice at once: fifty pairs", () => {
  const added: { addId: string; ids: string[] }[] = [];
  for (let b = 0; b < PAIRS / BLOCK; b++) {
    it(`pairs ${b * BLOCK + 1}-${(b + 1) * BLOCK}: one 201 and one 200 replayed with the same ids; one set of events, one audit entry`, async () => {
      const team = sw.team[WHITE] as string;
      const scope = adminScope(sw, team);
      for (let i = b * BLOCK; i < (b + 1) * BLOCK; i++) {
        // two consecutive days per pair: a repeat of two practices
        const body = repeatBody({
          firstDate: shiftIso(sw.today, 2 + 2 * i),
          untilDate: shiftIso(sw.today, 3 + 2 * i),
          weekdays: [1, 2, 3, 4, 5, 6, 7],
        });
        const [r1, r2] = await Promise.all([
          addEvents(sw.admin, scope, body),
          addEvents(sw.admin, scope, body),
        ]);
        expect(
          [r1.status, r2.status].sort(),
          `${JSON.stringify(r1.body)} ${JSON.stringify(r2.body)}`,
        ).toEqual([200, 201]);
        const created = r1.status === 201 ? r1 : r2;
        const replay = r1.status === 201 ? r2 : r1;
        const c = created.body as { replayed: boolean; eventIds: string[] };
        const p = replay.body as { replayed: boolean; eventIds: string[] };
        expect(c.replayed).toBe(false);
        expect(p.replayed).toBe(true);
        expect(p.eventIds).toEqual(c.eventIds);
        expect(c.eventIds).toHaveLength(2);
        added.push({ addId: body.addId as string, ids: c.eventIds });
      }
    });
  }

  it("at the end: 100 events (one set per pair), 50 audit entries, no event twice", async () => {
    const team = sw.team[WHITE] as string;
    const rows = await eventRows(w, team);
    expect(rows).toHaveLength(2 * PAIRS);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2 * PAIRS);
    const entries = (await eventAudit(w, sw.seasonId, "team\\_event.added")).filter(
      (a) => a.team_id === team,
    );
    expect(entries).toHaveLength(PAIRS);
    expect(entries.every((e) => e.team_event_ids?.length === 2)).toBe(true);
    expect(added).toHaveLength(PAIRS);
  });
});
