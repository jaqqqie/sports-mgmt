// areas: schedules
/**
 * [US3, FR-005, FR-006, FR-007, FR-013, FR-014, FR-015, ADR 0014] An admin changes, cancels and deletes an event: versions and the
 * `EventVersionResponse`, the 204, `event_ended` / `event_cancelled` / `team_archived` / `season_archived`, 410 for an event on another team
 * or gone, the History card (oldest first, `isMe`), a notes-only change (200, no notice), `withinDay` and the audience counts (caller
 * excluded), deleting a cancelled event (204, no notice) and a live one (the "removed" notice, urgent within 24 hours), and the edit
 * conflict body (`changedBy`, `changedAt`, no `current`).
 * Each 410 is paired with the right path's 200 via `expectHidden`.
 */

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoaches,
  addFamilies,
  addOk,
  adminScope,
  cancelEvent,
  cancelOk,
  changeEvent,
  changeOk,
  deleteEvent,
  deleteOk,
  detailOk,
  errorOf,
  eventAudit,
  eventDetail,
  eventRows,
  expectHidden,
  expectNoWrites,
  type Families,
  GOLD,
  gameBody,
  NAVY,
  PARK3,
  pastEvent,
  practiceBody,
  type ScheduleWorld,
  scheduleNotices,
  scheduleOk,
  scheduleWorld,
  soonSlot,
  teamSchedule,
  WHITE,
} from "./_schedule-util.js";
import { addCoAdminWithMfa, assignStaff, shiftIso } from "./_util.js";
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
let admin2: Actor;
const N = () => adminScope(sw, sw.team[NAVY] as string);
const G = () => adminScope(sw, sw.team[GOLD] as string);

/** A practice on Navy, a week or more out, version 1. */
async function freshPractice(offsetDays = 20, team = N()) {
  const date = shiftIso(sw.today, offsetDays);
  const r = await addOk(sw.admin, team, practiceBody(date));
  return { id: r.out.eventIds[0] as string, date };
}

beforeAll(async () => {
  sw = await scheduleWorld(w, "scd");
  fam = await addFamilies(w, sw, "scd");
  await addCoaches(w, sw, "scd", ["luis", "kendra"]);
  admin2 = await w.signIn("scd-admin2", {
    profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550178" },
  });
  await addCoAdminWithMfa(sw.admin, sw.org.orgId, admin2);
}, 240_000);

