// areas: schedules, notices
/**
 * [SC-006, FR-013, FR-014, FR-015, US5-4, US3-5, R6, R16, R17] Notices, audit and activity for schedule saves.
 * Per save: one notice per guardian (one per guardian, never per child) and per coach, the actor left out, a guardian who also coaches
 * only as guardian; the params are the whitelisted keys and carry no contact or birth date; `urgent` is sent on every item; `pinned` is on
 * the first page only (unread urgent, newest first, at most 20) and `items` exclude them on every page, with no duplicate or gap across
 * three pages while pinned rows are opened between pages; after `POST /v1/notices/{id}/read` the row is in `items`; the target of each
 * of the eight kinds, including a coach who is also an admin (the event, not the org: R17); org activity lines with `schedule` for the
 * four actions ("You …" for one's own); `team_event.*` dropped for a reader without `schedules.read`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { addOfficeRole } from "./_office.js";
import { enrol, putOn } from "./_roster-util.js";
import {
  addCoaches,
  addFamilies,
  addOk,
  adminScope,
  cancelOk,
  changeOk,
  coachScope,
  D34,
  deleteOk,
  eventAudit,
  type Families,
  GOLD,
  gameBody,
  NAVY,
  noticePage,
  orgActivity,
  practiceBody,
  type RawScheduleNotice,
  repeatBody,
  type ScheduleWorld,
  SIXTH,
  scheduleNotices,
  scheduleWorld,
  soonSlot,
} from "./_schedule-util.js";
import { defineTestRole, enrollMfa, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const WHITELIST = new Set([
  "orgName",
  "teamName",
  "actorName",
  "actorRoleLabel",
  "childFirstNames",
  "eventKind",
  "eventCount",
  "eventDate",
  "startTime",
  "opponent",
  "changes",
  "cancelReason",
  "cancelReasonText",
]);

let sw: ScheduleWorld;
let fam: Families;
let luis: Actor;
let kendra: Actor;
let marcus: Actor;
const N = () => adminScope(sw, sw.team[NAVY] as string);
const G = () => adminScope(sw, sw.team[GOLD] as string);
const X = () => adminScope(sw, sw.team[SIXTH] as string);
const date = (n: number) => shiftIso(sw.today, n);
const nav = () => sw.team[NAVY] as string;

/** The actor's schedule notices of one kind about the event dated `d` (a single save per date in these tests). */
const about = async (a: Actor, kind: string, d: string): Promise<RawScheduleNotice[]> =>
  (await scheduleNotices(a)).filter((n) => n.kind === kind && n.params.eventDate === d);

beforeAll(async () => {
  sw = await scheduleWorld(w, "sn", { teams: [NAVY, GOLD, SIXTH] });
  fam = await addFamilies(w, sw, "sn");
  const c = await addCoaches(w, sw, "sn", ["luis", "kendra", "marcus"]);
  luis = c.luis as Actor;
  kendra = c.kendra as Actor;
  marcus = c.marcus as Actor;
  // Luis is also a guardian of a child on Navy: one notice per save for him, the guardian's
  const lia = await enrol(w, sw, luis, { first: "Lia", last: "Ortega", grade: "3", division: D34 });
  await putOn(sw, lia.registrationId, NAVY);
}, 300_000);

