// areas: schedules, teams, seasons
/**
 * [US6, FR-012, US6-4, US6-5] Schedules stay consistent when teams and seasons change:
 *  - move and archive with a non-cancelled event to come: 409 `team_has_events` with `eventCount` (the non-cancelled ones to come), after
 *    010's `team_has_players`; a team whose events are all cancelled or past archives and moves;
 *  - delete with any event at all (cancelled and past ones too): 409 `team_has_events` with the count of every event;
 *  - a season date change that would leave any event outside (cancelled and ended ones included): 409 `season_events_outside` with the
 *    count; a change that keeps every event inside saves;
 *  - an archived season's schedules stay readable (admin, guardian) and refuse writes; the coach loses them (006).
 * The spec's rule and the likeliest alternative give different answers on purpose: the last Thursday is cancelled (an alternative that
 * counts only live events would say 1, not 2), and Gold's delete counts a cancelled and an ended event (an alternative that counts live
 * events to come would allow it).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { D34, enrol, putOn, setTeamOk, versionOf } from "./_roster-util.js";
import {
  addCoaches,
  addEvents,
  addFamilies,
  addOk,
  adminScope,
  cancelEvent,
  cancelOk,
  changeEvent,
  coachScope,
  deleteEvent,
  errorOf,
  expectHidden,
  expectNoWrites,
  GOLD,
  NAVY,
  pastEvent,
  practiceBody,
  type ScheduleWorld,
  scheduleOk,
  scheduleWorld,
  seedNavy,
  teamSchedule,
  WHITE,
} from "./_schedule-util.js";
import { seasonDetail, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const FIFTH = "5th Navy";
const teamVersion = async (sw: ScheduleWorld, teamId: string) =>
  (await seasonDetail(sw.admin, sw.org.orgId, sw.seasonId)).divisions
    .flatMap((d) => d.teams)
    .find((t) => t.id === teamId)?.version as number;
const move = async (sw: ScheduleWorld, teamId: string, divisionId: string) =>
  sw.admin.patch(adminScope(sw, teamId).base, {
    divisionId,
    expectedVersion: await teamVersion(sw, teamId),
  });
const archive = async (sw: ScheduleWorld, teamId: string) =>
  sw.admin.post(`${adminScope(sw, teamId).base}/archive`, {
    expectedVersion: await teamVersion(sw, teamId),
  });
const remove = async (sw: ScheduleWorld, teamId: string) =>
  sw.admin.post(`${adminScope(sw, teamId).base}/delete`, {
    expectedVersion: await teamVersion(sw, teamId),
  });
const seasonUrl = (sw: ScheduleWorld) => `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`;

describe("[US6-1, US6-2, FR-012] a team with events can't move, be archived or be deleted", () => {
  let sw: ScheduleWorld;
  beforeAll(async () => {
    sw = await scheduleWorld(w, "scon", { teams: [NAVY, GOLD, WHITE, FIFTH] });
  }, 120_000);

  it("players come first (010's team_has_players), then the events: move, archive and delete are 409 team_has_events with the count of events to come", async () => {
    const white = sw.team[WHITE] as string;
    const s = adminScope(sw, white);
    const ids = [];
    for (const d of [6, 7, 8])
      ids.push(
        (await addOk(sw.admin, s, practiceBody(shiftIso(sw.today, d)))).out.eventIds[0] as string,
      );
    await cancelOk(sw.admin, s, ids[2] as string, 1, "weather"); // three events, two of them still to come and not cancelled
    const kid = await enrol(w, sw, await w.signIn("scon-parent"), {
      first: "Zoe",
      last: "Martinez",
      grade: "3",
      division: D34,
    });
    await putOn(sw, kid.registrationId, WHITE);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const res of [
        await move(sw, white, sw.division["5th"] as string),
        await archive(sw, white),
        await remove(sw, white),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("team_has_players");
        expect(errorOf(res).playerCount).toBe(1);
      }
    });
    const v = await versionOf(sw.admin, sw.org.orgId, sw.seasonId, kid.registrationId);
    await setTeamOk(sw.admin, sw.org.orgId, sw.seasonId, kid.registrationId, v, null);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const res of [
        await move(sw, white, sw.division["5th"] as string),
        await archive(sw, white),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("team_has_events");
        expect(errorOf(res).eventCount).toBe(2); // 3 events - 1 cancelled
      }
      const del = await remove(sw, white);
      expect(del.status, JSON.stringify(del.body)).toBe(409);
      expect(errorOf(del).code).toBe("team_has_events");
      expect(errorOf(del).eventCount).toBe(3); // every event, the cancelled one too
    });
    // a team with one event to come says "1 event"
    await cancelOk(sw.admin, s, ids[1] as string, 1, "weather");
    const one = await archive(sw, white);
    expect(one.status).toBe(409);
    expect(errorOf(one).eventCount).toBe(1);
    // the refusal was about the events: once the last one is cancelled the team archives
    await cancelOk(sw.admin, s, ids[0] as string, 1, "weather");
    const ok = await archive(sw, white);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it("a team whose events are all cancelled or ended moves (200), but is not deletable: any event, past or cancelled, is 409 with the count", async () => {
    const gold = sw.team[GOLD] as string;
    const s = adminScope(sw, gold);
    const live = (await addOk(sw.admin, s, practiceBody(shiftIso(sw.today, 9)))).out
      .eventIds[0] as string;
    await cancelOk(sw.admin, s, live, 1, "heat");
    await pastEvent(w, sw, GOLD, { daysAgo: 4 });
    const del = await remove(sw, gold);
    expect(del.status, JSON.stringify(del.body)).toBe(409);
    expect(errorOf(del).code).toBe("team_has_events");
    expect(errorOf(del).eventCount).toBe(2); // the cancelled one and the ended one
    const moved = await move(sw, gold, sw.division["5th"] as string);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    // the events went with the team
    const page = await scheduleOk(sw.admin, s, true);
    expect(page.division.id).toBe(sw.division["5th"]);
    expect([...page.upcoming, ...(page.past ?? [])]).toHaveLength(2);
  });

  it("a team with no events is deleted as before (the control for the refusals above)", async () => {
    const res = await remove(sw, sw.team[FIFTH] as string);
    expect([200, 204], JSON.stringify(res.body)).toContain(res.status);
  });
});

describe("[US6-3, FR-012] a season's dates can't leave events outside", () => {
  let sw: ScheduleWorld;
  let lastThu: string;
  beforeAll(async () => {
    sw = await scheduleWorld(w, "scon-season", { teams: [NAVY] });
    const seed = await seedNavy(sw);
    // cancel the last Thursday: it still counts as outside
    lastThu = seed.practiceIds[19] as string;
    await cancelOk(sw.admin, adminScope(sw, sw.team[NAVY] as string), lastThu, 1, "weather");
    // and an event that has ended, three days ago (the season started 30 days ago)
    await pastEvent(w, sw, NAVY, { daysAgo: 3 });
  }, 120_000);

  const patch = async (body: Record<string, unknown>) =>
    sw.admin.patch(seasonUrl(sw), {
      ...body,
      expectedVersion: (await seasonDetail(sw.admin, sw.org.orgId, sw.seasonId)).version,
    });

  it("an end date before the last Tuesday leaves the last Tuesday and Thursday outside: 409 season_events_outside, eventCount 2, nothing saved", async () => {
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const res = await patch({ endDate: shiftIso(sw.plan.lastTue, -1) });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(errorOf(res).code).toBe("season_events_outside");
      // spec US6-3: Navy's last two practices. The Thursday is cancelled and still counts (a live-only count would say 1)
      expect(errorOf(res).eventCount).toBe(2);
    });
    expect((await seasonDetail(sw.admin, sw.org.orgId, sw.seasonId)).endDate).toBe(sw.endDate);
  });

  it("an end date on the last Thursday keeps every event inside and saves; so does a start date on the day of the ended event", async () => {
    const end = await patch({ endDate: sw.plan.untilDate });
    expect(end.status, JSON.stringify(end.body)).toBe(200);
    const start = await patch({ startDate: shiftIso(sw.today, -3) });
    expect(start.status, JSON.stringify(start.body)).toBe(200);
    expect(await seasonDetail(sw.admin, sw.org.orgId, sw.seasonId)).toMatchObject({
      endDate: sw.plan.untilDate,
      startDate: shiftIso(sw.today, -3),
    });
  });

  it("a start date after the ended event leaves it outside: 409 with eventCount 1 (events that have ended count too)", async () => {
    await expectNoWrites(w, [sw.org.orgId], async () => {
      // the ended event is three days ago; every other event is two or more days ahead: one event is before today - 2
      const res = await patch({ startDate: shiftIso(sw.today, -2) });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(errorOf(res).code).toBe("season_events_outside");
      expect(errorOf(res).eventCount).toBe(1);
    });
  });

  it("a rename leaves the dates alone and saves", async () => {
    const res = await patch({ name: "Fall 2027 Tackle" });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
});

describe("[US6-4, US6-5] an archived season", () => {
  it("its schedules stay readable to the admin and the guardian, the coach loses the team (006), and every write is 409 season_archived", async () => {
    const sw = await scheduleWorld(w, "scon-arch", { teams: [NAVY, GOLD] });
    const fam = await addFamilies(w, sw, "scon-arch");
    const luis = (await addCoaches(w, sw, "scon-arch", ["luis"])).luis;
    const s = adminScope(sw, sw.team[NAVY] as string);
    const id = (await addOk(sw.admin, s, practiceBody(sw.plan.firstTue))).out.eventIds[0] as string;
    const season = await seasonDetail(sw.admin, sw.org.orgId, sw.seasonId);
    const arch = await sw.admin.post(`${seasonUrl(sw)}/archive`, {
      expectedVersion: season.version,
    });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    // readable
    expect((await scheduleOk(sw.admin, s)).upcoming.map((e) => e.id)).toEqual([id]);
    const kid = await w.sql<{ id: string }>(
      "select child_id as id from app.season_registration where id = $1::uuid",
      [fam.ann.registrationId],
    );
    expect(kid[0]?.id).toBe(fam.ann.childId);
    const guardianRead = await fam.alice.get(
      `/v1/children/${fam.ann.childId}/teams/${sw.team[NAVY]}/schedule`,
    );
    expect(guardianRead.status, JSON.stringify(guardianRead.body)).toBe(200);
    expect((guardianRead.body as { upcoming: { id: string }[] }).upcoming.map((e) => e.id)).toEqual(
      [id],
    );
    // the coach no longer has the team (006)
    expectHidden(
      await teamSchedule(luis as NonNullable<typeof luis>, coachScope(sw.team[NAVY] as string)),
      await teamSchedule(sw.admin, s),
    );
    // no write is accepted
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const res of [
        await addEvents(sw.admin, s, practiceBody(sw.plan.firstTue)),
        await changeEvent(sw.admin, s, id, 1, { location: "Field 2" }),
        await cancelEvent(sw.admin, s, id, 1, "weather"),
        await deleteEvent(sw.admin, s, id, 1),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("season_archived");
      }
    });
  });
});