describe("[US3-2, FR-006] change", () => {
  it("a patch returns the next version, the schedule shows the new values and the 'Changed: was' mark; the event page agrees", async () => {
    const { id, date } = await freshPractice();
    expect(await changeOk(sw.admin, N(), id, 1, { startTime: "17:30", location: "Field 9" })).toBe(
      2,
    );
    const e = (await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === id);
    expect(e).toMatchObject({
      version: 2,
      startTime: "17:30",
      endTime: "19:30",
      location: "Field 9",
      date,
    });
    expect(e?.changed).toEqual({ was: { startTime: "18:00", location: PARK3 } });
    const d = await detailOk(sw.admin, N(), id);
    expect(d.event).toEqual(e);
    expect(d.can).toEqual({ edit: true, cancel: true, delete: true });
    expect(d.noticeActor).toBeNull();
  });

  it("only the last change is remembered, and the notes are not part of the mark", async () => {
    const { id, date } = await freshPractice(21);
    await changeOk(sw.admin, N(), id, 1, { startTime: "17:30" });
    await changeOk(sw.admin, N(), id, 2, { date: shiftIso(date, 1), notes: "Bring water" });
    const e = (await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === id);
    // the second save changed the date (and the notes): "was" holds that save's old date only, not the first save's start
    expect(e?.changed).toEqual({ was: { date } });
    expect(e?.notes).toBe("Bring water");
  });

  it("a stale version is 409 edit_conflict and writes nothing; a patch that changes nothing is 200 with the same version and writes nothing", async () => {
    const { id } = await freshPractice(22);
    await changeOk(sw.admin, N(), id, 1, { location: "Field 2" });
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const stale = await changeEvent(sw.admin, N(), id, 1, { location: "Field 3" });
      expect(stale.status, JSON.stringify(stale.body)).toBe(409);
      expect(errorOf(stale).code).toBe("edit_conflict");
      const same = await changeEvent(sw.admin, N(), id, 2, { location: "Field 2" });
      expect(same.status, JSON.stringify(same.body)).toBe(200);
      expect(same.body).toEqual({ version: 2 });
    });
  });

  it("[US1-6] a date outside the season or in the past is 422, and a patch cannot change the kind", async () => {
    const { id } = await freshPractice(23);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const out = await changeEvent(sw.admin, N(), id, 1, { date: shiftIso(sw.endDate, 1) });
      expect(out.status, JSON.stringify(out.body)).toBe(422);
      expect(errorOf(out).fields).toEqual({ date: "outside_season" });
      const past = await changeEvent(sw.admin, N(), id, 1, { date: shiftIso(sw.today, -1) });
      expect(past.status, JSON.stringify(past.body)).toBe(422);
      expect(errorOf(past).fields).toEqual({ date: "past" });
      const end = await changeEvent(sw.admin, N(), id, 1, { startTime: "20:00" });
      expect(end.status).toBe(422);
      expect(errorOf(end).fields).toEqual({ endTime: "before_start" });
      const kind = await changeEvent(sw.admin, N(), id, 1, { kind: "game" });
      expect(kind.status, JSON.stringify(kind.body)).toBe(422);
      const empty = await changeEvent(sw.admin, N(), id, 1, {});
      expect(empty.status).toBe(422);
    });
  });

  it("[US3-2, FR-014] a notes-only change is 200: version and audit entry, no notice to anyone", async () => {
    const { id } = await freshPractice(24);
    const notices = async () =>
      (await scheduleNotices(fam.alice)).filter((n) => n.kind === "schedule_event_changed").length;
    const noticesBefore = await notices();
    const auditBefore = (await eventAudit(w, sw.seasonId, "team\\_event.changed")).length;
    expect(await changeOk(sw.admin, N(), id, 1, { notes: "Bring water" })).toBe(2);
    expect(await notices()).toBe(noticesBefore);
    expect((await eventAudit(w, sw.seasonId, "team\\_event.changed")).length).toBe(auditBefore + 1);
    expect((await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === id)?.changed).toBeNull();
    // a change to anything else does send one
    await changeOk(sw.admin, N(), id, 2, { endTime: "20:00" });
    expect(await notices()).toBe(noticesBefore + 1);
  });
});

describe("[US3-4, FR-005, FR-007] cancel", () => {
  it("cancel keeps the event on the schedule with its reason; Other needs the typed text (up to 60), another reason takes none", async () => {
    const { id } = await freshPractice(25);
    await expectNoWrites(w, [sw.org.orgId], async () => {
      const noText = await cancelEvent(sw.admin, N(), id, 1, "other", null);
      expect(noText.status).toBe(422);
      expect(Object.keys(errorOf(noText).fields ?? {})).toContain("reasonText");
      const extra = await cancelEvent(sw.admin, N(), id, 1, "weather", "rain");
      expect(extra.status).toBe(422);
      const long = await cancelEvent(sw.admin, N(), id, 1, "other", "x".repeat(61));
      expect(long.status).toBe(422);
    });
    expect(await cancelOk(sw.admin, N(), id, 1, "other", "Field flooded")).toBe(2);
    const e = (await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === id);
    expect(e?.cancelled).toEqual({ reason: "other", reasonText: "Field flooded" });
    const d = await detailOk(sw.admin, N(), id);
    expect(d.can).toEqual({ edit: false, cancel: false, delete: true }); // delete stays true when cancelled
  });

  it("[FR-005] a cancelled event can't be changed or cancelled again (409 event_cancelled); it can be deleted (204) with no notice", async () => {
    const { id } = await freshPractice(26);
    await cancelOk(sw.admin, N(), id, 1, "heat");
    const removedBefore = (await scheduleNotices(fam.alice)).filter(
      (n) => n.kind === "schedule_event_removed",
    ).length;
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const res of [
        await changeEvent(sw.admin, N(), id, 2, { location: "Field 2" }),
        await cancelEvent(sw.admin, N(), id, 2, "weather"),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("event_cancelled");
      }
    });
    await deleteOk(sw.admin, N(), id, 2);
    expect((await eventRows(w, sw.team[NAVY] as string)).map((r) => r.id)).not.toContain(id);
    // families were told when it was cancelled: deleting a cancelled event sends nothing, but is audited
    expect(
      (await scheduleNotices(fam.alice)).filter((n) => n.kind === "schedule_event_removed").length,
    ).toBe(removedBefore);
    const deleted = (await eventAudit(w, sw.seasonId, "team\\_event.deleted")).filter((a) =>
      a.team_event_ids?.includes(id),
    );
    expect(deleted).toHaveLength(1);
  });
});

