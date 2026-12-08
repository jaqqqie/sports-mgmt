/**
 * 011 (specs/011-schedules T010): helpers for the schedule integration tests. Additive: `_util.ts`, `_roster-util.ts`, `_registration-util.ts`
 * and `_office.ts` are untouched. The base world is 010's `rosterWorld` (and `regWorld` under it); `scheduleWorld` only moves the season's
 * start back so that an event can be "within 24 hours" and an ended one can be inserted (quickstart step 2). No new shared world: each
 * file builds the world it needs, once, in `beforeAll`, and adds its own events.
 *
 * Every date is relative to the org's today (America/Chicago, ADR 0013), so a test never meets a calendar it did not plan for. The
 * spec's example (Mon, Sep 6, 2027) is rebuilt from `navyPlan(today)`: Tuesdays and Thursdays for ten weeks (20 practices), nine
 * Saturday games, the first Thursday cancelled for lightning, so Navy's card reads 28 to come and 9 games (SC-004).
 *
 * The API cannot be given a fixed clock, so nothing here depends on the time of day except `soonSlot`, which picks a start inside the next
 * 24 hours on the same org-local day.
 */
import { randomUUID } from "node:crypto";
import {
  AddEventsResponse,
  ChildSchedulesResponse,
  ChildTeamSchedule,
  EventDetail,
  EventForm,
  EventVersionResponse,
  PreviewPracticesResponse,
  PUSH_CONSENT_WORDING_VERSION,
  SeasonSchedule,
  SeasonScheduleSummary,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
  TeamSchedule,
} from "@sm/contracts";
import { expect } from "vitest";
import type { Actor, ApiResponse, World } from "./_harness.js";
import { makeLeagueAdmin } from "./_league-util.js";
import { addOfficeRole } from "./_office.js";
import { openRegistration, registerOk } from "./_registration-util.js";
import {
  coachOf,
  D34,
  enrol,
  GOLD,
  NAVY,
  putOn,
  type RosterWorld,
  rosterWorld,
  setTeamOk,
  WHITE,
} from "./_roster-util.js";
import {
  addCoAdminWithMfa,
  addDivision,
  addTeam,
  assignStaff,
  createSeason,
  divisionIdOf,
  enrollMfa,
  newStandaloneAdminOrg,
  orgToday,
  parsed,
  setOrgLeague,
  shiftIso,
  teamIdOf,
  updateSeasonAs,
} from "./_util.js";

export { D34, GOLD, NAVY, WHITE };
export const SIXTH = "6th Navy";
export const PARK3 = "Boerne City Park, Field 3";
export const PARK4 = "Boerne City Park, Field 4";
export const CHAMPION = "Champion HS Stadium";
export const TIVY = "Tivy HS, Field 2";

// --- dates and clock -------------------------------------------------------------------------------------------------------------------

