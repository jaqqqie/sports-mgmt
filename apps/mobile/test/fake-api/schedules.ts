/**
 * 011 (specs/011-schedules): the schedule endpoints of the fake API (contracts/api.md "Endpoints"), as a wrapper around
 * any `FakeApi` the way `rosters.ts` does it: `schedulesOn(api, init)` answers the schedule routes itself and passes every other
 * request to the base fake. Tests wrap the fake they need; `fake-api/index.ts` does not list it.
 *
 * By default there is NO schedule state: `schedulesOn(api)` with no `sch` answers 404 `not_found` on every schedule route, which is
 * what an unregistered route does, so every existing screen test renders as it does today (pin P89). A test seeds what it needs:
 *   `schedulesOn(rosterApi(), { admin: true })`            the admin routes (`schedules.read` and `schedules.manage`)
 *   `schedulesOn(api, { admin: { read: true, manage: false } })`   a reader without `schedules.manage` (404 on form, preview, writes)
 *   `schedulesOn(api, { coach: { head: true } })`          the coach routes (`own_team_schedules.read`; `head` = `own_team_practices.manage`)
 *   `schedulesOn(api, { guardian: { childId, firstName, items } })`   the guardian routes
 * and sets `sch.teams`, `sch.rows` (the season list), `sch.guardian.items` from the builders below.
 *
 * Numbers are FIXED DATA, as sent (FR-017): `counts` is never derived from `events`, the preview answers the seeded rules' `dates`
 * (never a copy of the SQL rule), and the Next boxes are the seeded `items`. The season list's `counts` follow the filters only as
 * far as the seed says (`seasonCounts`).
 *
 * The example world (`navy()` and friends), SC-004's team, today Tue 2027-09-07 (`dayLabel("2027-09-07")` = "Tue, Sep 7"):
 *   counts as sent: toCome 28, gamesToCome 9, cancelledToCome 1, past 2; `upcoming` holds six of them, by start:
 *   e1 Tue 9/7 practice 6:00-7:30 PM; e2 Thu 9/9 practice, cancelled (lightning); e3 Sat 9/11 game vs Helotes Hawks (home), 9:00-10:30 AM,
 *   changed (was 10:00); e4 Tue 9/14 practice; e5 Tue 9/21 practice; e6 Sat 9/25 game vs Kerrville Kings (away).
 *   Weeks (today's is Mon Sep 6 - Sun Sep 12): "This week · Sep 6 – 12" e1 e2 e3; "Next week · Sep 13 – 19" e4; "Week of Sep 20" e5 e6.
 *   past (newest first): p1 Tue 8/31 practice, p2 Sat 8/28 game.
 *
 * Writes answer what the real API answers: 201 `AddEventsResponse` (the seeded rule's dates for a repeat), 409 `edit_conflict` with
 * `{changedBy, changedAt}` and no `current`, 409 `event_ended` / `event_cancelled` / `season_archived` / `team_archived`, 410 `gone`,
 * 422 `fields`, 404 `not_found`. `sch.fail(...)` injects any answer (with `eventCount`) for any path and method; `sch.requests` logs
 * the writes with their bodies.
 *
 * Also here: `pinnedNotices(api)`, the first-page rule of `GET /v1/notices` (contracts "Notices": `pinned` = unread urgent, newest
 * first, at most 20; `items` never hold them) over the base fake's list, for the Activity tests.
 */
import type { FakeApi } from "../_helpers";

