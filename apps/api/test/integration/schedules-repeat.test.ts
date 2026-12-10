// areas: schedules
/**
 * [US1-4, FR-003, FR-006, FR-017, ADR 0014] Repeating practices and idempotent adds: 120 per save is accepted and 121 is refused with the
 * count; a repeat is all or nothing; the same body again is a replay (200, one audit entry); an `addId` already used in another org is 422;
 * past dates are refused; each practice of a repeat can be changed, cancelled and deleted alone afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addEvents,
  addOk,
  adminScope,
  cancelOk,
  changeOk,
  deleteOk,
  errorOf,
  eventAudit,
  eventRows,
  expectNoWrites,
  GOLD,
  gameBody,
  NAVY,
  practiceBody,
  previewOk,
  repeatBody,
  type ScheduleWorld,
  scheduleOk,
  scheduleWorld,
  WHITE,
} from "./_schedule-util.js";
import { shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

let sw: ScheduleWorld;
let other: ScheduleWorld;
const scopeOf = (team: string) => adminScope(sw, sw.team[team] as string);

beforeAll(async () => {
  sw = await scheduleWorld(w, "sr");
  other = await scheduleWorld(w, "sr-b", { teams: [NAVY] });
}, 120_000);

describe("[FR-003] the 120 limit", () => {
  it("120 practices in one save is accepted: 201, one audit entry listing all 120, one row each", async () => {
    // 120 consecutive days with every weekday picked: exactly 120 practices
    const rule = {
      firstDate: shiftIso(sw.today, 2),
      untilDate: shiftIso(sw.today, 121),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    };
    expect((await previewOk(sw.admin, scopeOf(WHITE), rule)).count).toBe(120);
    const { res, out } = await addOk(sw.admin, scopeOf(WHITE), repeatBody(rule));
    expect(res.status).toBe(201);
    expect(out).toMatchObject({
      added: { kind: "practice", count: 120, firstDate: rule.firstDate, lastDate: rule.untilDate },
      replayed: false,
    });
    expect(out.eventIds).toHaveLength(120);
    expect(new Set(out.eventIds).size).toBe(120);
    const rows = await eventRows(w, sw.team[WHITE] as string);
    expect(rows).toHaveLength(120);
    const audit = await eventAudit(w, sw.seasonId, "team\\_event.added");
    const mine = audit.filter((a) => a.team_id === sw.team[WHITE]);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.team_event_ids).toHaveLength(120);
  });

  it("121 is 422 untilDate 'too_many' with eventCount 121, from the preview as well as the add; nothing is written", async () => {
    const rule = {
      firstDate: shiftIso(sw.today, 2),
      untilDate: shiftIso(sw.today, 122), // 121 days
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    };
    const s = scopeOf(GOLD);
    expect(await previewOk(sw.admin, s, rule)).toMatchObject({ count: 121, issue: "too_many" });
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const res = await addEvents(sw.admin, s, repeatBody(rule));
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe("validation_failed");
      expect(errorOf(res).fields).toEqual({ untilDate: "too_many" });
      expect(errorOf(res).eventCount).toBe(121);
    });
    expect(await eventRows(w, sw.team[GOLD] as string)).toEqual([]);
  });
});

describe("[FR-003, FR-006] all or nothing", () => {
  it("a repeat whose first date has passed is 422 firstDate 'past' and adds none of its later dates; a single add in the past is 422 date 'past'", async () => {
    const s = scopeOf(GOLD);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const rep = await addEvents(
        sw.admin,
        s,
        repeatBody({
          firstDate: shiftIso(sw.today, -5),
          untilDate: shiftIso(sw.today, 5),
          weekdays: [1, 2, 3, 4, 5, 6, 7],
        }),
      );
      expect(rep.status, JSON.stringify(rep.body)).toBe(422);
      expect(errorOf(rep).fields).toEqual({ firstDate: "past" });
      const single = await addEvents(sw.admin, s, practiceBody(shiftIso(sw.today, -1)));
      expect(single.status, JSON.stringify(single.body)).toBe(422);
      expect(errorOf(single).fields).toEqual({ date: "past" });
      const game = await addEvents(sw.admin, s, gameBody(shiftIso(sw.today, -2)));
      expect(game.status).toBe(422);
      expect(errorOf(game).fields).toEqual({ date: "past" });
    });
    expect(await eventRows(w, sw.team[GOLD] as string)).toEqual([]);
    // the same team accepts the same pattern from a date to come: the refusal was about the past, not the body
    const ok = await addOk(
      sw.admin,
      s,
      repeatBody({
        firstDate: shiftIso(sw.today, 2),
        untilDate: shiftIso(sw.today, 6),
        weekdays: [1, 2, 3, 4, 5, 6, 7],
      }),
    );
    expect(ok.out.added.count).toBe(5);
    expect(await eventRows(w, sw.team[GOLD] as string)).toHaveLength(5);
  });

  it("a repeat is for practices only: a game with a repeat is 422 and writes nothing", async () => {
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const res = await addEvents(
        sw.admin,
        scopeOf(NAVY),
        gameBody(sw.plan.firstSat, {
          repeat: {
            firstDate: sw.plan.firstSat,
            untilDate: shiftIso(sw.plan.firstSat, 14),
            weekdays: [6],
          },
          date: undefined,
        }),
      );
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(Object.keys(errorOf(res).fields ?? {})).toContain("repeat");
    });
  });
});

describe("[FR-006, ADR 0014] adds are idempotent on the app's addId", () => {
  it("the same body again is 200 replayed with the same event ids, no new row, no second audit entry", async () => {
    const s = scopeOf(NAVY);
    const body = repeatBody({
      firstDate: sw.plan.firstTue,
      untilDate: shiftIso(sw.plan.firstTue, 9),
      weekdays: [2, 4],
    });
    const first = await addOk(sw.admin, s, body);
    expect(first.res.status).toBe(201);
    expect(first.out).toMatchObject({ replayed: false, added: { count: 4 } });
    const audit = () => eventAudit(w, sw.seasonId, "team\\_event.added");
    const auditBefore = (await audit()).length;
    const again = await addOk(sw.admin, s, body);
    expect(again.res.status).toBe(200);
    expect(again.out).toEqual({ ...first.out, replayed: true });
    expect(await eventRows(w, sw.team[NAVY] as string)).toHaveLength(4);
    expect((await audit()).length).toBe(auditBefore);
  });

  it("a single add replays too: the event id is the addId, and a second save changes nothing", async () => {
    const s = scopeOf(NAVY);
    const body = gameBody(sw.plan.firstSat);
    const first = await addOk(sw.admin, s, body);
    expect(first.res.status).toBe(201);
    expect(first.out.eventIds).toEqual([body.addId]);
    const again = await addOk(sw.admin, s, body);
    expect(again.res.status).toBe(200);
    expect(again.out.replayed).toBe(true);
    expect(again.out.eventIds).toEqual([body.addId]);
    expect((await scheduleOk(sw.admin, s)).upcoming.filter((e) => e.kind === "game")).toHaveLength(
      1,
    );
  });

  it("the same addId in another org is 422 and writes nothing there (and nothing is revealed about the first org's events)", async () => {
    const body = practiceBody(sw.plan.firstTue);
    const first = await addOk(sw.admin, scopeOf(WHITE), { ...body, date: shiftIso(sw.today, 130) });
    expect(first.res.status).toBe(201);
    const os = adminScope(other, other.team[NAVY] as string);
    await expectNoWrites(w, [other.org.orgId], async () => {
      const res = await addEvents(other.admin, os, { ...body, date: other.plan.firstTue });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
      expect(errorOf(res).code).toBe("validation_failed");
      expect(JSON.stringify(res.body)).not.toContain(sw.org.orgId);
      expect(JSON.stringify(res.body)).not.toContain(first.out.eventIds[0] as string);
    });
    expect(await eventRows(w, other.team[NAVY] as string)).toEqual([]);
  });
});

describe("[FR-003] each practice of a repeat is its own event", () => {
  it("one practice can be changed, another cancelled and another deleted; the rest keep their version and values", async () => {
    const s = scopeOf(NAVY);
    const rep = await addOk(
      sw.admin,
      s,
      repeatBody({
        firstDate: shiftIso(sw.plan.firstTue, 70),
        untilDate: shiftIso(sw.plan.firstTue, 79),
        weekdays: [2, 4],
      }),
    );
    const [a, b, c, d] = rep.out.eventIds as [string, string, string, string];
    expect(
      await changeOk(sw.admin, s, a, 1, { location: "Elsewhere Field", startTime: "17:30" }),
    ).toBe(2);
    await cancelOk(sw.admin, s, b, 1, "heat");
    await deleteOk(sw.admin, s, c, 1);
    const rows = await eventRows(w, sw.team[NAVY] as string);
    const mine = Object.fromEntries(
      rows.filter((r) => [a, b, c, d].includes(r.id)).map((r) => [r.id, r]),
    );
    expect(mine[a]?.version).toBe(2);
    expect(mine[b]).toMatchObject({ version: 2, cancelled: true });
    expect(mine[c]).toBeUndefined();
    expect(mine[d]).toMatchObject({ version: 1, cancelled: false });
    const page = await scheduleOk(sw.admin, s);
    const shown = (id: string) => page.upcoming.find((e) => e.id === id);
    expect(shown(a)).toMatchObject({ location: "Elsewhere Field", startTime: "17:30" });
    expect(shown(d)).toMatchObject({
      location: "Boerne City Park, Field 3",
      startTime: "18:00",
      changed: null,
    });
  });
});
