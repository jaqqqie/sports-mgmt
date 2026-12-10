// areas: schedules, coach
/**
 * [SC-005, FR-008..FR-011, Principles I, II, V] Isolation across three orgs: the Chargers (hal) and the Mustangs (dana) in one league
 * (the Mustangs joined hal's league with `setOrgLeague`), and standalone Wimberley (pia). 0 events outside FR-008..FR-011 on every
 * endpoint; 0 writes from assistants, from other teams' coaches, or from a head coach on a game; 0 History for coaches and guardians;
 * every 200 body parses with the strict schemas (the helpers parse); an org admin passing another org's team id under his own org id is
 * refused. World: `isolationWorld()` in `_schedule-util.ts`, a copy of `rosters-isolation.test.ts`'s `world()` with coaches, a registrar,
 * a treasurer and a league admin.
 * Every refusal goes through `expectHidden`, so an unbuilt route (404 for everything) fails on its positive control, not by chance.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addEvents,
  adminScope,
  cancelEvent,
  changeEvent,
  childSchedules,
  childSchedulesOk,
  childScope,
  coachScope,
  deleteEvent,
  detailOk,
  eventDetail,
  eventForm,
  expectHidden,
  expectNoWrites,
  GOLD,
  gameBody,
  type IsolationWorld,
  isolationWorld,
  MUST_TEAM,
  NAVY,
  practiceBody,
  preview,
  repeatBody,
  scheduleOk,
  seasonSchedule,
  seasonScheduleOk,
  seasonSummary,
  summaryOk,
  teamSchedule,
} from "./_schedule-util.js";
import { shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
let x: IsolationWorld;
beforeAll(async () => {
  w = await createWorld();
  x = await isolationWorld(w);
}, 420_000);
afterAll(async () => {
  await w.close();
});

const halO = () => x.hal.org.orgId;
const mustO = () => x.must.org.orgId;
const wimO = () => x.wim.orgId;
const allOrgs = () => [halO(), mustO(), wimO()];
const navy = () => x.hal.team[NAVY] as string;
const gold = () => x.hal.team[GOLD] as string;
const mustTeam = () => x.must.team[MUST_TEAM] as string;
const halNavy = () => adminScope(x.hal, navy());
const mustScope = () => adminScope(x.must, mustTeam());
const wimScope = () => adminScope(x.wim, x.wim.team);
const ids = (xs: { id: string }[]) => xs.map((e) => e.id).sort();

describe("[SC-005, FR-008] each org's admin reads its own events and no one else's", () => {
  it("hal, dana and pia each read exactly the events of their own org on the season schedule, the team schedules and the summary", async () => {
    const hal = await seasonScheduleOk(x.hal.admin, x.hal);
    expect(ids(hal.items)).toEqual([x.ev.navyGame, x.ev.navyPractice, x.ev.goldPractice].sort());
    expect(hal.counts.toCome).toBe(3);
    const must = await seasonScheduleOk(x.dana, x.must);
    expect(ids(must.items)).toEqual([x.ev.mustPractice, x.ev.mustGame].sort());
    const wim = await seasonScheduleOk(x.pia, x.wim);
    expect(ids(wim.items)).toEqual([x.ev.wimPractice]);
    expect(await summaryOk(x.hal.admin, x.hal)).toEqual({ toCome: 3, cancelledToCome: 0 });
    expect(await summaryOk(x.dana, x.must)).toEqual({ toCome: 2, cancelledToCome: 0 });
    expect(await summaryOk(x.pia, x.wim)).toEqual({ toCome: 1, cancelledToCome: 0 });
    expect(ids((await scheduleOk(x.hal.admin, halNavy())).upcoming)).toEqual(
      [x.ev.navyGame, x.ev.navyPractice].sort(),
    );
    expect(ids((await scheduleOk(x.dana, mustScope())).upcoming)).toEqual(
      [x.ev.mustPractice, x.ev.mustGame].sort(),
    );
    expect(ids((await scheduleOk(x.pia, wimScope())).upcoming)).toEqual([x.ev.wimPractice]);
    // names of other orgs never appear
    for (const [body, others] of [
      [hal, [x.must.org.orgName, x.sa.org.orgName, MUST_TEAM]],
      [must, [x.hal.org.orgName, x.sa.org.orgName, NAVY]],
      [wim, [x.hal.org.orgName, x.must.org.orgName, NAVY, MUST_TEAM]],
    ] as const)
      for (const o of others) expect(JSON.stringify(body), o).not.toContain(o);
  });

  it("the Mustangs share a league with the Chargers and see nothing more of them for it (and the league admin sees nothing of either)", async () => {
    const control = await seasonSchedule(x.hal.admin, x.hal);
    expectHidden(await seasonSchedule(x.dana, x.hal), control);
    expectHidden(await teamSchedule(x.dana, halNavy()), control);
    expectHidden(await seasonSchedule(x.carla, x.hal), control);
    expectHidden(await seasonSchedule(x.carla, x.must), await seasonSchedule(x.dana, x.must));
    expectHidden(await teamSchedule(x.carla, mustScope()), await teamSchedule(x.dana, mustScope()));
  });
});

describe("[SC-005, FR-011] another org's admin: 404 on every endpoint with the org's id in the path; nothing is written", () => {
  it("dana (same league) and pia (standalone) on the Chargers: every read and write", async () => {
    const control = await teamSchedule(x.hal.admin, halNavy());
    const rule = {
      firstDate: shiftIso(x.hal.startDate, 10),
      untilDate: shiftIso(x.hal.startDate, 17),
      weekdays: [1, 2],
    };
    await expectNoWrites(w, allOrgs(), async () => {
      for (const who of [x.dana, x.pia]) {
        expectHidden(await seasonSchedule(who, x.hal), control);
        expectHidden(await seasonSummary(who, x.hal), control);
        expectHidden(await teamSchedule(who, halNavy()), control);
        expectHidden(await eventForm(who, halNavy()), control);
        expectHidden(await preview(who, halNavy(), rule), control);
        expectHidden(await eventDetail(who, halNavy(), x.ev.navyPractice), control);
        expectHidden(
          await addEvents(who, halNavy(), practiceBody(shiftIso(x.hal.startDate, 12))),
          control,
        );
        expectHidden(
          await changeEvent(who, halNavy(), x.ev.navyPractice, 1, { location: "Elsewhere" }),
          control,
        );
        expectHidden(await cancelEvent(who, halNavy(), x.ev.navyPractice, 1, "weather"), control);
        expectHidden(await deleteEvent(who, halNavy(), x.ev.navyPractice, 1), control);
      }
    });
  });

  it("an admin who passes another org's team, season or event id under his own org id is refused: 410, and nothing is revealed", async () => {
    const control = await teamSchedule(x.hal.admin, halNavy());
    // dana's own org and season in the path, hal's team id
    const inMust = (teamId: string) => ({
      base: `/v1/admin/orgs/${mustO()}/seasons/${x.must.seasonId}/teams/${teamId}`,
      who: "admin" as const,
    });
    const foreignTeam = inMust(navy());
    await expectNoWrites(w, allOrgs(), async () => {
      expectHidden(await teamSchedule(x.dana, foreignTeam), control, 410);
      expectHidden(await eventForm(x.dana, foreignTeam), control, 410);
      expectHidden(
        await addEvents(x.dana, foreignTeam, practiceBody(shiftIso(x.must.startDate, 12))),
        control,
        410,
      );
      expectHidden(await eventDetail(x.dana, foreignTeam, x.ev.navyPractice), control, 410);
      // hal's event id under dana's own team: the event is on another team
      expectHidden(await eventDetail(x.dana, mustScope(), x.ev.navyPractice), control, 410);
      expectHidden(
        await changeEvent(x.dana, mustScope(), x.ev.navyPractice, 1, { location: "Elsewhere" }),
        control,
        410,
      );
      expectHidden(
        await cancelEvent(x.dana, mustScope(), x.ev.navyPractice, 1, "weather"),
        control,
        410,
      );
      expectHidden(await deleteEvent(x.dana, mustScope(), x.ev.navyPractice, 1), control, 410);
      // hal's season id under dana's org id
      const foreignSeason = `/v1/admin/orgs/${mustO()}/seasons/${x.hal.seasonId}`;
      expectHidden(await x.dana.get(`${foreignSeason}/schedule`), control, 410);
      expectHidden(await x.dana.get(`${foreignSeason}/schedule/summary`), control, 410);
    });
    // dana's own team and event work the same way
    expect((await detailOk(x.dana, mustScope(), x.ev.mustPractice)).event.id).toBe(
      x.ev.mustPractice,
    );
  });
});

describe("[SC-005, FR-011] coaches: their own team only, no writes beyond practices of the head coach", () => {
  it("Luis and Kendra read Navy; Gold, the Mustangs' team and Wimberley's are 404; Ray reads Gold only; Cody reads his own only", async () => {
    const N = coachScope(navy());
    const G = coachScope(gold());
    const M = coachScope(mustTeam());
    const W = coachScope(x.wim.team);
    for (const who of [x.luis, x.kendra]) {
      expect(ids((await scheduleOk(who, N)).upcoming)).toEqual(
        [x.ev.navyGame, x.ev.navyPractice].sort(),
      );
      // each other team's own reader is the control on the same coach endpoint (Wimberley has no coach: its admin)
      expectHidden(await teamSchedule(who, G), await teamSchedule(x.ray, G));
      expectHidden(await teamSchedule(who, M), await teamSchedule(x.cody, M));
      expectHidden(await teamSchedule(who, W), await teamSchedule(x.pia, wimScope()));
      expectHidden(await eventDetail(who, G, x.ev.goldPractice), await teamSchedule(x.ray, G));
      expectHidden(await eventDetail(who, M, x.ev.mustPractice), await teamSchedule(x.cody, M));
    }
    expect(ids((await scheduleOk(x.ray, G)).upcoming)).toEqual([x.ev.goldPractice]);
    expectHidden(await teamSchedule(x.ray, N), await teamSchedule(x.luis, N));
    expect(ids((await scheduleOk(x.cody, M)).upcoming)).toEqual(
      [x.ev.mustPractice, x.ev.mustGame].sort(),
    );
    expectHidden(await teamSchedule(x.cody, N), await teamSchedule(x.luis, N));
    expectHidden(await teamSchedule(x.cody, G), await teamSchedule(x.ray, G));
    // a coach has no admin permission: the admin paths are 404 for them
    const control = await seasonSchedule(x.hal.admin, x.hal);
    expectHidden(await seasonSchedule(x.luis, x.hal), control);
    expectHidden(await teamSchedule(x.luis, halNavy()), control);
    expectHidden(await seasonSummary(x.kendra, x.hal), control);
  });

  it("0 writes: the assistant, the other team's head coach, the Mustangs' coach, and the head coach on a game or on another team", async () => {
    const N = coachScope(navy());
    const G = coachScope(gold());
    const control = await teamSchedule(x.luis, N);
    const gControl = await teamSchedule(x.ray, G);
    await expectNoWrites(w, allOrgs(), async () => {
      // Kendra, assistant: nothing at all
      expectHidden(
        await addEvents(x.kendra, N, practiceBody(shiftIso(x.hal.startDate, 14))),
        control,
      );
      expectHidden(
        await preview(x.kendra, N, {
          firstDate: shiftIso(x.hal.startDate, 14),
          untilDate: shiftIso(x.hal.startDate, 20),
          weekdays: [1],
        }),
        control,
      );
      expectHidden(await eventForm(x.kendra, N), control);
      expectHidden(
        await changeEvent(x.kendra, N, x.ev.navyPractice, 1, { location: "Elsewhere" }),
        control,
      );
      expectHidden(await cancelEvent(x.kendra, N, x.ev.navyPractice, 1, "weather"), control);
      expectHidden(await deleteEvent(x.kendra, N, x.ev.navyPractice, 1), control);
      // Ray and Cody on Navy, Luis on Gold
      for (const [who, scope, ctl] of [
        [x.ray, N, control],
        [x.cody, N, control],
        [x.luis, G, gControl],
      ] as const) {
        expectHidden(await addEvents(who, scope, practiceBody(shiftIso(x.hal.startDate, 14))), ctl);
        expectHidden(
          await changeEvent(who, scope, scope === N ? x.ev.navyPractice : x.ev.goldPractice, 1, {
            location: "Elsewhere",
          }),
          ctl,
        );
        expectHidden(
          await cancelEvent(
            who,
            scope,
            scope === N ? x.ev.navyPractice : x.ev.goldPractice,
            1,
            "weather",
          ),
          ctl,
        );
        expectHidden(
          await deleteEvent(who, scope, scope === N ? x.ev.navyPractice : x.ev.goldPractice, 1),
          ctl,
        );
      }
      // Luis, head of Navy, on a game: add, change, cancel, delete (and with a stale version)
      expectHidden(await addEvents(x.luis, N, gameBody(shiftIso(x.hal.startDate, 15))), control);
      expectHidden(
        await changeEvent(x.luis, N, x.ev.navyGame, 1, { location: "Elsewhere" }),
        control,
      );
      expectHidden(
        await changeEvent(x.luis, N, x.ev.navyGame, 99, { location: "Elsewhere" }),
        control,
      );
      expectHidden(await cancelEvent(x.luis, N, x.ev.navyGame, 1, "weather"), control);
      expectHidden(await deleteEvent(x.luis, N, x.ev.navyGame, 1), control);
      // a repeat is a practice add: Luis's own team accepts it elsewhere, Gold does not
      expectHidden(
        await addEvents(
          x.luis,
          G,
          repeatBody({
            firstDate: shiftIso(x.hal.startDate, 20),
            untilDate: shiftIso(x.hal.startDate, 22),
            weekdays: [1, 2, 3, 4, 5, 6, 7],
          }),
        ),
        gControl,
      );
    });
  });
});

describe("[SC-005, FR-009, FR-010] 0 History for coaches and guardians, and no adult in their bodies", () => {
  it("the event page has history null and audience only where a coach may cancel; the admin's has the History; no adult id is in any coach or guardian body", async () => {
    const adminView = await detailOk(x.hal.admin, halNavy(), x.ev.navyPractice);
    expect(adminView.history?.length).toBeGreaterThanOrEqual(1);
    const bodies: unknown[] = [];
    const luis = await detailOk(x.luis, coachScope(navy()), x.ev.navyPractice);
    const kendra = await detailOk(x.kendra, coachScope(navy()), x.ev.navyPractice);
    const alice = await detailOk(x.alice, childScope(x.c1.childId, navy()), x.ev.navyPractice);
    const bob = await detailOk(x.bob, childScope(x.c1.childId, navy()), x.ev.navyPractice);
    for (const d of [luis, kendra, alice, bob]) {
      expect(d.history).toBeNull();
      bodies.push(d);
    }
    expect(luis.audience).not.toBeNull(); // the head coach may cancel a practice
    expect([kendra.audience, alice.audience, bob.audience]).toEqual([null, null, null]);
    expect([alice.can, bob.can]).toEqual([
      { edit: false, cancel: false, delete: false },
      { edit: false, cancel: false, delete: false },
    ]);
    bodies.push(
      await scheduleOk(x.luis, coachScope(navy())),
      await scheduleOk(x.kendra, coachScope(navy())),
    );
    bodies.push(
      await scheduleOk(x.alice, childScope(x.c1.childId, navy())),
      await childSchedulesOk(x.alice, x.c1.childId),
    );
    const adults = [
      x.hal.admin,
      x.dana,
      x.pia,
      x.luis,
      x.kendra,
      x.ray,
      x.cody,
      x.priya,
      x.tom,
      x.carla,
      x.alice,
      x.bob,
    ];
    const text = JSON.stringify(bodies);
    for (const a of adults) {
      expect(text, a.label).not.toContain(a.userId);
      expect(text, a.label).not.toContain(a.email);
    }
  });
});

describe("[SC-005, FR-009, FR-011] guardians: their own child's team only", () => {
  it("Alice reads Navy through C1 and Gold through C4, and not the other way round; Bob reads C1's two teams, in two orgs; Dana reads her own child's team", async () => {
    const aN = childScope(x.c1.childId, navy());
    const aG = childScope(x.c4.childId, gold());
    expect(ids((await scheduleOk(x.alice, aN)).upcoming)).toEqual(
      [x.ev.navyGame, x.ev.navyPractice].sort(),
    );
    expect(ids((await scheduleOk(x.alice, aG)).upcoming)).toEqual([x.ev.goldPractice]);
    const control = await teamSchedule(x.alice, aN);
    expectHidden(await teamSchedule(x.alice, childScope(x.c1.childId, gold())), control);
    expectHidden(await teamSchedule(x.alice, childScope(x.c4.childId, navy())), control);
    expectHidden(await teamSchedule(x.alice, childScope(x.c2.childId, navy())), control); // C2 has no team
    expectHidden(await teamSchedule(x.alice, childScope(x.c1.childId, mustTeam())), control);
    expectHidden(
      await eventDetail(x.alice, childScope(x.c1.childId, gold()), x.ev.goldPractice),
      control,
    );
    // Bob is the other guardian of C1 only: Navy, and Wimberley's team (C1 is on both); Gold through C4 is not his
    expect((await scheduleOk(x.bob, aN)).upcoming).toHaveLength(2);
    expect(ids((await scheduleOk(x.bob, childScope(x.c1.childId, x.wim.team))).upcoming)).toEqual([
      x.ev.wimPractice,
    ]);
    expectHidden(await teamSchedule(x.bob, aG), await teamSchedule(x.alice, aG));
    const boxes = await childSchedulesOk(x.bob, x.c1.childId);
    expect(boxes.items.map((i) => i.team.id).sort()).toEqual([navy(), x.wim.team].sort());
    expectHidden(
      await childSchedules(x.bob, x.c4.childId),
      await childSchedules(x.alice, x.c4.childId),
    );
    // Dana: guardian of C3 (no team) at the Chargers and of M1 at her own org
    expect(ids((await scheduleOk(x.dana, childScope(x.m1.childId, mustTeam()))).upcoming)).toEqual(
      [x.ev.mustPractice, x.ev.mustGame].sort(),
    );
    expectHidden(await teamSchedule(x.dana, childScope(x.c3.childId, navy())), control);
    expectHidden(await teamSchedule(x.dana, childScope(x.m1.childId, navy())), control);
    expectHidden(await teamSchedule(x.dana, childScope(x.c1.childId, navy())), control);
    // a guardian who is also the admin of another org sees the child's team, not the Chargers' admin view
    expectHidden(await teamSchedule(x.dana, halNavy()), await teamSchedule(x.hal.admin, halNavy()));
  });

  it("an adult with no child and no role is refused everywhere: the three org paths, the coach path and the child paths", async () => {
    const control = await teamSchedule(x.hal.admin, halNavy());
    for (const res of [
      await seasonSchedule(x.olga, x.hal),
      await seasonSummary(x.olga, x.hal),
      await teamSchedule(x.olga, halNavy()),
      await eventDetail(x.olga, halNavy(), x.ev.navyPractice),
      await teamSchedule(x.olga, coachScope(navy())),
      await eventDetail(x.olga, coachScope(navy()), x.ev.navyPractice),
      await teamSchedule(x.olga, childScope(x.c1.childId, navy())),
      await childSchedules(x.olga, x.c1.childId),
    ])
      expectHidden(res, control);
  });
});

describe("[SC-005, FR-008, FR-011, Principle I] registrar, treasurer and league admin get nothing", () => {
  it("priya (registrar) and tom (treasurer) at the Chargers, carla (league admin of the Chargers' and the Mustangs' league): 404 on every route", async () => {
    const control = await teamSchedule(x.hal.admin, halNavy());
    const rule = {
      firstDate: shiftIso(x.hal.startDate, 10),
      untilDate: shiftIso(x.hal.startDate, 17),
      weekdays: [1, 2],
    };
    await expectNoWrites(w, allOrgs(), async () => {
      for (const who of [x.priya, x.tom, x.carla]) {
        expectHidden(await seasonSchedule(who, x.hal), control);
        expectHidden(await seasonSummary(who, x.hal), control);
        expectHidden(await teamSchedule(who, halNavy()), control);
        expectHidden(await eventForm(who, halNavy()), control);
        expectHidden(await preview(who, halNavy(), rule), control);
        expectHidden(await eventDetail(who, halNavy(), x.ev.navyPractice), control);
        expectHidden(
          await addEvents(who, halNavy(), practiceBody(shiftIso(x.hal.startDate, 12))),
          control,
        );
        expectHidden(
          await changeEvent(who, halNavy(), x.ev.navyPractice, 1, { location: "Elsewhere" }),
          control,
        );
        expectHidden(await cancelEvent(who, halNavy(), x.ev.navyPractice, 1, "weather"), control);
        expectHidden(await deleteEvent(who, halNavy(), x.ev.navyPractice, 1), control);
        // and not through the coach or child paths either
        expectHidden(await teamSchedule(who, coachScope(navy())), control);
        expectHidden(await teamSchedule(who, childScope(x.c1.childId, navy())), control);
      }
    });
    // the Mustangs' org is the league admin's too: still nothing
    const mControl = await teamSchedule(x.dana, mustScope());
    expectHidden(await seasonSchedule(x.carla, x.must), mControl);
    expectHidden(await teamSchedule(x.carla, mustScope()), mControl);
  });
});