describe("[SC-006, FR-014] one notice per person per save", () => {
  it("a single add: each guardian once (one for Ann and Ben together), each coach once, a guardian who coaches once as guardian, the actor and other teams' people never", async () => {
    const d = date(10);
    const r = await addOk(sw.admin, N(), gameBody(d));
    const eventId = r.out.eventIds[0] as string;
    const alice = await about(fam.alice, "schedule_event_added", d);
    expect(alice).toHaveLength(1); // alice has Ann and Ben on Navy: one notice, naming both
    expect(alice[0]?.params).toMatchObject({
      orgName: sw.org.orgName,
      teamName: NAVY,
      eventKind: "game",
      eventCount: 1,
      eventDate: d,
      startTime: "09:00",
      opponent: "Helotes Hawks",
    });
    expect([...((alice[0]?.params.childFirstNames ?? []) as string[])].sort()).toEqual([
      "Ann",
      "Ben",
    ]);
    expect(alice[0]?.audience).toBe("guardian");
    expect((await about(fam.bob, "schedule_event_added", d))[0]?.params.childFirstNames).toEqual([
      "Cal",
    ]);
    // Luis: the guardian's notice (Lia) and no staff notice
    expect(await about(luis, "schedule_event_added", d)).toHaveLength(1);
    expect(await about(luis, "staff_schedule_event_added", d)).toEqual([]);
    // Kendra: a coach, no child on the team
    const k = await about(kendra, "staff_schedule_event_added", d);
    expect(k).toHaveLength(1);
    expect(k[0]?.audience).toBe("subject");
    expect(k[0]?.params).not.toHaveProperty("childFirstNames");
    expect(k[0]?.params).toMatchObject({ teamName: NAVY, eventKind: "game", eventDate: d });
    // nobody else: Gold's family, Marcus (6th Navy), the actor
    for (const other of [fam.priya, fam.sam, marcus, sw.admin]) {
      const all = (await scheduleNotices(other)).filter((n) => n.params.eventDate === d);
      expect(all, other.label).toEqual([]);
    }
    expect(eventId).toBeTruthy();
  });

  it("a repeat is one notice per person, counting the practices and naming no date", async () => {
    const r = await addOk(
      sw.admin,
      N(),
      repeatBody({ firstDate: date(40), untilDate: date(42), weekdays: [1, 2, 3, 4, 5, 6, 7] }),
    );
    expect(r.out.added.count).toBe(3);
    const mine = (await scheduleNotices(fam.alice)).filter(
      (n) => n.kind === "schedule_event_added" && n.params.eventCount === 3,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]?.params).toMatchObject({ eventKind: "practice", eventCount: 3 });
    expect(mine[0]?.params).not.toHaveProperty("eventDate");
    expect(
      (await scheduleNotices(kendra)).filter(
        (n) => n.kind === "staff_schedule_event_added" && n.params.eventCount === 3,
      ),
    ).toHaveLength(1);
  });

  it("a team with no coach tells its guardians only; a team with no players tells its coach only", async () => {
    const dg = date(11);
    await addOk(sw.admin, G(), practiceBody(dg));
    // Gold: Leo's two guardians, one notice each; nobody coaches Gold in this world
    expect(await about(fam.priya, "schedule_event_added", dg)).toHaveLength(1);
    expect(await about(fam.sam, "schedule_event_added", dg)).toHaveLength(1);
    const dx = date(12);
    await addOk(sw.admin, X(), practiceBody(dx));
    // 6th Navy: Marcus is its only coach, nobody is on it
    expect(await about(marcus, "staff_schedule_event_added", dx)).toHaveLength(1);
    for (const other of [fam.alice, fam.bob, fam.priya, luis, kendra])
      expect((await scheduleNotices(other)).filter((n) => n.params.eventDate === dx)).toEqual([]);
  });

  it("the actor is left out even when he is a coach of the team: Luis's own save tells Kendra, not Luis", async () => {
    const d = date(13);
    await addOk(luis, coachScope(nav()), practiceBody(d));
    expect(await about(kendra, "staff_schedule_event_added", d)).toHaveLength(1);
    expect((await scheduleNotices(luis)).filter((n) => n.params.eventDate === d)).toEqual([]);
    // the guardians read the coach's name, from role data
    expect((await about(fam.alice, "schedule_event_added", d))[0]?.params).toMatchObject({
      actorName: "Luis Ortega",
    });
  });
});

