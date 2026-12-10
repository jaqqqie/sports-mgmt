// areas: schedules, coach
/**
 * [US4, FR-008, FR-010, FR-011, SC-002, SC-005, R20, R24] Coaches. Luis (head of Navy) adds, changes, cancels and deletes practices,
 * including ones the org added, and may do nothing to a game (404 even with a stale version: the check comes before the version);
 * Kendra (assistant) reads and writes nothing; neither sees Gold; an ex-coach and a coach of an archived season see nothing; a coach's
 * 409 names no one unless it was them; Marcus, an admin who is head coach of 6th Navy, gets the coach view on the Teams paths and the
 * admin view on the admin paths; guardians read "Coach Luis Ortega …" with the label taken from role data.
 * Past the team gate a missing, deleted or foreign event is 410 `gone` (T096), the same answer for each; the gate itself is 404.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { coachOf } from "./_roster-util.js";
import {
  addCoaches,
  addEvents,
  addFamilies,
  addOk,
  adminScope,
  type Coaches,
  cancelEvent,
  cancelOk,
  changeEvent,
  changeOk,
  coachScope,
  deleteEvent,
  deleteOk,
  detailOk,
  errorOf,
  eventAudit,
  eventDetail,
  eventForm,
  eventRows,
  expectHidden,
  expectNoWrites,
  type Families,
  formOk,
  GOLD,
  gameBody,
  NAVY,
  practiceBody,
  preview,
  previewOk,
  repeatBody,
  type ScheduleWorld,
  SIXTH,
  scheduleNotices,
  scheduleOk,
  scheduleWorld,
  teamSchedule,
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
let fam: Families;
let luis: Actor;
let kendra: Actor;
let ray: Actor;
let marcus: Actor;
let wanda: { coach: Actor; assignmentId: string };
let navyGame: string;
let orgPractice: string;
let goldPractice: string;
let whitePractice: string;
let sixthPractice: string;
let coachLabel: string;
const nav = () => sw.team[NAVY] as string;
const gold = () => sw.team[GOLD] as string;
const N = () => coachScope(nav());
const NA = () => adminScope(sw, nav());
const date = (n: number) => shiftIso(sw.today, n);

beforeAll(async () => {
  sw = await scheduleWorld(w, "sco", { teams: [NAVY, GOLD, WHITE, SIXTH] });
  const c = (await addCoaches(w, sw, "sco", ["luis", "kendra", "ray", "marcus"])) as Coaches;
  ({ luis, kendra, ray, marcus } = c);
  wanda = await coachOf(w, sw, "sco-wanda", WHITE, "head", {
    firstName: "Wanda",
    lastName: "Coach",
  });
  fam = await addFamilies(w, sw, "sco");
  const A = (team: string) => adminScope(sw, sw.team[team] as string);
  navyGame = (await addOk(sw.admin, NA(), gameBody(date(6)))).out.eventIds[0] as string;
  orgPractice = (await addOk(sw.admin, NA(), practiceBody(date(10)))).out.eventIds[0] as string;
  goldPractice = (await addOk(sw.admin, A(GOLD), practiceBody(date(10)))).out.eventIds[0] as string;
  whitePractice = (await addOk(sw.admin, A(WHITE), practiceBody(date(10)))).out
    .eventIds[0] as string;
  sixthPractice = (await addOk(sw.admin, A(SIXTH), practiceBody(date(10)))).out
    .eventIds[0] as string;
  // the label comes from role data; the tests compare against it and never type it
  coachLabel = (await w.sql<{ label: string }>("select label from app.role where key = 'coach'"))[0]
    ?.label as string;
}, 300_000);

describe("[US4-1, US4-2, FR-010] every coach reads the team's schedule, nothing about who changed it", () => {
  it("Luis (head) and Kendra (assistant) read Navy: same events, no History, and the right can flags", async () => {
    const admin = await scheduleOk(sw.admin, NA());
    for (const [who, addPractice] of [
      [luis, true],
      [kendra, false],
    ] as const) {
      const page = await scheduleOk(who, N());
      expect(page.upcoming).toEqual(admin.upcoming);
      expect(page.counts).toEqual(admin.counts);
      expect(page.can).toEqual({ addGame: false, addPractice });
      expect(page.team.id).toBe(nav());
      const text = JSON.stringify(page);
      expect(text).not.toContain(sw.admin.userId);
    }
  });

  it("[US4-4] the event page: Luis may act on a practice and on none of a game; Kendra on nothing; neither sees History", async () => {
    const lp = await detailOk(luis, N(), orgPractice);
    expect(lp.can).toEqual({ edit: true, cancel: true, delete: true });
    expect(lp.history).toBeNull();
    expect(lp.audience).toEqual({ playerCount: 3, coachCount: 1 }); // 3 players; Kendra is the one other coach (Luis, the caller, is left out)
    expect(lp.noticeActor).toMatchObject({ name: "Luis Ortega", roleLabel: coachLabel });
    const lg = await detailOk(luis, N(), navyGame);
    expect(lg.can).toEqual({ edit: false, cancel: false, delete: false });
    expect(lg.history).toBeNull();
    expect(lg.audience).toBeNull();
    for (const id of [orgPractice, navyGame]) {
      const k = await detailOk(kendra, N(), id);
      expect(k.can).toEqual({ edit: false, cancel: false, delete: false });
      expect(k.history).toBeNull();
      expect(k.audience).toBeNull();
      expect(k.noticeActor).toBeNull();
    }
    // the admin sees the History on the same event
    expect((await detailOk(sw.admin, NA(), orgPractice)).history?.length).toBeGreaterThanOrEqual(1);
  });

  it("[FR-010] event-form: Luis gets practices only, with the org's locations; Kendra is 404", async () => {
    const form = await formOk(luis, N());
    expect(form.can).toEqual({ addGame: false, addPractice: true });
    expect(form.locations.length).toBeGreaterThanOrEqual(1);
    expectHidden(await eventForm(kendra, N()), await teamSchedule(luis, N()));
  });
});

describe("[US4-3, SC-002] the head coach runs practices", () => {
  it("adds one practice and a repeat, changes and cancels one, deletes another, including one the org added", async () => {
    const one = await addOk(luis, N(), practiceBody(date(12), { notes: "Rain gear" }));
    expect(one.res.status).toBe(201);
    expect(
      await previewOk(luis, N(), {
        firstDate: date(14),
        untilDate: date(20),
        weekdays: [1, 2, 3, 4, 5, 6, 7],
      }),
    ).toMatchObject({ count: 7, issue: null });
    const rep = await addOk(
      luis,
      N(),
      repeatBody({ firstDate: date(14), untilDate: date(16), weekdays: [1, 2, 3, 4, 5, 6, 7] }),
    );
    expect(rep.out.added.count).toBe(3);
    const mine = one.out.eventIds[0] as string;
    expect(await changeOk(luis, N(), mine, 1, { location: "Field 8" })).toBe(2);
    expect(await changeOk(luis, N(), orgPractice, 1, { startTime: "17:45" })).toBe(2); // the org's practice
    await cancelOk(luis, N(), mine, 2, "weather");
    await deleteOk(luis, N(), rep.out.eventIds[0] as string, 1);
    const page = await scheduleOk(luis, N());
    expect(page.upcoming.find((e) => e.id === mine)?.cancelled).toEqual({
      reason: "weather",
      reasonText: null,
    });
    expect(page.upcoming.find((e) => e.id === orgPractice)).toMatchObject({
      startTime: "17:45",
      version: 2,
    });
    expect((await eventRows(w, nav())).map((r) => r.id)).not.toContain(rep.out.eventIds[0]);
  });

  it("[R20, FR-013] a coach's save is audited as `coach`, and the guardians' and the other coach's notices name the coach from role data", async () => {
    const id = (await addOk(luis, N(), practiceBody(date(18)))).out.eventIds[0] as string;
    await cancelOk(luis, N(), id, 1, "weather");
    const entries = (await eventAudit(w, sw.seasonId, "team\\_event.cancelled")).filter((a) =>
      a.team_event_ids?.includes(id),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.actor_adult_id).toBe(luis.userId);
    expect(entries[0]?.after).toMatchObject({ as: "coach" });
    const guardian = (await scheduleNotices(fam.alice)).find(
      (n) => n.kind === "schedule_event_cancelled" && n.params.eventDate === date(18),
    );
    expect(guardian?.params).toMatchObject({
      actorName: "Luis Ortega",
      actorRoleLabel: coachLabel,
      orgName: sw.org.orgName,
      teamName: NAVY,
      cancelReason: "weather",
    });
    const staff = (await scheduleNotices(kendra)).find(
      (n) => n.kind === "staff_schedule_event_cancelled" && n.params.eventDate === date(18),
    );
    expect(staff?.params).toMatchObject({ actorName: "Luis Ortega", actorRoleLabel: coachLabel });
    // the actor is not told of his own save
    expect(
      (await scheduleNotices(luis)).filter(
        (n) => n.params.eventDate === date(18) && n.kind.includes("cancelled"),
      ),
    ).toEqual([]);
    // an admin's save names the org, not a person
    const adminMade = (await addOk(sw.admin, NA(), practiceBody(date(19)))).out
      .eventIds[0] as string;
    await cancelOk(sw.admin, NA(), adminMade, 1, "heat");
    const org = (await scheduleNotices(fam.alice)).find(
      (n) => n.kind === "schedule_event_cancelled" && n.params.eventDate === date(19),
    );
    expect(org?.params).not.toHaveProperty("actorName");
    expect(org?.params).not.toHaveProperty("actorRoleLabel");
  });

  it("[R24] a coach's 409 names no one unless the coach made the change; the admin's 409 names the coach", async () => {
    const id = (await addOk(sw.admin, NA(), practiceBody(date(22)))).out.eventIds[0] as string;
    await changeOk(sw.admin, NA(), id, 1, { location: "Field 7" });
    const stale = await changeEvent(luis, N(), id, 1, { location: "Field 8" });
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    expect(errorOf(stale).code).toBe("edit_conflict");
    expect(errorOf(stale).conflict?.changedBy ?? null).toBeNull();
    expect(errorOf(stale).conflict).not.toHaveProperty("current");
    expect(Number.isNaN(Date.parse(errorOf(stale).conflict?.changedAt ?? ""))).toBe(false);
    // Luis's own change, then his own stale resend: it was him
    await changeOk(luis, N(), id, 2, { location: "Field 9" });
    const again = await changeEvent(luis, N(), id, 2, { location: "Field 10" });
    expect(errorOf(again).conflict?.changedBy).toMatchObject({ isMe: true });
    // the admin, behind Luis's change, may see his name
    const adminStale = await changeEvent(sw.admin, NA(), id, 2, { location: "Field 11" });
    expect(errorOf(adminStale).conflict?.changedBy).toMatchObject({ isMe: false });
    expect(errorOf(adminStale).conflict?.changedBy?.name).toContain("Luis");
  });
});

describe("[US4-4, FR-008, FR-011, SC-005] what a coach may not do", () => {
  it("a game: 404 for every write by the head coach, with a stale version too (the check comes before the version); nothing changes", async () => {
    const control = await teamSchedule(luis, N());
    await expectNoWrites(w, [sw.org.orgId], async () => {
      expectHidden(await addEvents(luis, N(), gameBody(date(40))), control);
      expectHidden(await changeEvent(luis, N(), navyGame, 1, { location: "Field 2" }), control);
      expectHidden(await changeEvent(luis, N(), navyGame, 99, { location: "Field 2" }), control);
      expectHidden(await cancelEvent(luis, N(), navyGame, 1, "weather"), control);
      expectHidden(await cancelEvent(luis, N(), navyGame, 99, "weather"), control);
      expectHidden(await deleteEvent(luis, N(), navyGame, 1), control);
      expectHidden(await deleteEvent(luis, N(), navyGame, 99), control);
    });
    // the admin may change the same game: the refusal was about the coach, not the event
    expect(await changeOk(sw.admin, NA(), navyGame, 1, { location: "Field 2" })).toBe(2);
  });

  it("Kendra: every write is 404 (add, preview, change, cancel, delete), audience and history are null", async () => {
    const control = await teamSchedule(luis, N());
    await expectNoWrites(w, [sw.org.orgId], async () => {
      expectHidden(await addEvents(kendra, N(), practiceBody(date(41))), control);
      expectHidden(
        await preview(kendra, N(), { firstDate: date(41), untilDate: date(45), weekdays: [1, 2] }),
        control,
      );
      expectHidden(
        await changeEvent(kendra, N(), orgPractice, 2, { location: "Field 2" }),
        control,
      );
      expectHidden(await cancelEvent(kendra, N(), orgPractice, 2, "weather"), control);
      expectHidden(await deleteEvent(kendra, N(), orgPractice, 2), control);
    });
    // she still reads the schedule
    expect((await scheduleOk(kendra, N())).upcoming.length).toBeGreaterThan(0);
  });

  it("[T096] past the team gate, an event that is missing, deleted or another team's is 410 gone on the read and on change, cancel and delete (Luis and Kendra), the same for each; nothing is written", async () => {
    const control = await teamSchedule(luis, N());
    const missing = "00000000-0000-4000-8000-000000000096";
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const who of [luis, kendra]) {
        for (const id of [missing, goldPractice, whitePractice]) {
          expectHidden(await eventDetail(who, N(), id), control, 410);
          expectHidden(await changeEvent(who, N(), id, 1, { location: "Field 2" }), control, 410);
          expectHidden(await cancelEvent(who, N(), id, 1, "weather"), control, 410);
          expectHidden(await deleteEvent(who, N(), id, 1), control, 410);
        }
      }
    });
    // a deleted event answers as a missing one: Luis deletes a practice, then asks for it
    const made = (await addOk(luis, N(), practiceBody(date(44)))).out.eventIds[0] as string;
    await deleteOk(luis, N(), made, 1);
    expectHidden(await eventDetail(luis, N(), made), control, 410);
    expectHidden(await changeEvent(luis, N(), made, 1, { location: "Field 2" }), control, 410);
    expectHidden(await cancelEvent(luis, N(), made, 1, "weather"), control, 410);
    expectHidden(await deleteEvent(luis, N(), made, 1), control, 410);
    // the team gate comes first: an ex-member's or another team's coach's path is still 404, not 410
    const G = coachScope(gold());
    expectHidden(await eventDetail(luis, G, missing), await teamSchedule(ray, G));
  });

  it("[FR-011] another team of the same org (Gold) is 404 for Luis and Kendra, to read and to write; Ray reads it", async () => {
    const G = coachScope(gold());
    const control = await teamSchedule(ray, G);
    for (const who of [luis, kendra]) {
      expectHidden(await teamSchedule(who, G), control);
      expectHidden(await eventDetail(who, G, goldPractice), control);
      expectHidden(await eventForm(who, G), control);
    }
    await expectNoWrites(w, [sw.org.orgId], async () => {
      expectHidden(await addEvents(luis, G, practiceBody(date(42))), control);
      expectHidden(await changeEvent(luis, G, goldPractice, 1, { location: "Field 2" }), control);
      expectHidden(await cancelEvent(luis, G, goldPractice, 1, "weather"), control);
      expectHidden(await deleteEvent(luis, G, goldPractice, 1), control);
      // and Ray, head of Gold, is nothing on Navy
      expectHidden(
        await addEvents(ray, N(), practiceBody(date(42))),
        await teamSchedule(luis, N()),
      );
      expectHidden(
        await changeEvent(ray, N(), orgPractice, 2, { location: "Field 2" }),
        await teamSchedule(luis, N()),
      );
      expectHidden(await teamSchedule(ray, N()), await teamSchedule(luis, N()));
    });
    // Luis's own team's event id under Gold's path is 404 too (not an existence oracle)
    expectHidden(await eventDetail(luis, G, orgPractice), control);
  });

  it("[US4-6] an ex-coach (stepped down) reads and writes nothing; the other coach still does", async () => {
    const W = coachScope(sw.team[WHITE] as string);
    expect((await scheduleOk(wanda.coach, W)).upcoming.map((e) => e.id)).toContain(whitePractice);
    const left = await wanda.coach.post(`/v1/teams/${sw.team[WHITE]}/step-down`, {
      assignmentId: wanda.assignmentId,
      expectedVersion: 1,
    });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const control = await teamSchedule(sw.admin, adminScope(sw, sw.team[WHITE] as string));
    await expectNoWrites(w, [sw.org.orgId], async () => {
      expectHidden(await teamSchedule(wanda.coach, W), control);
      expectHidden(await eventDetail(wanda.coach, W, whitePractice), control);
      expectHidden(await addEvents(wanda.coach, W, practiceBody(date(43))), control);
      expectHidden(
        await changeEvent(wanda.coach, W, whitePractice, 1, { location: "Field 2" }),
        control,
      );
      expectHidden(await cancelEvent(wanda.coach, W, whitePractice, 1, "weather"), control);
      expectHidden(await deleteEvent(wanda.coach, W, whitePractice, 1), control);
    });
    expect((await scheduleOk(luis, N())).upcoming.length).toBeGreaterThan(0);
  });

  it("[US4-6] once the season is archived the coaches lose the schedule (404), and the admin still reads it", async () => {
    const sx = await scheduleWorld(w, "sco-arch", { teams: [NAVY] });
    const cx = (await addCoaches(w, sx, "sco-arch", ["luis"])).luis as Actor;
    const id = (
      await addOk(sx.admin, adminScope(sx, sx.team[NAVY] as string), practiceBody(sx.plan.firstTue))
    ).out.eventIds[0] as string;
    const T = coachScope(sx.team[NAVY] as string);
    expect((await scheduleOk(cx, T)).upcoming.map((e) => e.id)).toEqual([id]);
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
    const control = await teamSchedule(sx.admin, adminScope(sx, sx.team[NAVY] as string));
    expectHidden(await teamSchedule(cx, T), control);
    expectHidden(await eventDetail(cx, T, id), control);
    expectHidden(await changeEvent(cx, T, id, 1, { location: "Field 2" }), control);
    expectHidden(await addEvents(cx, T, practiceBody(sx.plan.firstTue)), control);
  });
});

describe("[US4-7] Marcus: an admin who is head coach of 6th Navy", () => {
  it("the Teams path gives the coach view (practices only, no History); the admin path gives the admin view; each says who acted", async () => {
    const T = coachScope(sw.team[SIXTH] as string);
    const A = adminScope(sw, sw.team[SIXTH] as string);
    const asCoach = await scheduleOk(marcus, T);
    expect(asCoach.can).toEqual({ addGame: false, addPractice: true });
    const asAdmin = await scheduleOk(marcus, A);
    expect(asAdmin.can).toEqual({ addGame: true, addPractice: true });
    const dc = await detailOk(marcus, T, sixthPractice);
    expect(dc.history).toBeNull();
    expect(dc.noticeActor).toMatchObject({ name: "Marcus Reyes", roleLabel: coachLabel });
    const da = await detailOk(marcus, A, sixthPractice);
    expect(da.history?.length).toBeGreaterThanOrEqual(1);
    expect(da.noticeActor).toBeNull();
    // a game is the admin path's, whoever he is
    expectHidden(await addEvents(marcus, T, gameBody(date(44))), await teamSchedule(marcus, T));
    const g = await addOk(marcus, A, gameBody(date(44)));
    expect(g.res.status).toBe(201);
    // the same person, two hats: the audit entry keeps which one acted
    const viaTeams = (await addOk(marcus, T, practiceBody(date(45)))).out.eventIds[0] as string;
    const viaAdmin = (await addOk(marcus, A, practiceBody(date(46)))).out.eventIds[0] as string;
    const added = await eventAudit(w, sw.seasonId, "team\\_event.added");
    expect(added.find((a) => a.team_event_ids?.includes(viaTeams))?.after).toMatchObject({
      as: "coach",
    });
    expect(added.find((a) => a.team_event_ids?.includes(viaAdmin))?.after).toMatchObject({
      as: "org",
    });
    // Navy is not his team: no coach view of it
    expectHidden(await teamSchedule(marcus, N()), await teamSchedule(luis, N()));
    // and Navy's admin path is whole for him
    expect((await scheduleOk(marcus, NA())).upcoming.length).toBeGreaterThan(0);
  });
});