export const ORG_NAME = "Boerne Youth Chargers";
export const TODAY = "2027-09-07";
export const ID = {
  org: "0a000000-0000-4000-8000-000000000001",
  season: "5e000000-0000-4000-8000-000000000001",
  division: "d1000000-0000-4000-8000-000000000001",
  navy: "e1000000-0000-4000-8000-000000000001",
  gold: "e1000000-0000-4000-8000-000000000002",
  child: "c1111111-0000-4000-8000-000000000001",
  child2: "c2222222-0000-4000-8000-000000000002",
  reg: "a1000000-0000-4000-8000-000000000001",
  reg2: "a1000000-0000-4000-8000-000000000002",
} as const;
/** Event ids: `EV(n)`; past events are `EV(90+n)`. */
export const EV = (n: number) => `ee000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AT = "2027-08-30T15:00:00.000Z";

export type Kind = "game" | "practice";
export type Reason = "weather" | "lightning" | "heat" | "field_closed" | "other";
export interface SchEvent {
  id: string;
  version: number;
  kind: Kind;
  date: string;
  startTime: string;
  endTime: string;
  arriveTime: string | null;
  location: string;
  opponent: string | null;
  homeAway: "home" | "away" | null;
  notes: string | null;
  cancelled: { reason: Reason; reasonText: string | null } | null;
  changed: { was: Record<string, string | null> } | null;
  ended: boolean;
}
export interface HistoryEntry {
  at: string;
  on: string;
  actor: { name: string; isMe: boolean };
  action: "added" | "changed" | "cancelled";
  changes: { field: string; from: string | null; to: string | null }[];
  reason: Reason | null;
  reasonText: string | null;
}
export interface Counts {
  toCome: number;
  gamesToCome: number;
  cancelledToCome: number;
  past: number;
}

/** One event as `ScheduleEvent`; every field overridable. */
export function ev(n: number, over: Partial<SchEvent> = {}): SchEvent {
  return {
    id: EV(n),
    version: 1,
    kind: "practice",
    date: "2027-09-14",
    startTime: "18:00",
    endTime: "19:30",
    arriveTime: null,
    location: "Boerne Community Park, Field 2",
    opponent: null,
    homeAway: null,
    notes: null,
    cancelled: null,
    changed: null,
    ended: false,
    ...over,
  };
}
export const game = (n: number, over: Partial<SchEvent> = {}) =>
  ev(n, {
    kind: "game",
    date: "2027-09-11",
    startTime: "09:00",
    endTime: "10:30",
    opponent: "Helotes Hawks",
    homeAway: "home",
    location: "Boerne Champion HS Field",
    ...over,
  });

export const navyUpcoming = (): SchEvent[] => [
  ev(1, { date: "2027-09-07" }),
  ev(2, {
    date: "2027-09-09",
    cancelled: { reason: "lightning", reasonText: null },
    version: 2,
  }),
  game(3, { changed: { was: { startTime: "10:00" } }, version: 2, arriveTime: "08:15" }),
  ev(4, { date: "2027-09-14" }),
  ev(5, { date: "2027-09-21" }),
  game(6, {
    date: "2027-09-25",
    opponent: "Kerrville Kings",
    homeAway: "away",
    location: "Kerrville Tivy Field",
  }),
];
export const navyPast = (): SchEvent[] => [
  ev(91, { date: "2027-08-31", ended: true }),
  game(92, {
    date: "2027-08-28",
    ended: true,
    opponent: "Comfort Cougars",
    location: "Comfort Field",
  }),
];

export interface SchTeam {
  id: string;
  name: string;
  archived: boolean;
  divisionId: string;
  /** Not ended, by start (what `TeamSchedule.upcoming` carries). */
  upcoming: SchEvent[];
  /** Ended, newest first (sent only with `?past=true`). */
  past: SchEvent[];
  /** Sent as is, never derived (FR-017). */
  counts: Counts;
  history: Record<string, HistoryEntry[]>;
  audience: { playerCount: number; coachCount: number };
  /** Starts within 24 h (the cancel sheet's urgent line), by event id. */
  withinDay: string[];
  locations: string[];
}
export const navy = (over: Partial<SchTeam> = {}): SchTeam => ({
  id: ID.navy,
  name: "3rd–4th Navy",
  archived: false,
  divisionId: ID.division,
  upcoming: navyUpcoming(),
  past: navyPast(),
  counts: { toCome: 28, gamesToCome: 9, cancelledToCome: 1, past: 2 },
  history: {
    [EV(3)]: [
      {
        at: "2027-08-30T15:00:00.000Z",
        on: "2027-08-30",
        actor: { name: "Dana Whitfield", isMe: false },
        action: "added",
        changes: [],
        reason: null,
        reasonText: null,
      },
      {
        at: "2027-09-02T15:00:00.000Z",
        on: "2027-09-02",
        actor: { name: "Alice Rivera", isMe: true },
        action: "changed",
        changes: [{ field: "startTime", from: "10:00", to: "09:00" }],
        reason: null,
        reasonText: null,
      },
    ],
    [EV(2)]: [
      {
        at: "2027-09-06T15:00:00.000Z",
        on: "2027-09-06",
        actor: { name: "Dana Whitfield", isMe: false },
        action: "cancelled",
        changes: [],
        reason: "lightning",
        reasonText: null,
      },
    ],
  },
  audience: { playerCount: 5, coachCount: 2 },
  withinDay: [],
  locations: ["Boerne Community Park, Field 2", "Boerne Champion HS Field"],
  ...over,
});
export const gold = (over: Partial<SchTeam> = {}): SchTeam => ({
  ...navy(),
  id: ID.gold,
  name: "3rd–4th Gold",
  upcoming: [ev(11, { date: "2027-09-08", startTime: "17:00", endTime: "18:30" })],
  past: [],
  counts: { toCome: 1, gamesToCome: 0, cancelledToCome: 0, past: 0 },
  history: {},
  ...over,
});

export interface SeasonRow extends SchEvent {
  team: { id: string; name: string };
  division: { id: string; name: string };
}
export const seasonRow = (
  e: SchEvent,
  teamName = "3rd–4th Navy",
  teamId: string = ID.navy,
  divisionId: string = ID.division,
  divisionName = "3rd–4th",
): SeasonRow => ({
  ...e,
  team: { id: teamId, name: teamName },
  division: { id: divisionId, name: divisionName },
});

export interface Rule {
  firstDate: string;
  untilDate: string;
  weekdays: number[];
  /** What the preview and the add answer for this rule: fixed data (the SQL rule is not copied here). */
  dates: string[];
  issue?:
    | "before_season_start"
    | "after_season_end"
    | "before_first"
    | "no_dates"
    | "too_many"
    | "past"
    | null;
  /** `eventCount` the 422 `untilDate: "too_many"` carries. */
  tooMany?: number;
}
/** Tuesdays and Thursdays Sep 7 - Nov 11: the 20 practices of SC-004 (the server's own count, as data). */
export const TUE_THU: Rule = {
  firstDate: "2027-09-07",
  untilDate: "2027-11-11",
  weekdays: [2, 4],
  dates: Array.from({ length: 20 }, (_, i) => {
    const d = new Date(Date.UTC(2027, 8, 7 + Math.floor(i / 2) * 7 + (i % 2 ? 2 : 0)));
    return d.toISOString().slice(0, 10);
  }),
};

export interface GuardianItem {
  registrationId: string;
  team: { id: string; name: string };
  next: SchEvent | null;
  nextOpen: SchEvent | null;
  hasPast: boolean;
}
export interface Failure {
  status: number;
  code: string;
  fields?: Record<string, string>;
  eventCount?: number;
  /** `edit_conflict`'s `{changedBy, changedAt}`; default: Dana Whitfield. `null` = the coach's anonymous one. */
  changedBy?: { name: string; isMe: boolean } | null;
}

export interface SchState {
  today: string;
  org: { id: string; name: string };
  season: { id: string; name: string; startDate: string; endDate: string; archived: boolean };
  division: { id: string; name: string };
  teams: SchTeam[];
  /** Admin: `read` = `schedules.read`, `manage` = `schedules.manage`; false (or `read: false`) = 404 everywhere. */
  admin: { read: boolean; manage: boolean } | null;
  /** Coach: `head` = holds `own_team_practices.manage` on the team. null = not a coach of the team (404). */
  coach: { head: boolean; name: string; roleLabel: string } | null;
  guardian: { childId: string; firstName: string; items: GuardianItem[] } | null;
  /** The season list, by (start, team name, id), ended ones flagged `ended`. */
  rows: SeasonRow[];
  divisions: {
    id: string;
    name: string;
    teams: { id: string; name: string; archived: boolean }[];
  }[];
  /** Sent as is when set; else derived from the filtered rows (US2-3). */
  seasonCounts: { toCome: number; cancelledToCome: number; past: number } | null;
  summary: { toCome: number; cancelledToCome: number } | null;
  pageSize: number;
  rules: Rule[];
  requests: { path: string; body: unknown }[];
  /** Calls to the schedule reads, `GET path?query`. */
  reads: string[];
  failures: { method: string; path: string | RegExp; failure: Failure; left: number }[];
  /** Who changed an event last, for `edit_conflict`. */
  conflictBy: { name: string; isMe: boolean };
}
export interface SchInit {
  admin?: boolean | { read: boolean; manage: boolean };
  coach?: boolean | { head: boolean };
  guardian?: { childId: string; firstName: string; items: GuardianItem[] };
  teams?: SchTeam[];
  rows?: SeasonRow[];
  today?: string;
  seasonArchived?: boolean;
  rules?: Rule[];
  pageSize?: number;
}
export type SchedulesApi = FakeApi & {
  sch: SchState & { fail(method: string, path: string | RegExp, f: Failure, times?: number): void };
};

type Handle = (input: unknown, init?: { method?: string; body?: unknown }) => Promise<unknown>;
const reply = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const err = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  reply(status, { error: { code, message: "fake", ...extra } });

export function schedulesOn(base: FakeApi, init: SchInit = {}): SchedulesApi {
  const admin =
    init.admin === undefined || init.admin === false
      ? null
      : init.admin === true
        ? { read: true, manage: true }
        : init.admin;
  const coach =
    init.coach === undefined || init.coach === false
      ? null
      : {
          head: init.coach === true ? true : init.coach.head,
          name: "Luis Ortega",
          roleLabel: "Coach",
        };
  const hasState = admin !== null || coach !== null || init.guardian !== undefined;
  const sch: SchState = {
    today: init.today ?? TODAY,
    org: { id: ID.org, name: ORG_NAME },
    season: {
      id: ID.season,
      name: "Fall 2027",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      archived: init.seasonArchived ?? false,
    },
    division: { id: ID.division, name: "3rd–4th" },
    teams: init.teams ?? (hasState ? [navy(), gold()] : []),
    admin,
    coach,
    guardian: init.guardian ?? null,
    rows: init.rows ?? [],
    divisions: [],
    seasonCounts: null,
    summary: null,
    pageSize: init.pageSize ?? 200,
    rules: init.rules ?? [TUE_THU],
    requests: [],
    reads: [],
    failures: [],
    conflictBy: { name: "Dana Whitfield", isMe: false },
  };
  const impl = base as unknown as { handle: Handle };
  const inner = impl.handle.bind(impl);
  const state = Object.assign(sch, {
    fail(method: string, path: string | RegExp, failure: Failure, times = 1) {
      sch.failures.push({ method, path, failure, left: times });
    },
  });

  const teamOf = (id: string) => sch.teams.find((t) => t.id === id);
  const all = (t: SchTeam) => [...t.upcoming, ...t.past];
  const find = (t: SchTeam, id: string) => all(t).find((e) => e.id === id);
  const seasonInfo = () => ({
    id: sch.season.id,
    name: sch.season.name,
    startDate: sch.season.startDate,
    endDate: sch.season.endDate,
    archived: sch.season.archived,
  });
  const teamInfo = (t: SchTeam) => ({ id: t.id, name: t.name, archived: t.archived });
  const frozen = (t: SchTeam) => t.archived || sch.season.archived;

  const teamSchedule = (
    t: SchTeam,
    past: boolean,
    can: { addGame: boolean; addPractice: boolean },
  ) => ({
    org: sch.org,
    team: teamInfo(t),
    division: sch.division,
    season: seasonInfo(),
    today: sch.today,
    counts: t.counts,
    upcoming: t.upcoming,
    past: past ? t.past : null,
    can,
  });
  const detail = (
    t: SchTeam,
    e: SchEvent,
    v: "admin" | "coach" | "guardian",
  ): Record<string, unknown> => {
    const manage =
      v === "admin"
        ? !!sch.admin?.manage
        : v === "coach"
          ? !!sch.coach?.head && e.kind === "practice"
          : false;
    const live = manage && !frozen(t) && !e.ended;
    const mayCancel = live && !e.cancelled;
    return {
      event: e,
      org: sch.org,
      team: teamInfo(t),
      division: sch.division,
      season: seasonInfo(),
      today: sch.today,
      withinDay: t.withinDay.includes(e.id) && !e.ended,
      can: { edit: mayCancel, cancel: mayCancel, delete: live },
      noticeActor:
        v === "coach" && sch.coach?.head
          ? { name: sch.coach.name, roleLabel: sch.coach.roleLabel }
          : null,
      audience: mayCancel ? t.audience : null,
      history: v === "admin" ? (t.history[e.id] ?? []) : null,
    };
  };

  const dates = (req: { firstDate: string; untilDate: string; weekdays: number[] }) =>
    sch.rules.find(
      (r) =>
        r.firstDate === req.firstDate &&
        r.untilDate === req.untilDate &&
        [...r.weekdays].sort().join() === [...req.weekdays].sort().join(),
    );
  const preview = (req: { firstDate: string; untilDate: string; weekdays: number[] }) => {
    const rule = dates(req);
    if (!rule) return { count: 0, firstDate: null, lastDate: null, issue: "no_dates" };
    const d = rule.dates;
    // `too_many` carries only the count: its seeded `dates` are placeholders, not days (`firstDate` / `lastDate` are ISO days or null).
    const day = (x: string | undefined) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
    return {
      count: d.length,
      firstDate: day(d[0]),
      lastDate: day(d.at(-1)),
      issue: rule.issue ?? null,
    };
  };

  /** The write endpoints, one for the three callers; `v` says whose rules apply. */
  const write = (
    v: "admin" | "coach",
    t: SchTeam,
    rest: string,
    method: string,
    body: Record<string, unknown> | undefined,
  ) => {
    if (v === "admin" ? !sch.admin?.manage : !sch.coach?.head) return err(404, "not_found");
    const record = () => sch.requests.push({ path: `${method} ${rest}`, body });
    const gameForCoach = (e: SchEvent) => v === "coach" && e.kind === "game";
    const frozenAnswer = () =>
      sch.season.archived
        ? err(409, "season_archived")
        : t.archived
          ? err(409, "team_archived")
          : null;
    const conflict = () =>
      err(409, "edit_conflict", {
        conflict: {
          changedBy: v === "coach" ? null : sch.conflictBy,
          changedAt: AT,
        },
      });

    if (method === "GET" && rest === "/event-form")
      return reply(200, {
        org: sch.org,
        team: { id: t.id, name: t.name },
        season: {
          id: sch.season.id,
          name: sch.season.name,
          startDate: sch.season.startDate,
          endDate: sch.season.endDate,
        },
        today: sch.today,
        locations: t.locations.slice(0, 5),
        can: { addGame: v === "admin" && !frozen(t), addPractice: !frozen(t) },
      });
    if (method === "POST" && rest === "/events/preview") return reply(200, preview(body as never));
    if (method === "POST" && rest === "/events") {
      record();
      const f = frozenAnswer();
      if (f) return f;
      const b = body as {
        kind: Kind;
        date?: string;
        repeat: { firstDate: string; untilDate: string; weekdays: number[] } | null;
        startTime: string;
        endTime: string;
        location: string;
        opponent?: string;
        homeAway?: "home" | "away";
        notes: string | null;
        arriveTime: string | null;
      };
      if (v === "coach" && b.kind === "game") return err(404, "not_found");
      const base0 = 100 + sch.requests.length * 40;
      if (b.repeat) {
        const rule = dates(b.repeat);
        if (rule?.tooMany)
          return err(422, "validation_failed", {
            fields: { untilDate: "too_many" },
            eventCount: rule.tooMany,
          });
        const d = rule?.dates ?? [];
        for (const [i, date] of d.entries())
          t.upcoming.push(
            ev(base0 + i, {
              date,
              startTime: b.startTime,
              endTime: b.endTime,
              location: b.location,
            }),
          );
        t.upcoming.sort((a, c) => a.date.localeCompare(c.date));
        return reply(201, {
          added: {
            kind: "practice",
            count: d.length,
            firstDate: d[0],
            lastDate: d.at(-1),
          },
          replayed: false,
          eventIds: d.map((_, i) => EV(base0 + i)),
        });
      }
      const one = ev(base0, {
        kind: b.kind,
        date: b.date as string,
        startTime: b.startTime,
        endTime: b.endTime,
        arriveTime: b.arriveTime,
        location: b.location,
        opponent: b.opponent ?? null,
        homeAway: b.homeAway ?? null,
        notes: b.notes,
      });
      t.upcoming.push(one);
      t.upcoming.sort((a, c) => a.date.localeCompare(c.date));
      return reply(201, {
        added: { kind: b.kind, count: 1, firstDate: one.date, lastDate: one.date },
        replayed: false,
        eventIds: [one.id],
      });
    }
    const m = /^\/events\/([^/]+)(?:\/(cancel|delete))?$/.exec(rest);
    if (m && (method === "PATCH" || method === "POST")) {
      record();
      const e = find(t, m[1] as string);
      if (!e || gameForCoach(e)) return e ? err(404, "not_found") : err(410, "gone");
      const f = frozenAnswer();
      if (f) return f;
      const b = body as {
        expectedVersion: number;
        patch?: Record<string, unknown>;
        reason?: Reason;
        reasonText?: string | null;
      };
      if (b.expectedVersion !== e.version) return conflict();
      if (e.ended) return err(409, "event_ended");
      if (m[2] === "delete") {
        t.upcoming = t.upcoming.filter((x) => x.id !== e.id);
        return reply(204);
      }
      if (e.cancelled) return err(409, "event_cancelled");
      if (m[2] === "cancel") {
        e.cancelled = { reason: b.reason as Reason, reasonText: b.reasonText ?? null };
      } else {
        Object.assign(e, b.patch);
      }
      e.version += 1;
      return reply(200, { version: e.version });
    }
    return null;
  };

  const seasonSchedule = (q: URLSearchParams) => {
    const wantPast = q.get("past") === "true";
    const division = q.get("divisionId");
    const team = q.get("teamId");
    const cursor = q.get("cursor");
    const rows = sch.rows
      .filter((r) => (division ? r.division.id === division : true))
      .filter((r) => (team ? r.team.id === team : true));
    const shown = rows.filter((r) => wantPast || !r.ended);
    const at = cursor ? Number(cursor.replace(/^c/, "")) : 0;
    const page = shown.slice(at, at + sch.pageSize);
    const next = at + sch.pageSize < shown.length ? at + sch.pageSize : null;
    const live = rows.filter((r) => !r.ended);
    return {
      org: sch.org,
      season: { id: sch.season.id, name: sch.season.name, archived: sch.season.archived },
      today: sch.today,
      divisions: sch.divisions,
      counts: sch.seasonCounts ?? {
        toCome: live.filter((r) => !r.cancelled).length,
        cancelledToCome: live.filter((r) => r.cancelled).length,
        past: rows.filter((r) => r.ended).length,
      },
      items: page,
      nextCursor: next === null ? null : `c${next}`,
    };
  };

  impl.handle = async (input: unknown, opts: { method?: string; body?: unknown } = {}) => {
    const method = (opts.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const path = url.pathname;
    const body =
      typeof opts.body === "string"
        ? (JSON.parse(opts.body) as Record<string, unknown>)
        : undefined;
    const adminBase = `/v1/admin/orgs/${ID.org}/seasons/${ID.season}`;
    const mineRe =
      /^\/v1\/(admin\/orgs\/[^/]+\/seasons\/[^/]+\/(schedule(\/summary)?|teams\/[^/]+\/(schedule|event-form|events(\/.*)?))|teams\/[^/]+\/(schedule|event-form|events(\/.*)?)|children\/[^/]+\/(schedules|teams\/.*))$/;
    const isMine = mineRe.test(path);
    if (isMine) {
      // The base fake logs what it answers; log these here so `api.callsTo` sees them.
      (base.calls as { method: string; path: string; body?: unknown }[]).push({
        method,
        path: `${path}${url.search}`,
        ...(body !== undefined ? { body } : null),
      });
    }
    const hit = sch.failures.find(
      (f) =>
        f.left > 0 &&
        f.method === method &&
        (typeof f.path === "string" ? f.path === path : f.path.test(path)),
    );
    if (hit) {
      hit.left -= 1;
      const f = hit.failure;
      if (isMine && method !== "GET") sch.requests.push({ path: `${method} ${path}`, body });
      return err(f.status, f.code, {
        ...(f.fields ? { fields: f.fields } : null),
        ...(f.eventCount !== undefined ? { eventCount: f.eventCount } : null),
        ...(f.code === "edit_conflict"
          ? {
              conflict: {
                changedBy: f.changedBy === undefined ? sch.conflictBy : f.changedBy,
                changedAt: AT,
              },
            }
          : null),
      });
    }
    if (!isMine) return inner(input, opts);
    if (method === "GET") sch.reads.push(`${path}${url.search}`);
    const past = url.searchParams.get("past") === "true";

    // ---- admin ----
    if (path.startsWith(`${adminBase}/`) || path === `${adminBase}/schedule`) {
      if (!sch.admin?.read) return err(404, "not_found");
      const rest = path.slice(adminBase.length);
      if (method === "GET" && rest === "/schedule/summary") {
        const live = sch.rows.filter((r) => !r.ended);
        return reply(
          200,
          sch.summary ?? {
            toCome: live.filter((r) => !r.cancelled).length,
            cancelledToCome: live.filter((r) => r.cancelled).length,
          },
        );
      }
      if (method === "GET" && rest === "/schedule")
        return reply(200, seasonSchedule(url.searchParams));
      const tm = /^\/teams\/([^/]+)(\/.*)$/.exec(rest);
      if (!tm) return err(404, "not_found");
      const t = teamOf(tm[1] as string);
      if (!t) return err(410, "gone");
      const sub = tm[2] as string;
      if (method === "GET" && sub === "/schedule")
        return reply(
          200,
          teamSchedule(t, past, {
            addGame: !!sch.admin.manage && !frozen(t),
            addPractice: !!sch.admin.manage && !frozen(t),
          }),
        );
      const one = /^\/events\/([^/]+)$/.exec(sub);
      if (method === "GET" && one) {
        const e = find(t, one[1] as string);
        return e ? reply(200, detail(t, e, "admin")) : err(410, "gone");
      }
      return write("admin", t, sub, method, body) ?? err(404, "not_found");
    }

    // ---- coach ----
    const ct = /^\/v1\/teams\/([^/]+)(\/.*)$/.exec(path);
    if (ct) {
      const t = teamOf(ct[1] as string);
      if (!sch.coach || !t) return err(404, "not_found");
      const sub = ct[2] as string;
      if (method === "GET" && sub === "/schedule")
        return reply(200, teamSchedule(t, past, { addGame: false, addPractice: sch.coach.head }));
      const one = /^\/events\/([^/]+)$/.exec(sub);
      if (method === "GET" && one) {
        const e = find(t, one[1] as string);
        return e ? reply(200, detail(t, e, "coach")) : err(410, "gone");
      }
      return write("coach", t, sub, method, body) ?? err(404, "not_found");
    }

    // ---- guardian ----
    const g = sch.guardian;
    const cs = /^\/v1\/children\/([^/]+)\/schedules$/.exec(path);
    if (cs)
      return g && g.childId === cs[1] ? reply(200, { items: g.items }) : err(404, "not_found");
    const gt = /^\/v1\/children\/([^/]+)\/teams\/([^/]+)\/(schedule|events\/([^/]+))$/.exec(path);
    if (gt) {
      const t = teamOf(gt[2] as string);
      const mine = !!g && g.childId === gt[1] && g.items.some((i) => i.team.id === gt[2]);
      if (!g || !t || !mine) return err(404, "not_found");
      if (gt[3] === "schedule")
        return reply(200, {
          ...teamSchedule(t, past, { addGame: false, addPractice: false }),
          child: { id: g.childId, firstName: g.firstName },
        });
      const e = find(t, gt[4] as string);
      return e ? reply(200, detail(t, e, "guardian")) : err(410, "gone");
    }
    return err(404, "not_found");
  };
  return Object.assign(base, { sch: state }) as unknown as SchedulesApi;
}

/**
 * `GET /v1/notices`' first-page rule over the base fake's list (contracts "Notices"): `pinned` = unread urgent, newest first, at
 * most 20, on the first page only (no `cursor`); `items` hold the rest on every page. Every item carries `urgent` (false when unset).
 */
export function pinnedNotices<T extends FakeApi>(api: T): T {
  const impl = api as unknown as { handle: Handle };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, opts) => {
    const url = new URL(String(input));
    const res = (await inner(input, opts)) as {
      ok: boolean;
      status: number;
      json(): Promise<{
        items: { urgent?: boolean; readAt: string | null; createdAt: string }[];
        nextCursor: string | null;
      }>;
    };
    if (
      (opts?.method ?? "GET").toUpperCase() !== "GET" ||
      url.pathname !== "/v1/notices" ||
      !res.ok
    )
      return res;
    const page = await res.json();
    const urgentUnread = (n: { urgent?: boolean; readAt: string | null }) =>
      n.urgent === true && n.readAt === null;
    const items = page.items.map((n) => ({ ...n, urgent: n.urgent ?? false }));
    const body = {
      items: items.filter((n) => !urgentUnread(n)),
      nextCursor: page.nextCursor,
      ...(url.searchParams.has("cursor")
        ? null
        : {
            pinned: items
              .filter(urgentUnread)
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .slice(0, 20),
          }),
    };
    return reply(200, body);
  };
  return api;
}