/** ISO day of week of a `YYYY-MM-DD`: 1 = Monday … 7 = Sunday. */
export function isoDow(iso: string): number {
  const d = new Date(`${iso}T00:00:00.000Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** The first date on or after `from + minAhead` whose ISO weekday is `dow`. */
export function nextDow(from: string, dow: number, minAhead: number): string {
  let d = shiftIso(from, minAhead);
  while (isoDow(d) !== dow) d = shiftIso(d, 1);
  return d;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** The org's wall clock right now (America/Chicago, the only zone today: ADR 0013): its date and minutes since midnight. */
export function orgClock(now = new Date()): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Chicago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/**
 * A start that is in the future and within the next 24 hours, on one org-local day (an event cannot cross midnight): today an hour or
 * more ahead when the clock allows it, else tomorrow at 06:00 (at most 8.5 h away).
 */
export function soonSlot(): { date: string; startTime: string; endTime: string } {
  const c = orgClock();
  if (c.minutes <= 21 * 60 + 30) {
    const start = Math.ceil((c.minutes + 60) / 15) * 15;
    return { date: c.date, startTime: hhmm(start), endTime: hhmm(start + 30) };
  }
  return { date: shiftIso(c.date, 1), startTime: "06:00", endTime: "06:30" };
}

/**
 * The spec's Navy pattern, relative to `today`: the first Tuesday is at least two days out, so every event is more than 24 hours ahead
 * (a non-urgent cancel); ten weeks of Tuesdays and Thursdays make 20 practices; nine Saturday games; the last Thursday is later than
 * the last game, so a season end one day before the last Tuesday leaves exactly two practices outside (US6-3).
 */
export interface Plan {
  firstTue: string;
  firstThu: string;
  untilDate: string;
  lastTue: string;
  firstSat: string;
  games: string[];
}
export function navyPlan(today: string): Plan {
  const firstTue = nextDow(today, 2, 2);
  const firstSat = nextDow(today, 6, 2);
  return {
    firstTue,
    firstThu: shiftIso(firstTue, 2),
    untilDate: shiftIso(firstTue, 9 * 7 + 2),
    lastTue: shiftIso(firstTue, 9 * 7),
    firstSat,
    games: Array.from({ length: 9 }, (_, i) => shiftIso(firstSat, 7 * i)),
  };
}

// --- the world --------------------------------------------------------------------------------------------------------------------------

export interface ScheduleWorld extends RosterWorld {
  /** the season's start, moved back to `today - 30` so today's events and ended ones fit inside it */
  startDate: string;
  plan: Plan;
}

/**
 * 010's `rosterWorld` (registration open; default teams the 3rd–4th trio) with the season started 30 days ago. Add `SIXTH` to `teams`
 * for Marcus's team. The move is made through the public season edit (004), before any event exists.
 */
export async function scheduleWorld(
  w: World,
  tag: string,
  opts: { teams?: readonly string[] } = {},
): Promise<ScheduleWorld> {
  const rw = await rosterWorld(w, tag, { teams: opts.teams ?? [NAVY, GOLD, WHITE] });
  const startDate = shiftIso(rw.today, -30);
  await updateSeasonAs(rw.admin, rw.org.orgId, rw.seasonId, { startDate });
  return { ...rw, startDate, plan: navyPlan(rw.today) };
}

export interface Coaches {
  luis: Actor;
  kendra: Actor;
  ray: Actor;
  /** an org admin (MFA-checked) who is also head coach of `SIXTH`: spec US4-7 (staff-notices' `marcus` pattern) */
  marcus: Actor;
  luisAssignmentId: string;
}

/** Luis (head) and Kendra (assistant) of Navy, Ray (head) of Gold, and Marcus (admin and head of 6th Navy; needs `SIXTH` in the world). */
export async function addCoaches(
  w: World,
  sw: ScheduleWorld,
  tag: string,
  which: readonly ("luis" | "kendra" | "ray" | "marcus")[] = ["luis", "kendra", "ray"],
): Promise<Partial<Coaches>> {
  const out: Partial<Coaches> = {};
  if (which.includes("luis")) {
    const c = await coachOf(w, sw, `${tag}-luis`, NAVY, "head", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    out.luis = c.coach;
    out.luisAssignmentId = c.assignmentId;
  }
  if (which.includes("kendra"))
    out.kendra = (
      await coachOf(w, sw, `${tag}-kendra`, NAVY, "assistant", {
        firstName: "Kendra",
        lastName: "Price",
      })
    ).coach;
  if (which.includes("ray"))
    out.ray = (
      await coachOf(w, sw, `${tag}-ray`, GOLD, "head", { firstName: "Ray", lastName: "Dawson" })
    ).coach;
  if (which.includes("marcus")) {
    const marcus = await w.signIn(`${tag}-marcus`, {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550177" },
    });
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team[SIXTH] as string,
      marcus.userId,
      "head",
    );
    out.marcus = marcus;
  }
  return out;
}

export interface Families {
  /** guardians of Leo (on Gold): the spec's Priya and Sam Ortega */
  priya: Actor;
  sam: Actor;
  /** guardian of Ann and Ben, both on Navy (one notice per save, not two) */
  alice: Actor;
  /** guardian of Cal, on Navy */
  bob: Actor;
  leo: { registrationId: string; childId: string };
  ann: { registrationId: string; childId: string };
  ben: { registrationId: string; childId: string };
  cal: { registrationId: string; childId: string };
}

/** Four children on teams: Leo on Gold; Ann, Ben and Cal on Navy. Phones are not registered here (see `guardianPhone`). */
export async function addFamilies(w: World, sw: ScheduleWorld, tag: string): Promise<Families> {
  const priya = await w.signIn(`${tag}-priya`);
  const sam = await w.signIn(`${tag}-sam`);
  const alice = await w.signIn(`${tag}-alice`);
  const bob = await w.signIn(`${tag}-bob`);
  const kid = (first: string, last: string, grade: "3" | "4") => ({
    first,
    last,
    grade,
    division: D34,
  });
  const leo = await enrol(w, sw, priya, kid("Leo", "Ortega", "3"));
  await w.addGuardian(leo.childId, priya, sam);
  const ann = await enrol(w, sw, alice, kid("Ann", "Alpha", "3"));
  const ben = await enrol(w, sw, alice, kid("Ben", "Alpha", "4"));
  const cal = await enrol(w, sw, bob, kid("Cal", "Bravo", "4"));
  await putOn(sw, leo.registrationId, GOLD);
  await putOn(sw, ann.registrationId, NAVY);
  await putOn(sw, ben.registrationId, NAVY);
  await putOn(sw, cal.registrationId, NAVY);
  return { priya, sam, alice, bob, leo, ann, ben, cal };
}

// --- scopes and requests ----------------------------------------------------------------------------------------------------------------

/** A path prefix up to and including the team: the admin, coach and guardian variants share every verb below it. */
export interface Scope {
  base: string;
  who: "admin" | "coach" | "child";
}
export const seasonBase = (sw: { org: { orgId: string }; seasonId: string }) =>
  `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`;
export const adminScope = (
  sw: { org: { orgId: string }; seasonId: string },
  teamId: string,
): Scope => ({ base: `${seasonBase(sw)}/teams/${teamId}`, who: "admin" });
export const coachScope = (teamId: string): Scope => ({
  base: `/v1/teams/${teamId}`,
  who: "coach",
});
export const childScope = (childId: string, teamId: string): Scope => ({
  base: `/v1/children/${childId}/teams/${teamId}`,
  who: "child",
});

// bodies ---

const base = (kind: "game" | "practice") =>
  kind === "game"
    ? {
        kind,
        startTime: "09:00",
        endTime: "10:30",
        arriveTime: "08:15",
        location: CHAMPION,
        opponent: "Helotes Hawks",
        homeAway: "home",
        notes: null,
        repeat: null,
      }
    : {
        kind,
        startTime: "18:00",
        endTime: "19:30",
        arriveTime: null,
        location: PARK3,
        notes: null,
        repeat: null,
      };

/** An add body with a new `addId`; `over` replaces keys. A `repeat` drops the default `date` (the contract refuses both). */
export function eventBody(
  kind: "game" | "practice",
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const body: Record<string, unknown> = { addId: randomUUID(), ...base(kind), ...over };
  if (body.repeat) delete body.date;
  return body;
}
export const gameBody = (date: string, over: Record<string, unknown> = {}) =>
  eventBody("game", { date, ...over });
export const practiceBody = (date: string, over: Record<string, unknown> = {}) =>
  eventBody("practice", { date, ...over });
export const repeatBody = (
  rule: { firstDate: string; untilDate: string; weekdays: number[] },
  over: Record<string, unknown> = {},
) => eventBody("practice", { repeat: rule, ...over });

// verbs ---

export const addEvents = (actor: Actor, s: Scope, body: Record<string, unknown>) =>
  actor.post(`${s.base}/events`, body);
export const preview = (
  actor: Actor,
  s: Scope,
  rule: { firstDate: string; untilDate: string; weekdays: number[] },
) => actor.post(`${s.base}/events/preview`, rule);
export const changeEvent = (
  actor: Actor,
  s: Scope,
  eventId: string,
  expectedVersion: number,
  patch: Record<string, unknown>,
) => actor.patch(`${s.base}/events/${eventId}`, { expectedVersion, patch });
export const cancelEvent = (
  actor: Actor,
  s: Scope,
  eventId: string,
  expectedVersion: number,
  reason: string,
  reasonText: string | null = null,
) => actor.post(`${s.base}/events/${eventId}/cancel`, { expectedVersion, reason, reasonText });
export const deleteEvent = (actor: Actor, s: Scope, eventId: string, expectedVersion: number) =>
  actor.post(`${s.base}/events/${eventId}/delete`, { expectedVersion });
export const teamSchedule = (actor: Actor, s: Scope, past?: boolean) =>
  actor.get(`${s.base}/schedule`, past === undefined ? {} : { query: { past: String(past) } });
export const eventDetail = (actor: Actor, s: Scope, eventId: string) =>
  actor.get(`${s.base}/events/${eventId}`);
export const eventForm = (actor: Actor, s: Scope) => actor.get(`${s.base}/event-form`);
export const seasonSchedule = (
  actor: Actor,
  sw: { org: { orgId: string }; seasonId: string },
  query: Record<string, string | number | undefined> = {},
) => actor.get(`${seasonBase(sw)}/schedule`, { query });
export const seasonSummary = (actor: Actor, sw: { org: { orgId: string }; seasonId: string }) =>
  actor.get(`${seasonBase(sw)}/schedule/summary`);
export const childSchedules = (actor: Actor, childId: string) =>
  actor.get(`/v1/children/${childId}/schedules`);

// parsed verbs (assert the success status and the strict contract) ---

export const addOk = async (actor: Actor, s: Scope, body: Record<string, unknown>) => {
  const res = await addEvents(actor, s, body);
  expect([200, 201], JSON.stringify(res.body)).toContain(res.status);
  return { res, out: AddEventsResponse.parse(res.body) };
};
export const previewOk = async (
  actor: Actor,
  s: Scope,
  rule: { firstDate: string; untilDate: string; weekdays: number[] },
) => parsed(await preview(actor, s, rule), 200, PreviewPracticesResponse);
export async function changeOk(
  actor: Actor,
  s: Scope,
  eventId: string,
  expectedVersion: number,
  patch: Record<string, unknown>,
) {
  return parsed(
    await changeEvent(actor, s, eventId, expectedVersion, patch),
    200,
    EventVersionResponse,
  ).version;
}
export async function cancelOk(
  actor: Actor,
  s: Scope,
  eventId: string,
  expectedVersion: number,
  reason = "lightning",
  reasonText: string | null = null,
) {
  return parsed(
    await cancelEvent(actor, s, eventId, expectedVersion, reason, reasonText),
    200,
    EventVersionResponse,
  ).version;
}
export async function deleteOk(actor: Actor, s: Scope, eventId: string, expectedVersion: number) {
  const res = await deleteEvent(actor, s, eventId, expectedVersion);
  expect(res.status, JSON.stringify(res.body)).toBe(204);
}
export const scheduleOk = async (actor: Actor, s: Scope, past?: boolean) =>
  parsed(
    await teamSchedule(actor, s, past),
    200,
    s.who === "child" ? ChildTeamSchedule : TeamSchedule,
  );
export const detailOk = async (actor: Actor, s: Scope, eventId: string) =>
  parsed(await eventDetail(actor, s, eventId), 200, EventDetail);
export const formOk = async (actor: Actor, s: Scope) =>
  parsed(await eventForm(actor, s), 200, EventForm);
export const seasonScheduleOk = async (
  actor: Actor,
  sw: { org: { orgId: string }; seasonId: string },
  query: Record<string, string | number | undefined> = {},
) => parsed(await seasonSchedule(actor, sw, query), 200, SeasonSchedule);
export const summaryOk = async (actor: Actor, sw: { org: { orgId: string }; seasonId: string }) =>
  parsed(await seasonSummary(actor, sw), 200, SeasonScheduleSummary);
export const childSchedulesOk = async (actor: Actor, childId: string) =>
  parsed(await childSchedules(actor, childId), 200, ChildSchedulesResponse);

/** One event of a team by date (and kind), from the admin's full schedule; fails the test when it is not there. */
export async function eventOn(
  sw: ScheduleWorld,
  teamName: string,
  date: string,
  kind: "game" | "practice",
) {
  const s = adminScope(sw, sw.team[teamName] as string);
  const page = await scheduleOk(sw.admin, s, true);
  const e = [...page.upcoming, ...(page.past ?? [])].find(
    (x) => x.date === date && x.kind === kind,
  );
  expect(e, `${teamName} has a ${kind} on ${date}`).toBeDefined();
  return e as (typeof page.upcoming)[number];
}

// --- seeds ------------------------------------------------------------------------------------------------------------------------------

export interface NavySeed {
  practiceIds: string[];
  gameIds: string[];
  /** the first Thursday's practice, cancelled for lightning (more than 24 hours ahead: not urgent) */
  cancelledId: string;
}

/** SC-004's Navy: 20 practices (Tue, Thu), 9 Saturday games vs Helotes Hawks, the first Thursday cancelled for lightning. 11 requests. */
export async function seedNavy(sw: ScheduleWorld, actor: Actor = sw.admin): Promise<NavySeed> {
  const s = adminScope(sw, sw.team[NAVY] as string);
  const rep = await addOk(
    actor,
    s,
    repeatBody({ firstDate: sw.plan.firstTue, untilDate: sw.plan.untilDate, weekdays: [2, 4] }),
  );
  expect(rep.out.added.count).toBe(20);
  const gameIds: string[] = [];
  for (const d of sw.plan.games) {
    const g = await addOk(actor, s, gameBody(d));
    gameIds.push(...g.out.eventIds);
  }
  const practiceIds = rep.out.eventIds;
  const cancelledId = practiceIds[1] as string; // date order: Tue, Thu, Tue …
  await cancelOk(actor, s, cancelledId, 1, "lightning");
  return { practiceIds, gameIds, cancelledId };
}

export interface GoldSeed {
  gameId: string;
  practiceIds: string[];
}
/**
 * Gold: the Sep 11 game moved from 10:00 to 11:00 (the "Changed: was 10:00" mark) and two weeks of Tuesday and Thursday practices at
 * Field 4.
 */
export async function seedGold(sw: ScheduleWorld, actor: Actor = sw.admin): Promise<GoldSeed> {
  const s = adminScope(sw, sw.team[GOLD] as string);
  const g = await addOk(
    actor,
    s,
    gameBody(sw.plan.firstSat, {
      startTime: "10:00",
      endTime: "11:30",
      arriveTime: null,
      location: TIVY,
      opponent: "Kerrville Knights",
      homeAway: "away",
    }),
  );
  await changeOk(actor, s, g.out.eventIds[0] as string, 1, { startTime: "11:00" });
  const p = await addOk(
    actor,
    s,
    repeatBody(
      {
        firstDate: sw.plan.firstTue,
        untilDate: shiftIso(sw.plan.firstTue, 9),
        weekdays: [2, 4],
      },
      { location: PARK4 },
    ),
  );
  return { gameId: g.out.eventIds[0] as string, practiceIds: p.out.eventIds };
}

// --- refusals ---------------------------------------------------------------------------------------------------------------------------

/** Every event id (an object with `id`, `kind` and `startTime`) and every `eventIds` entry found anywhere in a body. */
export function eventIdsIn(body: unknown): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return void v.forEach(walk);
    if (v === null || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.id === "string" && "kind" in o && "startTime" in o) ids.add(o.id);
    if (Array.isArray(o.eventIds))
      for (const i of o.eventIds) if (typeof i === "string") ids.add(i);
    for (const x of Object.values(o)) walk(x);
  };
  walk(body);
  return [...ids];
}

/**
 * A refusal that proves something: `res` is the answer under test (404 `not_found` by default; pass 410 for `gone`), `control` the answer
 * of someone allowed, on the same endpoint family and the same data. The control must be a success that shows at least one event, so an
 * unbuilt route (which already answers 404 `not_found`) cannot satisfy a negative case alone. Also: none of the control's event ids may
 * appear in the refusal.
 */
export function expectHidden(
  res: ApiResponse,
  control: ApiResponse,
  status: 404 | 410 = 404,
): void {
  expect([200, 201], `positive control: ${JSON.stringify(control.body)}`).toContain(control.status);
  const seen = eventIdsIn(control.body);
  expect(seen.length, "the positive control shows at least one event").toBeGreaterThanOrEqual(1);
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect((res.body as { error?: { code?: string } } | null)?.error?.code).toBe(
    status === 404 ? "not_found" : "gone",
  );
  const text = JSON.stringify(res.body);
  for (const id of seen) expect(text).not.toContain(id);
}

/** A zero-row assertion for a list the caller may read (notices, outbox rows): paired with a control list that has rows. */
export function expectNoneVisible<T>(rows: readonly T[], control: readonly unknown[]): void {
  expect(control.length, "the positive control has at least one row").toBeGreaterThanOrEqual(1);
  expect(rows).toEqual([]);
}

/** Read-only snapshot of every schedule write in the given orgs, to prove a refused request wrote nothing: events, audit entries, notices. */
export async function scheduleState(w: World, orgIds: readonly string[]) {
  const events = await w.sql(
    `select id, team_id, version, cancelled_at::text as cancelled_at, event_date::text as event_date,
            start_time::text as start_time, location, updated_at::text as updated_at
       from app.team_event where organization_id = any($1::uuid[]) order by id`,
    [orgIds],
  );
  const audit = await w.sql<{ n: number }>(
    "select count(*)::int as n from audit.entry where action like 'team\\_event.%' and organization_ids && $1::uuid[]",
    [orgIds],
  );
  const notices = await w.sql<{ n: number }>(
    `select count(*)::int as n from app.notice n join app.team t on t.id = n.team_id
      where t.organization_id = any($1::uuid[]) and n.kind::text like '%schedule\\_event\\_%'`,
    [orgIds],
  );
  return { events, audit: audit[0]?.n, notices: notices[0]?.n };
}
/** Runs `fn` and proves that no event, audit entry or schedule notice of the orgs changed. */
export async function expectNoWrites(
  w: World,
  orgIds: readonly string[],
  fn: () => Promise<void>,
): Promise<void> {
  const before = await scheduleState(w, orgIds);
  await fn();
  expect(await scheduleState(w, orgIds)).toEqual(before);
}

export function errorOf(res: ApiResponse) {
  return (
    res.body as {
      error: {
        code: string;
        message: string;
        fields?: Record<string, string>;
        eventCount?: number;
        playerCount?: number;
        conflict?: {
          changedBy?: { name: string; isMe: boolean } | null;
          changedAt?: string;
          current?: unknown;
        };
      };
    }
  ).error;
}

// --- notices, audit, activity, push -----------------------------------------------------------------------------------------------------

export interface RawScheduleNotice {
  id: string;
  kind: string;
  audience: string;
  childId: string | null;
  organizationId: string | null;
  urgent?: boolean;
  params: Record<string, unknown>;
  target: Record<string, string>;
  readAt?: string | null;
}

/** The first page of `/v1/notices`, raw: `items` and `pinned` (contracts "Notices"). */
export async function noticePage(actor: Actor, query: Record<string, string | number> = {}) {
  const res = await actor.get<{
    items: RawScheduleNotice[];
    pinned?: RawScheduleNotice[];
    nextCursor: string | null;
  }>("/v1/notices", { query: { limit: 50, ...query } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** Every notice of the actor whose kind is a schedule kind (`schedule_event_*` and `staff_schedule_event_*`), pinned ones included, newest first. */
export async function scheduleNotices(actor: Actor): Promise<RawScheduleNotice[]> {
  const out = new Map<string, RawScheduleNotice>();
  let cursor: string | null = null;
  do {
    const query: Record<string, string | number> = { limit: 50 };
    if (cursor) query.cursor = cursor;
    const page = await noticePage(actor, query);
    for (const n of [...(cursor ? [] : (page.pinned ?? [])), ...page.items]) out.set(n.id, n);
    cursor = page.nextCursor;
  } while (cursor);
  return [...out.values()].filter(
    (n) => n.kind.startsWith("schedule_event_") || n.kind.startsWith("staff_schedule_event_"),
  );
}

/**
 * A coach whose latest staff consent is `push.staff_notices.v1` (the 006 ask), inserted through SQL: `app.record_consent_for` still
 * accepts v1, but the API's `RecordConsentRequest` no longer does (tasks "Plan inconsistencies" 2, P71). The phone is registered
 * through the API first. `consent_event` has no audit trigger, so the insert stands alone.
 */
export async function consentV1(w: World, actor: Actor, granted = true): Promise<void> {
  await registerPhone(actor);
  await w.sql(
    `insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
     values ($1::uuid, 'push', 'staff_notices', $2::uuid, $3, 'push.staff_notices.v1')`,
    [actor.userId, actor.installationId, granted],
  );
}

/**
 * A coach whose latest staff consent is `push.staff_notices.v2` (the 011 ask), inserted through SQL: the API now refuses v2 (012), but
 * `app.notice_wordings` still lists it, so schedule pushes still reach this coach (R6).
 */
export async function consentV2(w: World, actor: Actor, granted = true): Promise<void> {
  await registerPhone(actor);
  await w.sql(
    `insert into app.consent_event (adult_id, channel, purpose, installation_id, granted, wording_version)
     values ($1::uuid, 'push', 'staff_notices', $2::uuid, $3, 'push.staff_notices.v2')`,
    [actor.userId, actor.installationId, granted],
  );
}

/** This phone's push registration, with no consent recorded. */
export async function registerPhone(actor: Actor): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
}

/** The staff consent through the API (`push.staff_notices.v3` by default; `invite.v3` for the invite ask). */
export async function staffConsent(
  actor: Actor,
  wording: string = STAFF_PUSH_CONSENT_WORDING_VERSION,
  granted = true,
): Promise<void> {
  await registerPhone(actor);
  const c = await actor.post("/v1/consent", {
    installationId: actor.installationId,
    channel: "push",
    purpose: "staff_notices",
    granted,
    consentWordingVersion: wording,
  });
  expect(c.status, JSON.stringify(c.body)).toBe(204);
}

/** The guardian's push registration with 001's consent (`push.guardian_notices.v2`). */
export async function guardianPhone(actor: Actor): Promise<void> {
  const put = await actor.put(`/v1/push-registrations/${actor.installationId}`, {
    expoPushToken: actor.pushToken,
    platform: "ios",
    consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
}

/** Outbox rows of a notice: their statuses, oldest first. */
export async function outboxStatuses(w: World, noticeId: string): Promise<string[]> {
  const rows = await w.sql<{ status: string }>(
    "select status::text as status from app.push_outbox where notice_id = $1::uuid order by id",
    [noticeId],
  );
  return rows.map((r) => r.status);
}

export interface TeamEventAuditRow {
  action: string;
  actor_adult_id: string | null;
  team_id: string | null;
  team_event_ids: string[] | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
/** Schedule audit entries of a season (owner read, for counting and payloads), oldest first. */
export async function eventAudit(
  w: World,
  seasonId: string,
  like = "team\\_event.%",
): Promise<TeamEventAuditRow[]> {
  return w.sql<TeamEventAuditRow & Record<string, unknown>>(
    `select action, actor_adult_id, team_id, team_event_ids::text[] as team_event_ids, before, after
       from audit.entry where season_id = $1::uuid and action like $2 order by id`,
    [seasonId, like],
  );
}

/** Org activity items, raw, newest first (`schedule` is the 011 part of `OrgActivityItem`). */
export async function orgActivity(actor: Actor, orgId: string) {
  const res = await actor.get<{
    items: {
      action: string;
      actor: { kind: string; name?: string; isMe?: boolean };
      season: { name: string } | null;
      schedule?: {
        teamName: string;
        eventKind: string;
        eventCount: number;
        eventDate: string;
        reason: string | null;
        reasonText: string | null;
      };
    }[];
  }>(`/v1/admin/orgs/${orgId}/activity`, { query: { limit: 50 } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.items;
}

/**
 * An event that has ended, inserted as the owner with its audit entry in the same statement (quickstart step 7; `tests.past_event` in
 * pgTAP does the same): the command refuses past dates, so this is the only way to get one. `daysAgo` is 1..29 (the season starts
 * 30 days back). Returns the event id.
 */
export async function pastEvent(
  w: World,
  sw: ScheduleWorld,
  teamName: string,
  over: { daysAgo?: number; kind?: "game" | "practice"; location?: string } = {},
): Promise<string> {
  const id = randomUUID();
  const kind = over.kind ?? "practice";
  const date = shiftIso(sw.today, -(over.daysAgo ?? 3));
  const teamId = sw.team[teamName] as string;
  await w.sql(
    `with a as (
       insert into audit.entry (actor_kind, actor_adult_id, actor_display_name, action, organization_ids, season_id, division_id, team_id, team_event_ids)
       select 'adult', $1::uuid, 'Fixture', 'team_event.added', array[t.organization_id], t.season_id, t.division_id, t.id, array[$2::uuid]
         from app.team t where t.id = $3::uuid
       returning id)
     insert into app.team_event (id, organization_id, season_id, team_id, add_id, kind, event_date, start_time, end_time, location, opponent, home_away,
                                 created_by_adult_id, updated_by_adult_id)
     select $2::uuid, t.organization_id, t.season_id, t.id, $2::uuid, $4::text::app.team_event_kind, $5::date, '18:00', '19:30', $6,
            case when $4::text = 'game' then 'Past Opponent' end, case when $4::text = 'game' then 'home'::app.home_away end, $1::uuid, $1::uuid
       from app.team t where t.id = $3::uuid`,
    [sw.admin.userId, id, teamId, kind, date, over.location ?? PARK3],
  );
  return id;
}

/** Every `app.team_event` row of a team (owner read): id, version, cancelled flag. */
export async function eventRows(w: World, teamId: string) {
  return w.sql<{
    id: string;
    version: number;
    cancelled: boolean;
    event_date: string;
    kind: string;
  }>(
    `select id, version, (cancelled_at is not null) as cancelled, event_date::text as event_date, kind::text as kind
       from app.team_event where team_id = $1::uuid order by event_date, start_time, id`,
    [teamId],
  );
}

// --- the isolation world ----------------------------------------------------------------------------------------------------------------

export const MUST_TEAM = "8U Reg";
export const WIM_TEAM = "3rd-4th Wim";

/**
 * A copy of `rosters-isolation.test.ts`'s `world()` (that file is untouched), with coaches, a registrar, a treasurer and a league admin, and
 * three orgs: the Chargers (hal) and the Mustangs (dana) in ONE league (the Mustangs joined hal's league with `setOrgLeague`, i.e.
 * `ops.set_org_league` as the operator), and Wimberley (pia) standalone (SC-005, FR-011). Each org has events; the ids are in `ev`.
 *
 * Personas: hal (Chargers admin), dana (Mustangs admin, and the guardian of C3 at the Chargers), pia (Wimberley admin), alice and bob
 * (guardians of C1), luis (head of Chargers Navy), kendra (assistant on Navy), ray (head of Chargers Gold), cody (head of Mustangs 8U Reg),
 * priya (registrar), tom (treasurer), carla (league admin of the shared league), olga (nobody). C1 is on Navy at the Chargers and on
 * "3rd-4th Wim" at Wimberley; C4 is on Gold; C2 needs a division; C3 (5th) has no team; M1 is on the Mustangs' team.
 */
export async function isolationWorld(w: World) {
  const hal = await rosterWorld(w, "si-hal", { teams: [NAVY, GOLD] });
  const must = await rosterWorld(w, "si-must", { teams: [] });
  must.team[MUST_TEAM] = teamIdOf(
    await addTeam(must.admin, must.org.orgId, must.seasonId, must.division["5th"] as string, {
      name: MUST_TEAM,
    }),
    MUST_TEAM,
  );
  // two orgs in one league; Wimberley below stays standalone
  await setOrgLeague(w, must.org.orgId, must.org.leagueId, hal.org.leagueId);
  const sa = await newStandaloneAdminOrg(w, "si-wimb");
  const today = await orgToday(sa.admin, sa.org.orgId);
  let wimPage = await createSeason(sa.admin, sa.org.orgId, {
    name: "Fall 2027",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  wimPage = await addDivision(sa.admin, sa.org.orgId, wimPage.id, {
    name: D34,
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  });
  const wimDivision = divisionIdOf(wimPage, D34);
  wimPage = await addTeam(sa.admin, sa.org.orgId, wimPage.id, wimDivision, { name: WIM_TEAM });
  const wimTeam = teamIdOf(wimPage, WIM_TEAM);
  const wim = await openRegistration({ admin: sa.admin, org: sa.org, seasonId: wimPage.id });
  const wimSw = {
    org: sa.org,
    seasonId: wimPage.id,
    admin: sa.admin,
    startDate: shiftIso(today, 60),
  };

  const alice = await w.signIn("si-alice");
  const bob = await w.signIn("si-bob");
  const c1 = await enrol(w, hal, alice, {
    first: "Cone",
    last: "Alpha",
    grade: "3",
    division: D34,
  });
  await w.addGuardian(c1.childId, alice, bob);
  const c4 = await enrol(w, hal, alice, {
    first: "Cfour",
    last: "Alpha",
    grade: "4",
    division: D34,
  });
  const c2 = await enrol(w, hal, alice, {
    first: "Ctwo",
    last: "Alpha",
    grade: "k",
    division: null,
  });
  const c1Wim = await registerOk(alice, wim.code, c1.childId, {
    grade: "3",
    divisionId: wimDivision,
  });
  const c3 = await enrol(w, hal, must.admin, {
    first: "Cthree",
    last: "Beta",
    grade: "5",
    division: "5th",
  });
  const m1 = await enrol(w, must, must.admin, {
    first: "Mone",
    last: "Beta",
    grade: "5",
    division: "5th",
  });
  await putOn(hal, c1.registrationId, NAVY);
  await putOn(hal, c4.registrationId, GOLD);
  await setTeamOk(sa.admin, sa.org.orgId, wimPage.id, c1Wim, 1, wimTeam);
  await putOn(must, m1.registrationId, MUST_TEAM);

  const luis = (
    await coachOf(w, hal, "si-luis", NAVY, "head", { firstName: "Luis", lastName: "Ortega" })
  ).coach;
  const kendra = (
    await coachOf(w, hal, "si-kendra", NAVY, "assistant", {
      firstName: "Kendra",
      lastName: "Price",
    })
  ).coach;
  const ray = (
    await coachOf(w, hal, "si-ray", GOLD, "head", { firstName: "Ray", lastName: "Dawson" })
  ).coach;
  const cody = (
    await coachOf(w, must, "si-cody", MUST_TEAM, "head", { firstName: "Cody", lastName: "Rowe" })
  ).coach;
  const priya = await w.signIn("si-priya", {
    profile: { firstName: "Priya", lastName: "Natarajan", phone: "+15125550231" },
  });
  await addOfficeRole(hal, priya, "registrar");
  await enrollMfa(priya);
  const tom = await w.signIn("si-tom", {
    profile: { firstName: "Tom", lastName: "Becker", phone: "+15125550232" },
  });
  await addOfficeRole(hal, tom, "treasurer");
  await enrollMfa(tom);
  const carla = await w.signIn("si-carla");
  await makeLeagueAdmin(w, carla, hal.org.leagueId);
  await enrollMfa(carla);
  const olga = await w.signIn("si-olga");

  // events: the org admins add them (the coaches and guardians only read)
  const d = (base: string, n: number) => shiftIso(base, n);
  const one = async (
    admin: Actor,
    sx: { org: { orgId: string }; seasonId: string },
    teamId: string,
    body: Record<string, unknown>,
  ) => (await addOk(admin, adminScope(sx, teamId), body)).out.eventIds[0] as string;
  const ev = {
    navyGame: await one(hal.admin, hal, hal.team[NAVY] as string, gameBody(d(hal.startDate, 7))),
    navyPractice: await one(
      hal.admin,
      hal,
      hal.team[NAVY] as string,
      practiceBody(d(hal.startDate, 8)),
    ),
    goldPractice: await one(
      hal.admin,
      hal,
      hal.team[GOLD] as string,
      practiceBody(d(hal.startDate, 8)),
    ),
    mustPractice: await one(
      must.admin,
      must,
      must.team[MUST_TEAM] as string,
      practiceBody(d(must.startDate, 8)),
    ),
    mustGame: await one(
      must.admin,
      must,
      must.team[MUST_TEAM] as string,
      gameBody(d(must.startDate, 9)),
    ),
    wimPractice: await one(sa.admin, wimSw, wimTeam, practiceBody(d(wimSw.startDate, 8))),
  };
  return {
    hal,
    must,
    sa,
    wim: {
      ...wim,
      org: sa.org,
      seasonId: wimPage.id,
      division: wimDivision,
      team: wimTeam,
      orgId: sa.org.orgId,
      startDate: wimSw.startDate,
    },
    alice,
    bob,
    dana: must.admin,
    pia: sa.admin,
    c1,
    c4,
    c2,
    c3,
    m1,
    c1Wim,
    luis,
    kendra,
    ray,
    cody,
    priya,
    tom,
    carla,
    olga,
    ev,
  };
}
export type IsolationWorld = Awaited<ReturnType<typeof isolationWorld>>;