describe("[FR-014, FR-015] changed, cancelled, removed: params and targets", () => {
  it("changed: the fields with was and now, the date before the change; guardians open the event, coaches open the team's event", async () => {
    const d = date(20);
    const id = (await addOk(sw.admin, N(), practiceBody(d))).out.eventIds[0] as string;
    await changeOk(sw.admin, N(), id, 1, { startTime: "17:30", location: "Field 9" });
    const a = await about(fam.alice, "schedule_event_changed", d);
    expect(a).toHaveLength(1);
    expect(a[0]?.urgent).toBe(false);
    const ch = a[0]?.params.changes as {
      fields: string[];
      was: Record<string, string | null>;
      now: Record<string, string | null>;
    };
    expect([...ch.fields].sort()).toEqual(["location", "startTime"]);
    expect(ch.was).toEqual({ startTime: "18:00", location: "Boerne City Park, Field 3" });
    expect(ch.now).toEqual({ startTime: "17:30", location: "Field 9" });
    expect(a[0]?.target).toEqual({
      type: "child_event",
      childId: expect.any(String),
      teamId: nav(),
      eventId: id,
    });
    expect([fam.ann.childId, fam.ben.childId]).toContain(a[0]?.target.childId);
    const k = await about(kendra, "staff_schedule_event_changed", d);
    expect(k[0]?.target).toEqual({ type: "team_event", teamId: nav(), eventId: id });
  });

  it("cancelled: the reason (the typed text for Other); a deleted event's old notice opens the schedule, not a gone event", async () => {
    const d = date(21);
    const id = (await addOk(sw.admin, N(), practiceBody(d))).out.eventIds[0] as string;
    await cancelOk(sw.admin, N(), id, 1, "other", "Field flooded");
    const a = (await about(fam.alice, "schedule_event_cancelled", d))[0];
    expect(a?.params).toMatchObject({
      eventKind: "practice",
      eventDate: d,
      startTime: "18:00",
      cancelReason: "other",
      cancelReasonText: "Field flooded",
    });
    expect(a?.target).toMatchObject({ type: "child_event", teamId: nav(), eventId: id });
    expect((await about(kendra, "staff_schedule_event_cancelled", d))[0]?.target).toEqual({
      type: "team_event",
      teamId: nav(),
      eventId: id,
    });
    // a cancelled event may be deleted (no notice); the earlier notice then opens the schedule
    await deleteOk(sw.admin, N(), id, 2);
    expect((await about(fam.alice, "schedule_event_cancelled", d))[0]?.target).toEqual({
      type: "child_schedule",
      childId: expect.any(String),
      teamId: nav(),
    });
    expect((await about(kendra, "staff_schedule_event_cancelled", d))[0]?.target).toEqual({
      type: "team_schedule",
      teamId: nav(),
    });
    expect(await about(fam.alice, "schedule_event_removed", d)).toEqual([]);
  });

  it("added opens the schedule, never the event; removed opens the schedule and names the date and time", async () => {
    const d = date(22);
    const id = (await addOk(sw.admin, N(), practiceBody(d))).out.eventIds[0] as string;
    expect((await about(fam.bob, "schedule_event_added", d))[0]?.target).toEqual({
      type: "child_schedule",
      childId: fam.cal.childId,
      teamId: nav(),
    });
    expect((await about(kendra, "staff_schedule_event_added", d))[0]?.target).toEqual({
      type: "team_schedule",
      teamId: nav(),
    });
    await deleteOk(sw.admin, N(), id, 1);
    const removed = (await about(fam.bob, "schedule_event_removed", d))[0];
    expect(removed?.params).toMatchObject({
      eventKind: "practice",
      eventDate: d,
      startTime: "18:00",
    });
    expect(removed?.target).toEqual({
      type: "child_schedule",
      childId: fam.cal.childId,
      teamId: nav(),
    });
    expect((await about(kendra, "staff_schedule_event_removed", d))[0]?.target).toEqual({
      type: "team_schedule",
      teamId: nav(),
    });
  });

  it("[R17] an admin who is also the team's head coach opens the event, not the org page (Marcus on 6th Navy)", async () => {
    const d = date(23);
    const id = (await addOk(sw.admin, X(), practiceBody(d))).out.eventIds[0] as string;
    await changeOk(sw.admin, X(), id, 1, { location: "Field 3" });
    const n = (await about(marcus, "staff_schedule_event_changed", d))[0];
    expect(n?.organizationId).toBe(sw.org.orgId);
    expect(n?.target).toEqual({ type: "team_event", teamId: sw.team[SIXTH], eventId: id });
    const added = (await about(marcus, "staff_schedule_event_added", d))[0];
    expect(added?.target).toEqual({ type: "team_schedule", teamId: sw.team[SIXTH] });
  });
});

describe("[FR-014, ADR 0008, Principle II] the params are whitelisted and carry no contact or birth date", () => {
  it("every schedule notice of a guardian and of a coach holds only the whitelisted keys, and nothing that looks like contact or birth data", async () => {
    for (const who of [fam.alice, fam.bob, fam.priya, kendra, luis, marcus]) {
      const list = await scheduleNotices(who);
      expect(list.length, who.label).toBeGreaterThanOrEqual(1);
      for (const n of list) {
        for (const key of Object.keys(n.params))
          expect(WHITELIST.has(key), `${n.kind}: ${key}`).toBe(true);
        // key names only: the values are free text and could hold any letters (a random org name)
        expect(Object.keys(n.params).join(" ")).not.toMatch(/email|phone|birth|dob|contact/i);
        const text = JSON.stringify(n.params);
        expect(text).not.toContain(sw.admin.email);
        expect(text).not.toContain(sw.admin.phone);
      }
    }
  });
});