describe("[US3-7, FR-005] events that have ended, and archived teams and seasons", () => {
  it("an ended event is 409 event_ended for change, cancel and delete, and its page offers no buttons", async () => {
    const id = await pastEvent(w, sw, NAVY, { daysAgo: 4 });
    const d = await detailOk(sw.admin, N(), id);
    expect(d.event.ended).toBe(true);
    expect(d.can).toEqual({ edit: false, cancel: false, delete: false });
    await expectNoWrites(w, [sw.org.orgId], async () => {
      for (const res of [
        await changeEvent(sw.admin, N(), id, 1, { location: "Field 2" }),
        await cancelEvent(sw.admin, N(), id, 1, "weather"),
        await deleteEvent(sw.admin, N(), id, 1),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("event_ended");
      }
    });
    // the same calls on an event still to come are accepted: the refusal was about the event, not the route
    const live = await freshPractice(27);
    expect(await changeOk(sw.admin, N(), live.id, 1, { location: "Field 2" })).toBe(2);
  });

  it("[US1-7] an archived team (only possible with nothing to come) answers team_archived before event_ended; an archived season answers season_archived first", async () => {
    const sx = await scheduleWorld(w, "scd-arch", { teams: [WHITE, GOLD] });
    const t = adminScope(sx, sx.team[WHITE] as string);
    const old = await pastEvent(w, sx, WHITE, { daysAgo: 2 });
    const arch = await sx.admin.post(`${t.base}/archive`, { expectedVersion: 1 });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    const g = adminScope(sx, sx.team[GOLD] as string);
    const live = (await addOk(sx.admin, g, practiceBody(sx.plan.firstTue))).out
      .eventIds[0] as string;
    await expectNoWrites(w, [sx.org.orgId], async () => {
      for (const res of [
        await changeEvent(sx.admin, t, old, 1, { location: "Field 2" }),
        await cancelEvent(sx.admin, t, old, 1, "weather"),
        await deleteEvent(sx.admin, t, old, 1),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("team_archived");
      }
    });
    const season = await sx.admin.get<{ version: number }>(
      `/v1/admin/orgs/${sx.org.orgId}/seasons/${sx.seasonId}`,
    );
    const sa = await sx.admin.post(
      `/v1/admin/orgs/${sx.org.orgId}/seasons/${sx.seasonId}/archive`,
      {
        expectedVersion: season.body.version,
      },
    );
    expect(sa.status, JSON.stringify(sa.body)).toBe(200);
    await expectNoWrites(w, [sx.org.orgId], async () => {
      for (const res of [
        await changeEvent(sx.admin, g, live, 1, { location: "Field 2" }),
        await cancelEvent(sx.admin, g, live, 1, "weather"),
        await deleteEvent(sx.admin, g, live, 1),
      ]) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(errorOf(res).code).toBe("season_archived");
      }
    });
  });
});

describe("[US3-5, FR-014, FR-015] delete", () => {
  it("deleting an event to come sends the 'removed' notice, which names no event (team_event_id is null) and is not urgent a week out", async () => {
    const { id, date } = await freshPractice(28);
    await deleteOk(sw.admin, N(), id, 1);
    const removed = (await scheduleNotices(fam.alice)).filter(
      (n) => n.kind === "schedule_event_removed" && n.params.eventDate === date,
    );
    expect(removed).toHaveLength(1);
    expect(removed[0]?.urgent).toBe(false);
    expect(removed[0]?.params).toMatchObject({
      eventKind: "practice",
      eventDate: date,
      startTime: "18:00",
      teamName: NAVY,
    });
    expect(removed[0]?.target).toMatchObject({ type: "child_schedule", teamId: sw.team[NAVY] });
  });

  it("within 24 hours the removal is urgent", async () => {
    const slot = soonSlot();
    const id = (
      await addOk(
        sw.admin,
        N(),
        practiceBody(slot.date, { startTime: slot.startTime, endTime: slot.endTime }),
      )
    ).out.eventIds[0] as string;
    expect((await detailOk(sw.admin, N(), id)).withinDay).toBe(true);
    await deleteOk(sw.admin, N(), id, 1);
    const removed = (await scheduleNotices(fam.bob)).filter(
      (n) =>
        n.kind === "schedule_event_removed" &&
        n.params.eventDate === slot.date &&
        n.params.startTime === slot.startTime,
    );
    expect(removed).toHaveLength(1);
    expect(removed[0]?.urgent).toBe(true);
  });

  it("[T092, FR-014, FR-015] cancelled, then deleted within 24 hours: the cancellation was the one (urgent) notice; the delete sends none and nothing more is urgent", async () => {
    const slot = soonSlot();
    const id = (
      await addOk(
        sw.admin,
        N(),
        practiceBody(slot.date, { startTime: slot.startTime, endTime: slot.endTime }),
      )
    ).out.eventIds[0] as string;
    const count = async () => {
      const all = await scheduleNotices(fam.bob);
      return {
        ids: all.map((n) => n.id).sort(),
        removed: all.filter((n) => n.kind === "schedule_event_removed").length,
        urgent: all.filter((n) => n.urgent).length,
      };
    };
    const beforeCancel = await count();
    await cancelOk(sw.admin, N(), id, 1, "lightning");
    const afterCancel = await count();
    expect(afterCancel.urgent).toBe(beforeCancel.urgent + 1); // the cancellation is urgent
    await deleteOk(sw.admin, N(), id, 2);
    expect(await count()).toEqual(afterCancel); // no notice at all, so nothing more is urgent
  });
});

describe("[US3-1, US3-5, FR-007] 410: an event on another team, in another org, or gone", () => {
  it("every verb on an event id that is not this team's, or that was deleted, is 410 gone; the right path reads 200", async () => {
    const goldEvent = (await addOk(sw.admin, G(), practiceBody(shiftIso(sw.today, 30)))).out
      .eventIds[0] as string;
    const mine = await freshPractice(31);
    const control = await teamSchedule(sw.admin, N());
    // an event of Gold under Navy's path, and a random id
    for (const id of [goldEvent, randomUUID()]) {
      expectHidden(await eventDetail(sw.admin, N(), id), control, 410);
      expectHidden(await changeEvent(sw.admin, N(), id, 1, { location: "Field 2" }), control, 410);
      expectHidden(await cancelEvent(sw.admin, N(), id, 1, "weather"), control, 410);
      expectHidden(await deleteEvent(sw.admin, N(), id, 1), control, 410);
    }
    // an event of another org under this org's path
    const other = await scheduleWorld(w, "scd-other", { teams: [NAVY] });
    const foreign = (
      await addOk(
        other.admin,
        adminScope(other, other.team[NAVY] as string),
        practiceBody(other.plan.firstTue),
      )
    ).out.eventIds[0] as string;
    expectHidden(await eventDetail(sw.admin, N(), foreign), control, 410);
    expectHidden(
      await changeEvent(sw.admin, N(), foreign, 1, { location: "Field 2" }),
      control,
      410,
    );
    expect(
      (await eventRows(w, other.team[NAVY] as string)).find((r) => r.id === foreign)?.version,
    ).toBe(1);
    // a deleted event
    await deleteOk(sw.admin, N(), mine.id, 1);
    expectHidden(await eventDetail(sw.admin, N(), mine.id), control, 410);
    expectHidden(await deleteEvent(sw.admin, N(), mine.id, 1), control, 410);
  });
});

describe("[US3-1, FR-009] History: admins only, oldest first, with isMe", () => {
  it("added, changed, cancelled in order with the actors; the other admin sees isMe false for the first admin's entries", async () => {
    const { id } = await freshPractice(32);
    await changeOk(sw.admin, N(), id, 1, { startTime: "17:30" });
    await cancelOk(admin2, N(), id, 2, "weather");
    const mine = await detailOk(sw.admin, N(), id);
    const h = mine.history;
    expect(h?.map((x) => x.action)).toEqual(["added", "changed", "cancelled"]);
    expect(h?.map((x) => x.actor.isMe)).toEqual([true, true, false]);
    expect(h?.[1]?.changes).toEqual([{ field: "startTime", from: "18:00", to: "17:30" }]);
    expect(h?.[2]).toMatchObject({ reason: "weather", reasonText: null, changes: [] });
    expect(h?.[0]?.changes).toEqual([]);
    const times = h?.map((x) => x.at) ?? [];
    expect([...times].sort()).toEqual(times);
    expect(h?.every((x) => x.on === sw.today)).toBe(true); // org-local date of the entry (ADR 0013)
    const theirs = (await detailOk(admin2, N(), id)).history;
    expect(theirs?.map((x) => x.actor.isMe)).toEqual([false, false, true]);
    expect(theirs?.[2]?.actor.name).toContain(admin2.firstName);
  });
});

describe("[US3-3, FR-017] the cancel sheet's numbers", () => {
  it("audience counts 3 players and 2 coaches, and drops the caller when the caller is one of the coaches", async () => {
    const { id } = await freshPractice(33);
    // Ann, Ben and Cal are on Navy; Luis and Kendra coach it; the admin coaches nothing
    expect((await detailOk(sw.admin, N(), id)).audience).toEqual({ playerCount: 3, coachCount: 2 });
    expect((await detailOk(sw.admin, N(), id)).withinDay).toBe(false);
    // a second admin who is also an assistant on Navy: three coaches for Dana, two for him (the caller is left out)
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team[NAVY] as string,
      admin2.userId,
      "assistant",
    );
    expect((await detailOk(sw.admin, N(), id)).audience).toEqual({ playerCount: 3, coachCount: 3 });
    expect((await detailOk(admin2, N(), id)).audience).toEqual({ playerCount: 3, coachCount: 2 });
  });
});

