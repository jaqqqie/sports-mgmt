// areas: schedules
/**
 * [US5, US6-5, FR-009, FR-011, SC-005] The guardian's side: the Next boxes (`next`, `nextOpen` with a cancelled first event, `hasPast`),
 * the child's team schedule and event (no History, no audience, every `can` false), another team, another family, a child taken off the
 * team, removed by the org or withdrawn (404 on the next load), a child in two orgs (two items), a team rename (shown on the next load, no
 * notice), and an org that changes league (schedule unchanged).
 * Past the child and team gate a missing, deleted or foreign event is 410 `gone` (T096); the gates themselves are 404.
 */
import type { ChildSchedulesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { registerOk, registrationUrl } from "./_registration-util.js";
import { enrol, putOn, rosterWorld, setTeamOk, versionOf } from "./_roster-util.js";
import {
  addFamilies,
  addOk,
  adminScope,
  childSchedules,
  childSchedulesOk,
  childScope,
  D34,
  deleteOk,
  detailOk,
  eventDetail,
  expectHidden,
  expectNoWrites,
  type Families,
  GOLD,
  NAVY,
  pastEvent,
  practiceBody,
  type ScheduleWorld,
  scheduleNotices,
  scheduleOk,
  scheduleWorld,
  seedGold,
  seedNavy,
  teamSchedule,
  WHITE,
} from "./_schedule-util.js";
import { createLeague, setOrgLeague, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const FIFTH = "5th Navy";
let sw: ScheduleWorld;
let fam: Families;
let zed: Actor;
let pat: Actor;
let zoe: { registrationId: string; childId: string };
let yan: { registrationId: string; childId: string };
let pia: { registrationId: string; childId: string };
let olga: Actor;
let goldFirstId: string;
const G = () => adminScope(sw, sw.team[GOLD] as string);
const N = () => adminScope(sw, sw.team[NAVY] as string);
const W = () => adminScope(sw, sw.team[WHITE] as string);
const leoGold = () => childScope(fam.leo.childId, sw.team[GOLD] as string);
const kidItem = (res: ChildSchedulesResponse, team: string) =>
  res.items.find((i) => i.team.id === team);

beforeAll(async () => {
  sw = await scheduleWorld(w, "sg", { teams: [NAVY, GOLD, WHITE, FIFTH] });
  fam = await addFamilies(w, sw, "sg");
  zed = await w.signIn("sg-zed");
  pat = await w.signIn("sg-pat");
  olga = await w.signIn("sg-olga");
  zoe = await enrol(w, sw, zed, { first: "Zoe", last: "Martinez", grade: "3", division: D34 });
  yan = await enrol(w, sw, zed, { first: "Yan", last: "Martinez", grade: "4", division: D34 });
  pia = await enrol(w, sw, pat, { first: "Pia", last: "Cruz", grade: "5", division: "5th" });
  await putOn(sw, zoe.registrationId, WHITE);
  await putOn(sw, yan.registrationId, WHITE);
  await putOn(sw, pia.registrationId, FIFTH);
  await seedNavy(sw);
  await seedGold(sw);
  await addOk(sw.admin, W(), practiceBody(shiftIso(sw.today, 5)));
  // Gold's earliest event is cancelled: Leo's `next` is a cancelled event and `nextOpen` the one after it
  const first = (await scheduleOk(sw.admin, G())).upcoming[0] as { id: string; version: number };
  goldFirstId = first.id;
  const res = await sw.admin.post(`${G().base}/events/${first.id}/cancel`, {
    expectedVersion: first.version,
    reason: "lightning",
    reasonText: null,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}, 300_000);

describe("[US5-1, SC-004] the Next box", () => {
  it("Leo's row: `next` is the cancelled first event, `nextOpen` the next one that isn't; both are the schedule's events, with no `hasPast` yet", async () => {
    const admin = await scheduleOk(sw.admin, G());
    for (const who of [fam.priya, fam.sam]) {
      const out = await childSchedulesOk(who, fam.leo.childId);
      expect(out.items).toHaveLength(1);
      const item = out.items[0] as ChildSchedulesResponse["items"][number];
      expect(item).toMatchObject({ team: { id: sw.team[GOLD], name: GOLD }, hasPast: false });
      expect(item.registrationId).toBe(fam.leo.registrationId);
      expect(item.next).toEqual(admin.upcoming[0]);
      expect(item.next?.id).toBe(goldFirstId);
      expect(item.next?.cancelled).toEqual({ reason: "lightning", reasonText: null });
      expect(item.nextOpen).toEqual(admin.upcoming[1]);
      expect(item.nextOpen?.cancelled).toBeNull();
    }
  });

  it("a team with nothing to come and nothing past: next, nextOpen null and hasPast false; a past event alone turns hasPast on", async () => {
    const before = kidItem(await childSchedulesOk(pat, pia.childId), sw.team[FIFTH] as string);
    expect(before).toMatchObject({ next: null, nextOpen: null, hasPast: false });
    await pastEvent(w, sw, FIFTH, { daysAgo: 2 });
    const after = kidItem(await childSchedulesOk(pat, pia.childId), sw.team[FIFTH] as string);
    expect(after).toMatchObject({ next: null, nextOpen: null, hasPast: true });
  });

  it("when `next` is not cancelled, `nextOpen` is null; a past event moves hasPast for Leo too", async () => {
    // Navy's Ann: the first Navy event is a live practice or game
    const ann = kidItem(
      await childSchedulesOk(fam.alice, fam.ann.childId),
      sw.team[NAVY] as string,
    );
    expect(ann?.next?.cancelled).toBeNull();
    expect(ann?.nextOpen).toBeNull();
    await pastEvent(w, sw, GOLD, { daysAgo: 3 });
    expect(
      kidItem(await childSchedulesOk(fam.priya, fam.leo.childId), sw.team[GOLD] as string)?.hasPast,
    ).toBe(true);
  });
});

describe("[US5-2, US5-3, FR-009] the team schedule and the event page", () => {
  it("Leo's team schedule: the events to come as the org entered them, the 'Changed' mark, the child's name, every can flag false", async () => {
    const admin = await scheduleOk(sw.admin, G());
    const page = await scheduleOk(fam.priya, leoGold());
    expect(page.upcoming).toEqual(admin.upcoming);
    expect(page.counts).toEqual(admin.counts);
    expect(page.can).toEqual({ addGame: false, addPractice: false });
    expect(page.past).toBeNull();
    expect(page).toMatchObject({
      child: { id: fam.leo.childId, firstName: "Leo" },
      team: { name: GOLD },
    });
    const game = page.upcoming.find((e) => e.kind === "game");
    expect(game?.changed).toEqual({ was: { startTime: "10:00" } });
    // nothing that identifies an adult leaks
    expect(JSON.stringify(page)).not.toContain(sw.admin.userId);
  });

  it("past=true adds the ended events, newest first, at the end", async () => {
    const page = await scheduleOk(fam.priya, leoGold(), true);
    expect(page.past?.length).toBeGreaterThanOrEqual(1);
    expect(page.past?.every((e) => e.ended)).toBe(true);
    const dates = (page.past ?? []).map((e) => `${e.date} ${e.startTime}`);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(page.upcoming.every((e) => !e.ended)).toBe(true);
    expect(page.counts.past).toBe(page.past?.length);
  });

  it("the event page is read-only: History and audience are null, nothing can be done, no coach actor", async () => {
    const id = (await scheduleOk(fam.priya, leoGold())).upcoming[2]?.id as string;
    const d = await detailOk(fam.priya, leoGold(), id);
    expect(d.history).toBeNull();
    expect(d.audience).toBeNull();
    expect(d.can).toEqual({ edit: false, cancel: false, delete: false });
    expect(d.noticeActor).toBeNull();
    expect(d.event.id).toBe(id);
    expect(d.team).toMatchObject({ id: sw.team[GOLD], name: GOLD });
    // the admin sees the History of the same event
    expect((await detailOk(sw.admin, G(), id)).history).not.toBeNull();
  });

  it("[US5-5, FR-009] another team, another family, a stranger: 404 on the Next boxes, the schedule and the event, each with a control", async () => {
    const control = await teamSchedule(fam.priya, leoGold());
    const navyId = (await scheduleOk(sw.admin, N())).upcoming[0]?.id as string;
    const goldId = goldFirstId;
    await expectNoWrites(w, [sw.org.orgId], async () => {
      // Leo's guardians on Navy's schedule: through Leo, and through Ann (not their child)
      expectHidden(
        await teamSchedule(fam.priya, childScope(fam.leo.childId, sw.team[NAVY] as string)),
        control,
      );
      expectHidden(
        await teamSchedule(fam.priya, childScope(fam.ann.childId, sw.team[NAVY] as string)),
        control,
      );
      expectHidden(
        await eventDetail(fam.priya, childScope(fam.leo.childId, sw.team[NAVY] as string), navyId),
        control,
      );
      expectHidden(await childSchedules(fam.priya, fam.ann.childId), control);
      // Alice, a guardian at the same org, on Leo's team and Leo's boxes
      expectHidden(await teamSchedule(fam.alice, leoGold()), control);
      expectHidden(await eventDetail(fam.alice, leoGold(), goldId), control);
      expectHidden(await childSchedules(fam.alice, fam.leo.childId), control);
      // an adult with a profile and no children at all
      expectHidden(await teamSchedule(olga, leoGold()), control);
      expectHidden(await eventDetail(olga, leoGold(), goldId), control);
      expectHidden(await childSchedules(olga, fam.leo.childId), control);
      // Leo's own id, another team's id of the same org
      expectHidden(
        await teamSchedule(fam.sam, childScope(fam.leo.childId, sw.team[WHITE] as string)),
        control,
      );
    });
  });
});

describe("[T096] an event that is gone, past the child and team gate", () => {
  it("a missing id and another team's event are 410 gone on the guardian's event page, each the same; the gate is still 404", async () => {
    const control = await teamSchedule(fam.priya, leoGold());
    const navyId = (await scheduleOk(sw.admin, N())).upcoming[0]?.id as string;
    const missing = "00000000-0000-4000-8000-000000000096";
    for (const id of [missing, navyId])
      expectHidden(await eventDetail(fam.priya, leoGold(), id), control, 410);
    // an event deleted by the org answers as a missing one
    const made = (await addOk(sw.admin, G(), practiceBody(shiftIso(sw.today, 46)))).out
      .eventIds[0] as string;
    expect((await detailOk(fam.priya, leoGold(), made)).event.id).toBe(made);
    await deleteOk(sw.admin, G(), made, 1);
    expectHidden(await eventDetail(fam.priya, leoGold(), made), control, 410);
    // the child gate comes first: a stranger is 404 for the same id
    expectHidden(await eventDetail(olga, leoGold(), made), control);
  });
});

describe("[US5-5] when the child leaves the team, the schedule is gone on the next load", () => {
  it("taken off the team (010): 404 on the team schedule and event, no row in the Next boxes; put back, it returns", async () => {
    const T = childScope(zoe.childId, sw.team[WHITE] as string);
    const eventId = (await scheduleOk(zed, T)).upcoming[0]?.id as string;
    expect(
      kidItem(await childSchedulesOk(zed, zoe.childId), sw.team[WHITE] as string),
    ).toBeDefined();
    const v = await versionOf(sw.admin, sw.org.orgId, sw.seasonId, zoe.registrationId);
    await setTeamOk(sw.admin, sw.org.orgId, sw.seasonId, zoe.registrationId, v, null);
    const control = await teamSchedule(sw.admin, W());
    expectHidden(await teamSchedule(zed, T), control);
    expectHidden(await eventDetail(zed, T, eventId), control);
    expect((await childSchedulesOk(zed, zoe.childId)).items).toEqual([]);
    // Yan, her brother on the same team, still reads it
    expect(
      (await scheduleOk(zed, childScope(yan.childId, sw.team[WHITE] as string))).upcoming,
    ).toHaveLength(1);
    await putOn(sw, zoe.registrationId, WHITE);
    expect((await scheduleOk(zed, T)).upcoming).toHaveLength(1);
  });

  it("removed by the org (009): 404 on the next load, the sibling's schedule unaffected", async () => {
    const T = childScope(yan.childId, sw.team[WHITE] as string);
    expect((await scheduleOk(zed, T)).upcoming).toHaveLength(1);
    const v = await versionOf(sw.admin, sw.org.orgId, sw.seasonId, yan.registrationId);
    const rm = await sw.admin.post(
      `${registrationUrl(sw.org.orgId, sw.seasonId, yan.registrationId)}/remove`,
      {
        expectedVersion: v,
      },
    );
    expect(rm.status, JSON.stringify(rm.body)).toBe(204);
    const control = await teamSchedule(sw.admin, W());
    expectHidden(await teamSchedule(zed, T), control);
    // the Next boxes answer for my child (contracts "Guardian"): with no registration left, an empty list
    expect((await childSchedulesOk(zed, yan.childId)).items).toEqual([]);
    expect(
      (await scheduleOk(zed, childScope(zoe.childId, sw.team[WHITE] as string))).upcoming,
    ).toHaveLength(1);
  });

  it("withdrawn by the guardian (009, before the season starts): 404 on the next load", async () => {
    const rw = await rosterWorld(w, "sg-wd");
    const T = adminScope(rw, rw.team[GOLD] as string);
    const parent = await w.signIn("sg-wd-parent");
    const kid = await enrol(w, rw, parent, {
      first: "Wes",
      last: "Dunn",
      grade: "3",
      division: D34,
    });
    await putOn(rw, kid.registrationId, GOLD);
    await addOk(rw.admin, T, practiceBody(shiftIso(rw.startDate, 3)));
    const CT = childScope(kid.childId, rw.team[GOLD] as string);
    expect((await scheduleOk(parent, CT)).upcoming).toHaveLength(1);
    const wd = await parent.post(
      `/v1/children/${kid.childId}/registrations/${kid.registrationId}/withdraw`,
    );
    expect(wd.status, JSON.stringify(wd.body)).toBe(204);
    const control = await teamSchedule(rw.admin, T);
    expectHidden(await teamSchedule(parent, CT), control);
    expect((await childSchedulesOk(parent, kid.childId)).items).toEqual([]);
  });
});

describe("[Edge, US6-5] two orgs, a rename, a league change", () => {
  it("a child in two orgs' seasons has two items, one per row, each with its own team's next event", async () => {
    const a = await scheduleWorld(w, "sg-two-a", { teams: [NAVY] });
    const b = await scheduleWorld(w, "sg-two-b", { teams: [GOLD] });
    const parent = await w.signIn("sg-two-parent");
    const kid = await enrol(w, a, parent, { first: "Max", last: "Two", grade: "3", division: D34 });
    await putOn(a, kid.registrationId, NAVY);
    const regB = await registerOk(parent, b.code, kid.childId, {
      grade: "3",
      divisionId: b.division[D34] as string,
    });
    await putOn(b, regB, GOLD);
    const ea = (
      await addOk(a.admin, adminScope(a, a.team[NAVY] as string), practiceBody(a.plan.firstTue))
    ).out.eventIds[0] as string;
    const eb = (
      await addOk(
        b.admin,
        adminScope(b, b.team[GOLD] as string),
        practiceBody(b.plan.firstSat, { location: "Elsewhere" }),
      )
    ).out.eventIds[0] as string;
    const out = await childSchedulesOk(parent, kid.childId);
    expect(out.items).toHaveLength(2);
    expect(kidItem(out, a.team[NAVY] as string)?.next?.id).toBe(ea);
    expect(kidItem(out, b.team[GOLD] as string)?.next?.id).toBe(eb);
    expect(new Set(out.items.map((i) => i.registrationId)).size).toBe(2);
    // each org's schedule path serves only its own team's events
    expect(
      (await scheduleOk(parent, childScope(kid.childId, a.team[NAVY] as string))).upcoming.map(
        (e) => e.id,
      ),
    ).toEqual([ea]);
    expect(
      (await scheduleOk(parent, childScope(kid.childId, b.team[GOLD] as string))).upcoming.map(
        (e) => e.id,
      ),
    ).toEqual([eb]);
  });

  it("[US6-5] a team rename shows on the next load and sends no notice", async () => {
    const before = (await scheduleNotices(fam.priya)).length;
    const rename = await sw.admin.patch(G().base, {
      name: "3rd–4th Gold Rush",
      expectedVersion: 1,
    });
    expect(rename.status, JSON.stringify(rename.body)).toBe(200);
    expect((await scheduleOk(fam.priya, leoGold())).team.name).toBe("3rd–4th Gold Rush");
    expect(
      kidItem(await childSchedulesOk(fam.priya, fam.leo.childId), sw.team[GOLD] as string)?.team
        .name,
    ).toBe("3rd–4th Gold Rush");
    expect((await scheduleNotices(fam.priya)).length).toBe(before);
  });

  it("[Edge] the org changes league (008a): the schedule reads the same", async () => {
    const before = await scheduleOk(fam.priya, leoGold());
    const beforeAdmin = await scheduleOk(sw.admin, G());
    const other = await createLeague(w);
    await setOrgLeague(w, sw.org.orgId, sw.org.leagueId, other.id);
    expect(await scheduleOk(fam.priya, leoGold())).toEqual(before);
    expect(await scheduleOk(sw.admin, G())).toEqual(beforeAdmin);
  });
});
