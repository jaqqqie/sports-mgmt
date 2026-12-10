// areas: schedules
/**
 * [US1, US2, SC-004, FR-001..FR-004, FR-015, FR-017, US1-7] The admin's side of the schedule: the Schedule card's counts, the repeat preview,
 * the "Changed: was" mark, urgency, the location chips, the refusals as 422 `fields`, an archived team or season, and the season schedule
 * (order, filters, counts following filters, `past=true`, paging over 200 rows, summary). Dates are relative to the org's today (the
 * spec's Sep 6, 2027 example is rebuilt by `navyPlan`). Each negative case is paired with a positive control through `expectHidden`.
 */
import { ScheduleEvent } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { addOfficeRole } from "./_office.js";
import {
  addEvents,
  addFamilies,
  addOk,
  adminScope,
  CHAMPION,
  cancelEvent,
  cancelOk,
  changeEvent,
  changeOk,
  D34,
  deleteEvent,
  detailOk,
  errorOf,
  eventForm,
  expectHidden,
  expectNoWrites,
  type Families,
  formOk,
  GOLD,
  gameBody,
  NAVY,
  type NavySeed,
  noticePage,
  PARK3,
  PARK4,
  pastEvent,
  practiceBody,
  preview,
  previewOk,
  repeatBody,
  type ScheduleWorld,
  scheduleNotices,
  scheduleOk,
  scheduleWorld,
  seasonSchedule,
  seasonScheduleOk,
  seasonSummary,
  seedGold,
  seedNavy,
  soonSlot,
  summaryOk,
  TIVY,
  teamSchedule,
  WHITE,
} from "./_schedule-util.js";
import { enrollMfa, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const HOOK = 240_000;

// ===================================================================================================================
// US1: the team page's Schedule card and Add event
// ===================================================================================================================
describe("US1: an admin puts a team's games and practices on the schedule", () => {
  let sw: ScheduleWorld;
  let fam: Families;
  let navy: NavySeed;
  let nScope: ReturnType<typeof adminScope>;
  let gScope: ReturnType<typeof adminScope>;
  let goldGameId: string;

  beforeAll(async () => {
    sw = await scheduleWorld(w, "so1");
    fam = await addFamilies(w, sw, "so1");
    nScope = adminScope(sw, sw.team[NAVY] as string);
    gScope = adminScope(sw, sw.team[GOLD] as string);
    navy = await seedNavy(sw);
    goldGameId = (await seedGold(sw)).gameId;
  }, HOOK);

  it("[SC-004, US1-1, FR-017] Navy's card: 28 to come, 9 games, one cancelled; every upcoming event parses with the strict ScheduleEvent", async () => {
    const page = await scheduleOk(sw.admin, nScope);
    // 20 practices + 9 games = 29 events to come; the first Thursday is cancelled: 29 - 1 = 28 (spec US1-1, SC-004)
    expect(page.counts).toEqual({ toCome: 28, gamesToCome: 9, cancelledToCome: 1, past: 0 });
    expect(page.upcoming).toHaveLength(29);
    for (const e of page.upcoming) expect(() => ScheduleEvent.parse(e)).not.toThrow();
    const cancelled = page.upcoming.find((e) => e.id === navy.cancelledId);
    expect(cancelled?.cancelled).toEqual({ reason: "lightning", reasonText: null });
    expect(page.upcoming.every((e) => !e.ended)).toBe(true);
    expect(page.past).toBeNull();
    expect(page.can).toEqual({ addGame: true, addPractice: true });
    expect(page.today).toBe(sw.today);
    expect(page.team).toMatchObject({ id: sw.team[NAVY], name: NAVY, archived: false });
    expect(page.season).toMatchObject({
      id: sw.seasonId,
      startDate: sw.startDate,
      archived: false,
    });
    // oldest first
    const keys = page.upcoming.map((e) => `${e.date} ${e.startTime}`);
    expect([...keys].sort()).toEqual(keys);
  });

  it("[SC-004, FR-017, US1-AS4] the repeat preview reads 20 practices with the server's first and last dates, and writes nothing", async () => {
    const before = (await scheduleOk(sw.admin, nScope)).counts;
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const out = await previewOk(sw.admin, nScope, {
        firstDate: sw.plan.firstTue,
        untilDate: sw.plan.untilDate,
        weekdays: [2, 4],
      });
      // ten Tuesdays and ten Thursdays, first date a Tuesday, last a Thursday (navyPlan)
      expect(out).toEqual({
        count: 20,
        firstDate: sw.plan.firstTue,
        lastDate: sw.plan.untilDate,
        issue: null,
      });
    });
    expect((await scheduleOk(sw.admin, nScope)).counts).toEqual(before);
  });

  it("[FR-003, FR-017] the preview names the issue and still counts: 7 days a week over 18 weeks is too_many with the count", async () => {
    const out = await previewOk(sw.admin, nScope, {
      firstDate: sw.plan.firstTue,
      untilDate: shiftIso(sw.plan.firstTue, 125),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    });
    // 126 consecutive days, every weekday picked: 126 practices, more than the 120 allowed
    expect(out).toMatchObject({ count: 126, issue: "too_many" });
  });

  it("[SC-004, US3] Gold's moved game reads 'Changed: was 10:00' and nothing else on Gold is marked", async () => {
    const page = await scheduleOk(sw.admin, gScope);
    const game = page.upcoming.find((e) => e.id === goldGameId);
    expect(game).toMatchObject({
      kind: "game",
      startTime: "11:00",
      homeAway: "away",
      location: TIVY,
    });
    expect(game?.changed).toEqual({ was: { startTime: "10:00" } });
    expect(page.upcoming.filter((e) => e.id !== goldGameId).every((e) => e.changed === null)).toBe(
      true,
    );
  });

  it("[US1-2, FR-004] event-form: the org's locations, most used first; both add buttons for an admin", async () => {
    const form = await formOk(sw.admin, nScope);
    // Field 3: 20 practices; Champion: 9 games; Field 4: 4 practices; Tivy: 1 game (the org's own events only)
    expect(form.locations).toEqual([PARK3, CHAMPION, PARK4, TIVY]);
    expect(form.can).toEqual({ addGame: true, addPractice: true });
    expect(form.team).toMatchObject({ id: sw.team[NAVY], name: NAVY });
    expect(form.today).toBe(sw.today);
  });

  it("[US1-5, US1-6, FR-002] refusals are 422 with the field named, whatever the app shows; nothing is written", async () => {
    const outside = shiftIso(sw.endDate, 1);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const cases: [string, Record<string, unknown>, string, string][] = [
        [
          "until after the season ends",
          repeatBody({ firstDate: sw.plan.firstTue, untilDate: outside, weekdays: [2] }),
          "untilDate",
          "after_season_end",
        ],
        [
          "first date before the season starts",
          repeatBody({
            firstDate: shiftIso(sw.startDate, -1),
            untilDate: sw.plan.firstTue,
            weekdays: [2],
          }),
          "firstDate",
          "before_season_start",
        ],
        [
          "until before the first date",
          repeatBody({
            firstDate: sw.plan.untilDate,
            untilDate: sw.plan.firstTue,
            weekdays: [2],
          }),
          "untilDate",
          "before_first",
        ],
        [
          "no picked day falls in the range",
          repeatBody({ firstDate: sw.plan.firstTue, untilDate: sw.plan.firstTue, weekdays: [7] }),
          "weekdays",
          "no_dates",
        ],
        [
          "end not after start",
          practiceBody(sw.plan.firstTue, { startTime: "19:00", endTime: "18:00" }),
          "endTime",
          "before_start",
        ],
        [
          "end equal to the start",
          practiceBody(sw.plan.firstTue, { startTime: "18:00", endTime: "18:00" }),
          "endTime",
          "before_start",
        ],
        [
          "arrive after the start",
          gameBody(sw.plan.firstSat, { arriveTime: "09:30" }),
          "arriveTime",
          "after_start",
        ],
        ["date outside the season", practiceBody(outside), "date", "outside_season"],
      ];
      for (const [name, body, field, reason] of cases) {
        const res = await addEvents(sw.admin, nScope, body);
        expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(422);
        expect(errorOf(res).code).toBe("validation_failed");
        expect(errorOf(res).fields?.[field], name).toBe(reason);
      }
    });
  });

  it("[US1-6] a game without an opponent or Home/Away, and a practice with one, are 422 naming the field", async () => {
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const noOpp = gameBody(sw.plan.firstSat);
      delete noOpp.opponent;
      const r1 = await addEvents(sw.admin, nScope, noOpp);
      expect(r1.status).toBe(422);
      expect(Object.keys(errorOf(r1).fields ?? {})).toContain("opponent");
      const noHa = gameBody(sw.plan.firstSat);
      delete noHa.homeAway;
      const r2 = await addEvents(sw.admin, nScope, noHa);
      expect(r2.status).toBe(422);
      expect(Object.keys(errorOf(r2).fields ?? {})).toContain("homeAway");
      const r3 = await addEvents(
        sw.admin,
        nScope,
        practiceBody(sw.plan.firstTue, { opponent: "X" }),
      );
      expect(r3.status).toBe(422);
      expect(Object.keys(errorOf(r3).fields ?? {})).toContain("opponent");
    });
  });

  it("[US1-3, FR-014] a non-urgent cancel (more than 24 hours ahead) moves the card's counts and sends a notice that is not urgent", async () => {
    const id = navy.practiceIds[2] as string; // the second Tuesday: at least a week out
    expect((await detailOk(sw.admin, nScope, id)).withinDay).toBe(false);
    await cancelOk(sw.admin, nScope, id, 1, "weather");
    const page = await scheduleOk(sw.admin, nScope);
    // 28 to come before; one more cancelled: 27; the card still lists it, struck through
    expect(page.counts).toEqual({ toCome: 27, gamesToCome: 9, cancelledToCome: 2, past: 0 });
    expect(page.upcoming.find((e) => e.id === id)?.cancelled).toEqual({
      reason: "weather",
      reasonText: null,
    });
    const mine = (await scheduleNotices(fam.alice)).filter(
      (n) => n.kind === "schedule_event_cancelled" && n.params.cancelReason === "weather",
    );
    expect(mine).toHaveLength(1); // Ann and Ben are both on Navy: one notice, not two
    expect(mine[0]?.urgent).toBe(false);
    expect((await noticePage(fam.alice)).pinned ?? []).toEqual([]);
  });

  it("[US3-6, FR-015] urgency, on a separate event that starts within 24 hours: withinDay, the notice is urgent and pinned", async () => {
    const slot = soonSlot();
    const added = await addOk(
      sw.admin,
      gScope,
      practiceBody(slot.date, {
        startTime: slot.startTime,
        endTime: slot.endTime,
        location: PARK4,
      }),
    );
    const id = added.out.eventIds[0] as string;
    const detail = await detailOk(sw.admin, gScope, id);
    expect(detail.withinDay).toBe(true);
    await cancelOk(sw.admin, gScope, id, 1, "lightning");
    const page = await noticePage(fam.priya);
    const urgent = (await scheduleNotices(fam.priya)).filter(
      (n) => n.kind === "schedule_event_cancelled" && n.urgent === true,
    );
    expect(urgent).toHaveLength(1);
    expect((page.pinned ?? []).map((n) => n.id)).toEqual([(urgent[0] as { id: string }).id]);
    expect(page.items.map((n) => n.id)).not.toContain((urgent[0] as { id: string }).id);
    // adding is never urgent
    const adds = (await scheduleNotices(fam.priya)).filter(
      (n) => n.kind === "schedule_event_added",
    );
    expect(adds.length).toBeGreaterThanOrEqual(1);
    expect(adds.every((n) => n.urgent === false)).toBe(true);
  });

  it("[US1-7, FR-005] an archived team: read-only card (both can flags false) and every write is 409 team_archived", async () => {
    const sx = await scheduleWorld(w, "so1-arch", { teams: [WHITE, GOLD] });
    const t = adminScope(sx, sx.team[WHITE] as string);
    const added = await addOk(sx.admin, t, practiceBody(sx.plan.firstTue));
    const id = added.out.eventIds[0] as string;
    await cancelOk(sx.admin, t, id, 1, "weather"); // only cancelled events let a team archive
    const arch = await sx.admin.post(`${t.base}/archive`, { expectedVersion: 1 });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);

    const page = await scheduleOk(sx.admin, t);
    expect(page.team.archived).toBe(true);
    expect(page.can).toEqual({ addGame: false, addPractice: false });
    const d = await detailOk(sx.admin, t, id);
    expect(d.can).toEqual({ edit: false, cancel: false, delete: false });
    await expectNoWrites(w, [sx.org.orgId], async () => {
      for (const res of [
        await addEvents(sx.admin, t, practiceBody(sx.plan.firstTue)),
        await changeEvent(sx.admin, t, id, 2, { location: "Elsewhere" }),
        await cancelEvent(sx.admin, t, id, 2, "heat"),
        await deleteEvent(sx.admin, t, id, 2),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("team_archived");
      }
    });
  });

  it("[US1-7, US6-4, FR-005] an archived season stays readable; no add, change, cancel or delete is accepted (409 season_archived)", async () => {
    const sx = await scheduleWorld(w, "so1-sarch", { teams: [GOLD] });
    const t = adminScope(sx, sx.team[GOLD] as string);
    const id = (await addOk(sx.admin, t, practiceBody(sx.plan.firstTue))).out.eventIds[0] as string;
    const season = await sx.admin.get<{ version: number }>(
      `/v1/admin/orgs/${sx.org.orgId}/seasons/${sx.seasonId}`,
    );
    const arch = await sx.admin.post(
      `/v1/admin/orgs/${sx.org.orgId}/seasons/${sx.seasonId}/archive`,
      {
        expectedVersion: season.body.version,
      },
    );
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);

    const page = await scheduleOk(sx.admin, t);
    expect(page.season.archived).toBe(true);
    expect(page.upcoming.map((e) => e.id)).toEqual([id]);
    expect(page.can).toEqual({ addGame: false, addPractice: false });
    expect((await detailOk(sx.admin, t, id)).can).toEqual({
      edit: false,
      cancel: false,
      delete: false,
    });
    expect((await seasonScheduleOk(sx.admin, sx)).items.map((e) => e.id)).toEqual([id]);
    await expectNoWrites(w, [sx.org.orgId], async () => {
      for (const res of [
        await addEvents(sx.admin, t, practiceBody(sx.plan.firstTue)),
        await changeEvent(sx.admin, t, id, 1, { location: "Elsewhere" }),
        await cancelEvent(sx.admin, t, id, 1, "heat"),
        await deleteEvent(sx.admin, t, id, 1),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("season_archived");
      }
    });
  });

  it("[US1-1, FR-008] a registrar sees no schedule: 404 on the card, the form, the preview and the add, with the admin's control on each", async () => {
    const priya = await w.signIn("so1-registrar");
    await addOfficeRole(sw, priya, "registrar");
    await enrollMfa(priya);
    const rule = { firstDate: sw.plan.firstTue, untilDate: sw.plan.untilDate, weekdays: [2, 4] };
    await expectNoWrites(w, [sw.org.orgId], async () => {
      expectHidden(await teamSchedule(priya, nScope), await teamSchedule(sw.admin, nScope));
      expectHidden(await eventForm(priya, nScope), await teamSchedule(sw.admin, nScope));
      expectHidden(await preview(priya, nScope, rule), await teamSchedule(sw.admin, nScope));
      expectHidden(
        await addEvents(priya, nScope, practiceBody(sw.plan.firstTue)),
        await teamSchedule(sw.admin, nScope),
      );
      expectHidden(await seasonSchedule(priya, sw), await seasonSchedule(sw.admin, sw));
      expectHidden(await seasonSummary(priya, sw), await seasonSchedule(sw.admin, sw));
    });
  });
});