describe("[ADR 0014, US3-8] the edit conflict", () => {
  it("names who changed it and when, carries no current event, and says isMe for the same admin", async () => {
    const { id } = await freshPractice(34);
    await changeOk(admin2, N(), id, 1, { location: "Field 5" });
    const mine = await changeEvent(sw.admin, N(), id, 1, { location: "Field 6" });
    expect(mine.status, JSON.stringify(mine.body)).toBe(409);
    const c = errorOf(mine).conflict;
    expect(errorOf(mine).code).toBe("edit_conflict");
    expect(c?.changedBy).toMatchObject({ isMe: false });
    expect(c?.changedBy?.name).toContain(admin2.firstName);
    expect(Number.isNaN(Date.parse(c?.changedAt ?? ""))).toBe(false);
    expect(c).not.toHaveProperty("current");
    const self = await changeEvent(admin2, N(), id, 1, { location: "Field 6" });
    expect(errorOf(self).conflict?.changedBy).toMatchObject({ isMe: true });
    // cancel and delete are version-checked the same way
    expect(errorOf(await cancelEvent(sw.admin, N(), id, 1, "heat")).code).toBe("edit_conflict");
    expect(errorOf(await deleteEvent(sw.admin, N(), id, 1)).code).toBe("edit_conflict");
    // and the stored event is what the first save left
    expect((await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === id)).toMatchObject({
      version: 2,
      location: "Field 5",
    });
  });
});

describe("[FR-005] an event can be read only through its own team's path", () => {
  it("a game: the same verbs work on games (opponent and Home/Away change)", async () => {
    const g = (await addOk(sw.admin, N(), gameBody(shiftIso(sw.today, 35)))).out
      .eventIds[0] as string;
    expect(
      await changeOk(sw.admin, N(), g, 1, { opponent: "Kerrville Knights", homeAway: "away" }),
    ).toBe(2);
    const e = (await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === g);
    expect(e).toMatchObject({ opponent: "Kerrville Knights", homeAway: "away", kind: "game" });
    await cancelOk(sw.admin, N(), g, 2, "field_closed");
    expect(
      (await scheduleOk(sw.admin, N())).upcoming.find((x) => x.id === g)?.cancelled?.reason,
    ).toBe("field_closed");
  });
});