describe("[FR-015, R6, R16] urgent, pinned and the three pages", () => {
  let pw: ScheduleWorld;
  let pf: Families;
  let eventId: string;
  const P = () => adminScope(pw, pw.team[NAVY] as string);

  beforeAll(async () => {
    pw = await scheduleWorld(w, "sn-pin", { teams: [NAVY, GOLD] });
    pf = await addFamilies(w, pw, "sn-pin");
    // 24 practices, one save each: 24 "added" notices for alice, none urgent
    for (let i = 0; i < 24; i++)
      await addOk(pw.admin, P(), practiceBody(shiftIso(pw.today, 3 + i)));
    // one practice within 24 hours, changed 5 times: 5 urgent notices (and the "added" one is not urgent)
    const slot = soonSlot();
    eventId = (
      await addOk(
        pw.admin,
        P(),
        practiceBody(slot.date, { startTime: slot.startTime, endTime: slot.endTime }),
      )
    ).out.eventIds[0] as string;
    for (let v = 1; v <= 5; v++)
      await changeOk(pw.admin, P(), eventId, v, { location: `Urgent field ${v}` });
  }, 300_000);

  it("`urgent` is sent on every item; `pinned` (first page only) holds the unread urgent ones, newest first; `items` exclude them", async () => {
    const page = await noticePage(pf.alice, { limit: 10 });
    for (const n of [...(page.pinned ?? []), ...page.items])
      expect(typeof n.urgent).toBe("boolean");
    expect(page.pinned).toHaveLength(5);
    expect(
      page.pinned?.every((n) => n.urgent === true && n.kind === "schedule_event_changed"),
    ).toBe(true);
    const locations = (page.pinned ?? []).map(
      (n) => (n.params.changes as { now: { location: string } }).now.location,
    );
    expect(locations).toEqual([1, 2, 3, 4, 5].reverse().map((v) => `Urgent field ${v}`)); // newest first
    const pinnedIds = new Set((page.pinned ?? []).map((n) => n.id));
    expect(page.items.some((n) => pinnedIds.has(n.id))).toBe(false);
    expect(page.items).toHaveLength(10);
    // a coach-less guardian of another team never sees these
    expect((await noticePage(pf.priya)).pinned ?? []).toEqual([]);
  });

  it("[R6] three pages, pinned rows opened between pages: every notice exactly once, no duplicate and no gap", async () => {
    const seen: string[] = [];
    const first = await noticePage(pf.alice, { limit: 10 });
    seen.push(...(first.pinned ?? []).map((n) => n.id), ...first.items.map((n) => n.id));
    // open two of the pinned rows between the pages
    const pinned = (first.pinned ?? []).map((n) => n.id);
    for (const id of pinned.slice(0, 2))
      expect((await pf.alice.post(`/v1/notices/${id}/read`)).status).toBe(204);
    const second = await noticePage(pf.alice, { limit: 10, cursor: first.nextCursor as string });
    expect(second.pinned ?? []).toEqual([]); // first page only
    seen.push(...second.items.map((n) => n.id));
    for (const id of pinned.slice(2))
      expect((await pf.alice.post(`/v1/notices/${id}/read`)).status).toBe(204);
    const third = await noticePage(pf.alice, { limit: 10, cursor: second.nextCursor as string });
    expect(third.pinned ?? []).toEqual([]);
    seen.push(...third.items.map((n) => n.id));
    expect(first.nextCursor).not.toBeNull();
    expect(second.nextCursor).not.toBeNull();
    expect(new Set(seen).size, "no duplicate").toBe(seen.length);
    let rest = third.nextCursor;
    while (rest) {
      const more = await noticePage(pf.alice, { limit: 10, cursor: rest });
      expect(more.pinned ?? []).toEqual([]);
      seen.push(...more.items.map((n) => n.id));
      rest = more.nextCursor;
    }
    const all = await w.sql<{ id: string }>(
      "select id from app.notice where recipient_adult_id = $1::uuid",
      [pf.alice.userId],
    );
    expect(new Set(seen), "no gap").toEqual(new Set(all.map((r) => r.id)));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("after POST /v1/notices/{id}/read the row is in items and no longer pinned; the others stay pinned", async () => {
    const guardian = pf.bob; // Cal's guardian: five urgent notices too
    const before = await noticePage(guardian, { limit: 50 });
    expect(before.pinned).toHaveLength(5);
    const target = (before.pinned as RawScheduleNotice[])[0] as RawScheduleNotice;
    expect(before.items.map((n) => n.id)).not.toContain(target.id);
    expect((await guardian.post(`/v1/notices/${target.id}/read`)).status).toBe(204);
    const after = await noticePage(guardian, { limit: 50 });
    expect((after.pinned ?? []).map((n) => n.id)).not.toContain(target.id);
    expect(after.pinned).toHaveLength(4);
    expect(after.items.map((n) => n.id)).toContain(target.id);
  });

  it("at most 20 are pinned, newest first", async () => {
    const slot = soonSlot();
    const id = (
      await addOk(
        pw.admin,
        goldOf(pw),
        practiceBody(slot.date, { startTime: slot.startTime, endTime: slot.endTime }),
      )
    ).out.eventIds[0] as string;
    for (let v = 1; v <= 22; v++)
      await changeOk(pw.admin, goldOf(pw), id, v, { location: `Gold field ${v}` });
    const page = await noticePage(pf.priya, { limit: 5 });
    expect(page.pinned).toHaveLength(20);
    const times = (page.pinned ?? []).map(
      (n) => (n.params.changes as { now: { location: string } }).now.location,
    );
    expect(times[0]).toBe("Gold field 22");
    expect(times[19]).toBe("Gold field 3");
    // [T086] the 2 unread urgent notices beyond the cap (fields 1 and 2) are in `items` exactly once across the pages;
    // the 20 pinned ones are in no page's `items`
    const pinnedIds = new Set((page.pinned ?? []).map((n) => n.id));
    const itemIds: string[] = [];
    const itemLocations: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 40; i++) {
      const p: Awaited<ReturnType<typeof noticePage>> = await noticePage(pf.priya, {
        limit: 5,
        ...(cursor === null ? {} : { cursor }),
      });
      if (cursor !== null) expect(p.pinned ?? []).toEqual([]);
      for (const n of p.items) {
        itemIds.push(n.id);
        const now = (n.params.changes as { now?: { location?: string } } | undefined)?.now
          ?.location;
        if (n.urgent && now) itemLocations.push(now);
      }
      cursor = p.nextCursor;
      if (cursor === null) break;
    }
    expect(itemIds.some((i) => pinnedIds.has(i))).toBe(false);
    expect(new Set(itemIds).size, "no duplicate").toBe(itemIds.length);
    expect(itemLocations.sort()).toEqual(["Gold field 1", "Gold field 2"]);
  });

  it("[T082] an unread urgent notice older than the first page is in page 1's `pinned` and in no later page's `items`", async () => {
    const reader = await w.signIn("sn-old-urgent");
    const mk = async (stamp: string, urgent: boolean) =>
      (
        (await w.sql<{ id: string }>(
          `insert into app.notice (recipient_adult_id, kind, audience, urgent, created_at)
           values ($1::uuid, 'schedule_event_changed', 'guardian', $2::boolean, $3::timestamptz) returning id`,
          [reader.userId, urgent, stamp],
        )) as { id: string }[]
      )[0]?.id as string;
    const old = await mk("2026-01-01 09:00:00+00", true);
    const rest: string[] = [];
    for (let i = 0; i < 5; i++) rest.push(await mk(`2026-02-0${i + 1} 09:00:00+00`, false));
    const first = await noticePage(reader, { limit: 2 });
    expect((first.pinned ?? []).map((n) => n.id)).toEqual([old]);
    expect(first.items.map((n) => n.id)).toEqual([rest[4], rest[3]]);
    const seen = [...first.items.map((n) => n.id)];
    let cursor = first.nextCursor;
    while (cursor) {
      const p = await noticePage(reader, { limit: 2, cursor });
      expect(p.pinned ?? []).toEqual([]);
      expect(p.items.map((n) => n.id)).not.toContain(old);
      seen.push(...p.items.map((n) => n.id));
      cursor = p.nextCursor;
    }
    expect(seen).toEqual([...rest].reverse());
  });
});

function goldOf(world: ScheduleWorld) {
  return adminScope(world, world.team[GOLD] as string);
}

describe("[FR-013, SC-006] org activity", () => {
  it("one audit entry per save, and the four activity lines carry `schedule`; 'You' for the reader's own action", async () => {
    const d = date(30);
    const auditBefore = (await eventAudit(w, sw.seasonId)).length;
    const id = (await addOk(sw.admin, N(), practiceBody(d))).out.eventIds[0] as string;
    await changeOk(sw.admin, N(), id, 1, { location: "Field 2" });
    await cancelOk(sw.admin, N(), id, 2, "lightning");
    await deleteOk(sw.admin, N(), id, 3);
    const entries = (await eventAudit(w, sw.seasonId)).filter((a) =>
      a.team_event_ids?.includes(id),
    );
    expect(entries.map((e) => e.action)).toEqual([
      "team_event.added",
      "team_event.changed",
      "team_event.cancelled",
      "team_event.deleted",
    ]);
    expect((await eventAudit(w, sw.seasonId)).length).toBe(auditBefore + 4);
    const mine = (await orgActivity(sw.admin, sw.org.orgId)).filter(
      (i) => i.schedule?.eventDate === d,
    );
    expect(mine.map((i) => i.action).sort()).toEqual(
      [
        "team_event.added",
        "team_event.cancelled",
        "team_event.changed",
        "team_event.deleted",
      ].sort(),
    );
    expect(mine.every((i) => i.actor.isMe === true)).toBe(true);
    expect(mine.find((i) => i.action === "team_event.cancelled")?.schedule).toEqual({
      teamName: NAVY,
      eventKind: "practice",
      eventCount: 1,
      eventDate: d,
      reason: "lightning",
      reasonText: null,
    });
  });

  it("[T101] a team_event entry whose snapshot has no valid kind or date is left out of the list, not shown as a practice on 1970-01-01; a good one beside it is shown", async () => {
    const d = date(33);
    await addOk(sw.admin, N(), practiceBody(d)); // the control line
    const insert = async (after: Record<string, unknown>) =>
      (
        (await w.sql<{ id: string }>(
          `insert into audit.entry (actor_kind, actor_display_name, action, organization_ids, team_event_ids, before, after)
           values ('adult', 'Broken Snapshot', 'team_event.cancelled', array[$1::uuid], array[gen_random_uuid()], $2::jsonb, $3::jsonb)
           returning id::text as id`,
          [sw.org.orgId, JSON.stringify({}), JSON.stringify(after)],
        )) as { id: string }[]
      )[0]?.id as string;
    await insert({ teamName: NAVY, reason: "heat" });
    const items = await orgActivity(sw.admin, sw.org.orgId);
    expect(
      items.some((i) => i.schedule?.eventDate === d),
      "the control line is listed",
    ).toBe(true);
    expect(items.some((i) => i.actor.name === "Broken Snapshot")).toBe(false);
    expect(items.some((i) => i.schedule?.eventDate === "1970-01-01")).toBe(false);
  });

  it("a second admin sees the same lines with the first admin's name; a reader without schedules.read sees none of them (the admin's list first proves they exist)", async () => {
    const d = date(31);
    const id = (await addOk(sw.admin, N(), practiceBody(d))).out.eventIds[0] as string;
    await cancelOk(sw.admin, N(), id, 1, "heat");
    // the control: the admin's activity holds the lines
    const admin = await orgActivity(sw.admin, sw.org.orgId);
    expect(
      admin
        .filter((i) => i.schedule?.eventDate === d)
        .map((i) => i.action)
        .sort(),
    ).toEqual(["team_event.added", "team_event.cancelled"]);
    // a role that reads activity and the season, not schedules
    const roleKey = await defineTestRole(w, {
      scope: "org",
      invitable: true,
      needsMfa: true,
      label: "Auditor",
      pluralLabel: "Auditors",
      permissions: ["activity.read", "season_setup.read"],
    });
    const auditor = await w.signIn("sn-auditor");
    await addOfficeRole(sw, auditor, roleKey);
    await enrollMfa(auditor);
    const seen = await orgActivity(auditor, sw.org.orgId);
    expect(seen.length).toBeGreaterThan(0); // the reader works: it sees season and staff lines
    expect(seen.filter((i) => i.action.startsWith("team_event."))).toEqual([]);
    expect(seen.some((i) => i.schedule !== undefined)).toBe(false);
    // the registrar holds no activity.read at all: 404
    const priya = await w.signIn("sn-registrar");
    await addOfficeRole(sw, priya, "registrar");
    await enrollMfa(priya);
    const res = await priya.get(`/v1/admin/orgs/${sw.org.orgId}/activity`, {
      query: { limit: 50 },
    });
    expect(res.status).toBe(404);
  });
});