// ===================================================================================================================
// US2: the season schedule
// ===================================================================================================================
describe("US2: an admin sees every team's schedule for the season", () => {
  let sw: ScheduleWorld;
  let priya: Actor;
  let navy: NavySeed;
  let fifth: string;
  const FIFTH = "5th Navy";
  let toCome: number;

  beforeAll(async () => {
    sw = await scheduleWorld(w, "so2", { teams: [NAVY, GOLD, WHITE, FIFTH] });
    fifth = sw.team[FIFTH] as string;
    navy = await seedNavy(sw);
    await seedGold(sw);
    // two blocks of 120 practices (every day for 120 days from two days out) put 240 more events on Gold and White: the list is longer than one page of 200
    const block = {
      firstDate: shiftIso(sw.today, 2),
      untilDate: shiftIso(sw.today, 121),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    };
    for (const team of [GOLD, WHITE]) {
      const r = await addOk(
        sw.admin,
        adminScope(sw, sw.team[team] as string),
        repeatBody(block, { startTime: "17:00", endTime: "17:45" }),
      );
      expect(r.out.added.count).toBe(120);
    }
    await addOk(
      sw.admin,
      adminScope(sw, fifth),
      gameBody(sw.plan.firstSat, { startTime: "09:00" }),
    );
    priya = await w.signIn("so2-registrar");
    await addOfficeRole(sw, priya, "registrar");
    await enrollMfa(priya);
    // Navy 28 + Gold (1 game + 4 practices + 120) + White 120 + 5th Navy 1 = 274 to come, one of them (Navy's) cancelled and not counted
    toCome = 28 + 125 + 120 + 1;
  }, HOOK);

  const pageAll = async (query: Record<string, string> = {}) => {
    const items = [];
    let cursor: string | undefined;
    const sizes: number[] = [];
    let first: Awaited<ReturnType<typeof seasonScheduleOk>> | undefined;
    do {
      const page = await seasonScheduleOk(sw.admin, sw, cursor ? { ...query, cursor } : query);
      first ??= page;
      sizes.push(page.items.length);
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { items, sizes, first: first as NonNullable<typeof first> };
  };

  it("[US2-2, FR-017] the list is by day, then start, then team name; a page holds 200 rows and nextCursor pages the rest with no duplicate or gap", async () => {
    const { items, sizes, first } = await pageAll();
    // not cancelled to come + the cancelled ones that remain on the list (Navy's lightning practice)
    expect(items).toHaveLength(toCome + 1);
    expect(sizes).toEqual([200, toCome + 1 - 200]);
    expect(first.nextCursor).not.toBeNull();
    expect(new Set(items.map((e) => e.id)).size).toBe(items.length);
    const order = (e: (typeof items)[number]) => [
      e.date,
      e.startTime,
      e.team.name.toLowerCase(),
      e.team.name,
    ];
    for (let i = 1; i < items.length; i++) {
      const a = order(items[i - 1] as (typeof items)[number]);
      const b = order(items[i] as (typeof items)[number]);
      expect(a.join("\u0000") <= b.join("\u0000"), `${a} before ${b}`).toBe(true);
    }
    expect(items.every((e) => !e.ended)).toBe(true);
    // every row names its team and division
    const row = items.find((e) => e.id === navy.cancelledId);
    expect(row).toMatchObject({ team: { name: NAVY }, division: { name: D34 } });
    expect(row?.cancelled?.reason).toBe("lightning");
    expect(first.counts).toEqual({ toCome, cancelledToCome: 1, past: 0 });
    expect(first.season).toMatchObject({ id: sw.seasonId, archived: false });
    expect(first.today).toBe(sw.today);
  });

  it("[US2-3] the filters list every division and its teams (archived included) in one SQL order; counts follow the filters", async () => {
    const all = await seasonScheduleOk(sw.admin, sw);
    expect(all.divisions.map((d) => d.name)).toEqual(expect.arrayContaining([D34, "5th"]));
    const d34 = all.divisions.find((d) => d.name === D34);
    expect(d34?.teams.map((t) => t.name)).toEqual([GOLD, NAVY, WHITE]);

    const div = await seasonScheduleOk(sw.admin, sw, { divisionId: d34?.id });
    // 5th Navy's one game leaves the count: 274 - 1
    expect(div.counts).toEqual({ toCome: toCome - 1, cancelledToCome: 1, past: 0 });
    expect(div.items.some((e) => e.team.id === fifth)).toBe(false);

    const gold = await pageAll({ teamId: sw.team[GOLD] as string });
    expect(gold.items.every((e) => e.team.id === sw.team[GOLD])).toBe(true);
    // Gold: 1 game + 4 practices + 120, none cancelled
    expect(gold.first.counts).toEqual({ toCome: 125, cancelledToCome: 0, past: 0 });
    expect(gold.items).toHaveLength(125);

    const navyOnly = await seasonScheduleOk(sw.admin, sw, { teamId: sw.team[NAVY] as string });
    expect(navyOnly.counts).toEqual({ toCome: 28, cancelledToCome: 1, past: 0 });
    expect(navyOnly.items).toHaveLength(29);
  });

  it("[US2-1, FR-017] the summary is the season page's card: 274 to come, 1 cancelled", async () => {
    expect(await summaryOk(sw.admin, sw)).toEqual({ toCome, cancelledToCome: 1 });
  });

  it("[US2-3] past=true puts ended and to-come events in one list, oldest first; the counts stay to-come counts and `past` follows", async () => {
    const endedId = await pastEvent(w, sw, NAVY, { daysAgo: 3 });
    const { items, first } = await pageAll({ past: "true" });
    expect(items).toHaveLength(toCome + 2); // + the cancelled one still listed + the ended one
    expect(items[0]?.id).toBe(endedId);
    expect(items[0]?.ended).toBe(true);
    expect(items.slice(1).every((e) => !e.ended)).toBe(true);
    expect(first.counts).toEqual({ toCome, cancelledToCome: 1, past: 1 });
    // without past=true the ended event is not on the list
    const plain = await pageAll();
    expect(plain.items.map((e) => e.id)).not.toContain(endedId);
    expect(plain.first.counts.past).toBe(1);
  });

  it("[FR-008, US2] a registrar gets 404 on the season schedule, every filter and the summary (the admin reads each)", async () => {
    const control = await seasonSchedule(sw.admin, sw);
    expectHidden(await seasonSchedule(priya, sw), control);
    expectHidden(await seasonSchedule(priya, sw, { past: "true" }), control);
    expectHidden(await seasonSchedule(priya, sw, { teamId: sw.team[NAVY] as string }), control);
    expectHidden(await seasonSummary(priya, sw), control);
    expectHidden(await teamSchedule(priya, adminScope(sw, sw.team[NAVY] as string)), control);
  });
});

describe("[T090, Edge Cases] the same game on two teams is two events", () => {
  it("Navy and Gold each get their own event for the same game; changing one leaves the other unchanged", async () => {
    const sw = await scheduleWorld(w, "so-dup", { teams: [NAVY, GOLD] });
    const N = adminScope(sw, sw.team[NAVY] as string);
    const G = adminScope(sw, sw.team[GOLD] as string);
    const day = shiftIso(sw.today, 12);
    const body = gameBody(day);
    const onNavy = (await addOk(sw.admin, N, body)).out.eventIds[0] as string;
    // the same game, as a second save (its own addId: the same addId on another team is refused, T093)
    const onGold = (await addOk(sw.admin, G, gameBody(day))).out.eventIds[0] as string;
    expect(onNavy).not.toBe(onGold);
    expect((await scheduleOk(sw.admin, N)).upcoming.map((e) => e.id)).toEqual([onNavy]);
    expect((await scheduleOk(sw.admin, G)).upcoming.map((e) => e.id)).toEqual([onGold]);
    const goldBefore = (await scheduleOk(sw.admin, G)).upcoming[0];
    expect(await changeOk(sw.admin, N, onNavy, 1, { location: "Field 9" })).toBe(2);
    const goldAfter = (await scheduleOk(sw.admin, G)).upcoming[0];
    expect(goldAfter).toEqual(goldBefore);
    expect(goldAfter?.version).toBe(1);
    expect(goldAfter?.location).toBe(body.location);
    expect((await scheduleOk(sw.admin, N)).upcoming[0]?.location).toBe("Field 9");
  });
});
