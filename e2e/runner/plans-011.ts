/**
 * Runner plans for the 011 flows (schedules). Same cast as 009 and 010 (plans-009.ts, plans-010.ts): Ida (harness, MFA-checked admin) seeds and acts through the admin API, Hal (EMAIL, a
 * co-admin without a second step) is on the phone as the admin; the coach flow puts Luis Ortega on the phone and the guardian flows put Priya Ortega on it. Every date is derived from the
 * org's today, so the flows do not rot. Events a flow expects to START WITHIN 24 HOURS (US3, nav-01: the Urgent line and the pinned notice) are placed by `soon()` from the org clock
 * (America/Chicago, ADR 0013) and the season starts today (T033); every other event is dated tomorrow or later, so it is never urgent by accident.
 * Written and validated statically; NOT run (simulator runs are paused; release blocker 27).
 * Arithmetic: each save writes one `team_event.*` audit entry and sends one notice per person (SC-006), so a check counts the seed's own saves first.
 */
import { randomUUID } from "node:crypto";
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { addDays, dayLabel } from "./plans-004.ts";
import { chargers, count, dobForAge, openAsIda, registerAs, season } from "./plans-009.ts";

const PRIYA = { first: "Priya", last: "Ortega" };
const BEN = { first: "Ben", last: "Hart" };
export const TH = "3rd–4th";
const K2 = "K–2nd";
const PARK3 = "Boerne City Park, Field 3";
const STADIUM = "Champion HS Stadium";

const seasonId = (c: Ctx) => c.s.seasons["Fall 2027"] as string;
const base = (c: Ctx) => `/v1/admin/orgs/${c.s.orgId}/seasons/${seasonId(c)}`;
const divisionId = (c: Ctx, name: string) => c.s.divisions[`Fall 2027:${name}`] as string;
const team = (c: Ctx, name: string) => c.s.teams[name] as string;

// ---------- date and time helpers (calendar arithmetic only: the dates are days, not instants) ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Sep 7" */
export const monDay = (iso: string): string =>
  `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8))}`;
/** ISO weekday of a day: 1 = Monday … 7 = Sunday (the contract's `Weekday`). */
export const isoWeekday = (iso: string): number => {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};
/** The first day on or after `iso` that falls on `weekday`. */
const onOrAfter = (iso: string, weekday: number): string => {
  let d = iso;
  while (isoWeekday(d) !== weekday) d = addDays(d, 1);
  return d;
};
/** The days from `first` to `until` (inclusive) that fall on one of `weekdays`: the same rule the server's `app.practice_dates` applies (contracts, `RepeatRule`). */
const ruleDates = (first: string, until: string, weekdays: number[]): string[] => {
  const out: string[] = [];
  for (let d = first; d <= until; d = addDays(d, 1))
    if (weekdays.includes(isoWeekday(d))) out.push(d);
  return out;
};
/** "18:00" -> hour "6", minute "00", meridiem "PM", text "6:00 PM" (what the screens show; `_lib/pick-time.yaml` takes the 24-hour text itself). */
export function t12(hhmm: string): { h: string; m: string; ap: string; text: string } {
  const [hh, mm] = hhmm.split(":").map(Number) as [number, number];
  const h = hh % 12 === 0 ? 12 : hh % 12;
  const m = String(mm).padStart(2, "0");
  const ap = hh < 12 ? "AM" : "PM";
  return { h: String(h), m, ap, text: `${h}:${m} ${ap}` };
}
const hhmm = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
/** Minutes since midnight now, in the org's zone (America/Chicago for every org, ADR 0013). */
function orgMinutesNow(): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return n("hour") * 60 + n("minute");
}
/**
 * An event that starts within 24 h of now and is still to come when the flow runs: starts about 2 h from now on a quarter hour, 2 h long (so the flow can move the start 30 min later and the
 * start stays before the end). After 21:30 it is tomorrow 04:00–06:00 (still within 24 h, never across midnight); the spring-forward hour (02:00–02:59 on the second Sunday of March) and the
 * hour before it are avoided (a start there is refused, spec Edge Cases): they become 03:00. Arithmetic: now 19:20 -> 21:20 -> 21:30 (<= 21:30), end 23:30; now 20:00 -> 22:00 -> tomorrow 04:00.
 */
export function soon(today: string): { date: string; start: string; end: string; later: string } {
  let q = Math.ceil((orgMinutesNow() + 120) / 15) * 15;
  let date = today;
  if (q > 21 * 60 + 30) {
    date = addDays(today, 1);
    q = 4 * 60;
  } else if (q >= 60 && q < 180) q = 180;
  return { date, start: hhmm(q), end: hhmm(q + 120), later: hhmm(q + 30) };
}

// ---------- the world ----------

interface World {
  today: string;
  start: string;
  code: string | null;
  priya: Persona | null;
}

/**
 * Org Chargers, Fall 2027 starting `startIn` days from today (0 = today), the four grade divisions, teams 3rd–4th Navy, Gold and White and K–2nd Navy. With `kids`, registration is open and
 * Priya Ortega (harness, `c.s.alice`) is the guardian of the children `kid()` registers. Dates the flows pick are never before the season's start.
 */
export async function world(c: Ctx, startIn: number, kids: boolean): Promise<World> {
  const today = await chargers(c);
  await season(c, today, "Fall 2027", startIn);
  c.s.teams = {};
  c.s.people = {};
  for (const [div, n] of [
    [TH, "Navy"],
    [TH, "Gold"],
    [TH, "White"],
    [K2, "Navy"],
  ] as const) {
    const name = `${div} ${n}`;
    c.s.teams[name] = (
      await c.h.addTeam(c.s.ida, c.s.orgId, seasonId(c), divisionId(c, div), name)
    ).id;
  }
  let code: string | null = null;
  let priya: Persona | null = null;
  if (kids) {
    code = (await openAsIda(c, "Fall 2027")).code;
    priya = await c.h.adult(c.h.email("priya"), PRIYA);
    c.s.alice = priya;
  }
  return { today, start: addDays(today, startIn), code, priya };
}

async function setTeam(c: Ctx, regId: string, teamId: string): Promise<void> {
  const g = await c.s.ida.get<{ version: number }>(`${base(c)}/registrations/${regId}`);
  assert(g.status === 200, `registration read answered ${g.status}`);
  const r = await c.s.ida.post(`${base(c)}/registrations/${regId}/team`, {
    expectedVersion: g.body.version,
    teamId,
  });
  assert(r.status === 200, `set team answered ${r.status}`);
}

/** `owner` registers a grade-3 child (age 8 on the as-of date, start + 30) in 3rd–4th and Ida puts the child on `teamName`. Returns the child's id and registration id. */
export async function kid(
  c: Ctx,
  w: World,
  owner: Persona,
  first: string,
  last: string,
  teamName: string,
): Promise<{ childId: string; regId: string }> {
  const child = await c.h.createChild(owner, { first, last }, dobForAge(addDays(w.start, 30), 8));
  const regId = await registerAs(owner, w.code as string, child.id, "3", divisionId(c, TH));
  await setTeam(c, regId, team(c, teamName));
  return { childId: child.id, regId };
}

/** A coach of `teamName` (harness persona; invited, accepted and confirmed through the API), kept in `c.s.people[key]`. */
async function coach(
  c: Ctx,
  key: string,
  name: { first: string; last: string },
  teamName: string,
  position: "head" | "assistant",
): Promise<Persona> {
  const p = await c.h.adult(c.h.email(key), name);
  await c.h.addCoach(c.s.orgId, c.s.ida, p, { teamId: team(c, teamName), position });
  c.s.people[key] = p;
  return p;
}

// ---------- events (through the public admin API, as Ida) ----------

export const practice = (date: string, start = "18:00", end = "19:30", location = PARK3) => ({
  kind: "practice",
  date,
  startTime: start,
  endTime: end,
  arriveTime: null,
  location,
  notes: null,
  repeat: null,
});
export const game = (
  date: string,
  start: string,
  end: string,
  arrive: string | null,
  location = STADIUM,
) => ({
  kind: "game",
  date,
  startTime: start,
  endTime: end,
  arriveTime: arrive,
  location,
  opponent: "Helotes Hawks",
  homeAway: "home",
  notes: null,
  repeat: null,
});
/** One event added by Ida; returns its id. */
export async function addEvent(
  c: Ctx,
  teamName: string,
  req: Record<string, unknown>,
): Promise<string> {
  const ids = await c.h.addEventsAs(c.s.ida, c.s.orgId, seasonId(c), team(c, teamName), req);
  return ids[0] as string;
}
const cancel = (c: Ctx, teamName: string, eventId: string, reason: "weather" | "lightning") =>
  c.h.cancelEventAs(c.s.ida, c.s.orgId, seasonId(c), team(c, teamName), eventId, reason);

// ---------- reads ----------

interface Counts {
  toCome: number;
  gamesToCome: number;
  cancelledToCome: number;
  past: number;
}
/** The admin read of a team's schedule (`GET …/teams/{id}/schedule`). */
async function adminSchedule(c: Ctx, teamName: string) {
  const r = await c.s.ida.get<{ counts: Counts; upcoming: { id: string }[] }>(
    `${base(c)}/teams/${team(c, teamName)}/schedule`,
  );
  assert(r.status === 200, `team schedule read answered ${r.status}`);
  return r.body;
}
interface Notice {
  id: string;
  kind: string;
  urgent: boolean;
}
/** Every notice on the first page, pinned ones included (`GET /v1/notices`: `pinned` is not in `items`, contracts "Notices"). */
async function notices(p: Persona): Promise<Notice[]> {
  const r = await p.get<{ items: Notice[]; pinned?: Notice[] }>("/v1/notices?limit=50");
  assert(r.status === 200, `notices answered ${r.status}`);
  return [...(r.body.pinned ?? []), ...r.body.items];
}
const ofKind = (ns: Notice[], kind: string) => ns.filter((n) => n.kind === kind);
const audit = (c: Ctx, action: string) =>
  count(c, "select count(*)::text as n from audit.entry where action = $1 and season_id = $2", [
    action,
    seasonId(c),
  ]);
const status = async (p: Persona, path: string) => (await p.get(path)).status;

/** The first season length (days after the start) whose end falls on day 5..25 of a month, so the day three days before it is in the same month (the calendar needs no Previous Month). */
function startWhoseEndIsMidMonth(today: string): number {
  for (let s = 1; ; s++) {
    const day = Number(addDays(today, s + 90).slice(8));
    if (day >= 5 && day <= 25) return s;
  }
}

export const PLANS_011: Record<string, Plan> = {
  // US1: Hal opens 3rd–4th Navy (no events), adds a game, then Tuesday and Thursday practices repeating over six weeks, each in ONE save (SC-001).
  "sched-011-us1-add-game-and-practices": {
    seed: async (c) => {
      const w = await world(c, 7, true);
      const navy = `${TH} Navy`;
      const luis = await coach(c, "luis", { first: "Luis", last: "Ortega" }, navy, "head");
      c.s.coach = luis;
      await kid(c, w, w.priya as Persona, "Ava", "Nguyen", navy);
      // The first Monday on or after start + 1 (so after the season's first day and in the future); the game is the Saturday of that week.
      const monday = onOrAfter(addDays(w.start, 1), 1);
      const saturday = addDays(monday, 5);
      // First date = that Monday, until = Monday + 41 days (a Sunday, five full weeks after the sixth Monday's week begins): Tuesdays and Thursdays of six weeks.
      const until = addDays(monday, 41);
      const dates = ruleDates(monday, until, [2, 4]);
      assert(
        dates.length === 12,
        `six weeks of Tuesdays and Thursdays is 12 (got ${dates.length})`,
      );
      c.env.GAME_LABEL = dayLabel(saturday);
      c.env.FIRST_LABEL = dayLabel(monday);
      c.env.UNTIL_LABEL = dayLabel(until);
      c.env.PRACTICE_COUNT = String(dates.length);
      c.env.PRACTICE_SUMMARY = `Tuesdays and Thursdays, ${monDay(dates[0] as string)} – ${monDay(dates.at(-1) as string)}, 6:00–7:30 PM`;
      c.env.TO_COME_AFTER = String(1 + dates.length);
    },
    checks: [
      async (c) => {
        const navy = `${TH} Navy`;
        const n = Number(c.env.PRACTICE_COUNT);
        const s = await adminSchedule(c, navy);
        // SC-001: 1 game + 12 practices, in two saves
        assert(
          s.counts.toCome === 1 + n,
          `to come is 1 game + ${n} practices (got ${s.counts.toCome})`,
        );
        assert(s.counts.gamesToCome === 1, "one game");
        assert(
          (await audit(c, "team_event.added")) === 2,
          "two team_event.added entries: the game and the whole repeat (SC-001, SC-006)",
        );
        const priya = await notices(c.s.alice);
        assert(
          ofKind(priya, "schedule_event_added").length === 2,
          "Priya got one notice per save, not one per practice (SC-006)",
        );
        assert(
          ofKind(priya, "schedule_event_added").every((x) => !x.urgent),
          "adding is never urgent (US3-AS6)",
        );
        const luis = await notices(c.s.coach);
        assert(
          ofKind(luis, "staff_schedule_event_added").length === 2,
          "Luis got one coach notice per save",
        );
      },
    ],
  },

  // US2: Hal reads the season schedule: one card, the list, the division and team filters, an event and Back with the filters kept.
  "sched-011-us2-season-schedule": {
    seed: async (c) => {
      await world(c, 1, false);
      const today = await c.h.orgToday(c.s.ida, c.s.orgId);
      const navy = `${TH} Navy`;
      const gold = `${TH} Gold`;
      const navyCancelled = await addEvent(c, navy, practice(addDays(today, 2)));
      await addEvent(c, navy, practice(addDays(today, 4)));
      const goldPractice = await addEvent(
        c,
        gold,
        practice(addDays(today, 3), "18:00", "19:30", "Boerne City Park, Field 4"),
      );
      const k2Game = await addEvent(
        c,
        `${K2} Navy`,
        game(addDays(today, 5), "09:00", "10:30", "08:15"),
      );
      await cancel(c, navy, navyCancelled, "lightning"); // starts more than 24 h away: not urgent
      c.env.TH_DIVISION = divisionId(c, TH);
      c.env.NAVY_ID = team(c, navy);
      c.env.GOLD_EV = goldPractice;
      c.env.K2_EV = k2Game;
      c.env.NAVY_CANCELLED_EV = navyCancelled;
    },
    checks: [
      async (c) => {
        // contracts SeasonScheduleSummary: toCome excludes cancelled, cancelledToCome counts them: Navy d+4, Gold d+3, K–2nd Navy d+5 = 3 to come, Navy d+2 = 1 cancelled
        const sum = await c.s.ida.get<{ toCome: number; cancelledToCome: number }>(
          `${base(c)}/schedule/summary`,
        );
        assert(sum.status === 200, `summary answered ${sum.status}`);
        assert(
          sum.body.toCome === 3 && sum.body.cancelledToCome === 1,
          "3 to come and 1 cancelled",
        );
        // the list (to come only) holds the cancelled one too: 4 rows
        const list = await c.s.ida.get<{ items: unknown[] }>(`${base(c)}/schedule`);
        assert(list.status === 200, `season schedule answered ${list.status}`);
        assert(list.body.items.length === 4, "four rows to come, cancelled included");
      },
    ],
  },

  // US3: Hal edits the start of a practice that starts within 24 h, cancels it for lightning (Urgent), then deletes another practice.
  "sched-011-us3-change-cancel-delete": {
    seed: async (c) => {
      const w = await world(c, 0, true);
      const navy = `${TH} Navy`;
      await kid(c, w, w.priya as Persona, "Ava", "Nguyen", navy);
      await coach(c, "luis", { first: "Luis", last: "Ortega" }, navy, "head");
      const s = soon(w.today);
      c.env.A_ID = await addEvent(c, navy, practice(s.date, s.start, s.end));
      c.env.B_ID = await addEvent(c, navy, practice(addDays(w.today, 3)));
      const old = t12(s.start);
      const next = t12(s.later);
      c.env.OLD_START = old.text;
      // "Changed: was 12:30–2:30 PM": a practice's old range drops the start's AM/PM when both ends share it
      c.env.OLD_START_HM = `${old.h}:${old.m}`;
      c.env.NEW_TIME24 = s.later;
      c.env.NEW_START_TEXT = `${next.h}:${next.m}`;
    },
    checks: [
      async (c) => {
        // the seed adds two events (A, B); the phone changes A, cancels A and deletes B
        assert((await audit(c, "team_event.added")) === 2, "two added entries from the seed");
        assert((await audit(c, "team_event.changed")) === 1, "one changed entry");
        assert((await audit(c, "team_event.cancelled")) === 1, "one cancelled entry");
        assert((await audit(c, "team_event.deleted")) === 1, "one deleted entry");
        const priya = await notices(c.s.alice);
        const one = (k: string) => ofKind(priya, k);
        assert(one("schedule_event_added").length === 2, "two added notices (the seed)");
        assert(one("schedule_event_changed").length === 1, "one changed notice");
        assert(one("schedule_event_cancelled").length === 1, "one cancelled notice");
        assert(one("schedule_event_removed").length === 1, "one removed notice");
        // US3-AS6: A starts within 24 h before and after the change, so its change and cancel are urgent; B is days away, so the removal is not; adding never is
        assert(one("schedule_event_changed")[0]?.urgent === true, "the change is urgent");
        assert(one("schedule_event_cancelled")[0]?.urgent === true, "the cancel is urgent");
        assert(one("schedule_event_removed")[0]?.urgent === false, "the removal is not urgent");
        assert(
          one("schedule_event_added").every((x) => !x.urgent),
          "adding is never urgent",
        );
        const s = await adminSchedule(c, `${TH} Navy`);
        assert(
          s.counts.toCome === 0 && s.counts.cancelledToCome === 1,
          "nothing to come but A, cancelled",
        );
      },
    ],
  },

  // nav-01: Priya's Activity pins the urgent cancel; it opens the event; Back returns to Activity and the row has left the pinned area.
  "sched-011-nav-01-urgent-notice": {
    seed: async (c) => {
      const w = await world(c, 0, true);
      const navy = `${TH} Navy`;
      await kid(c, w, w.priya as Persona, "Leo", "Ortega", navy);
      c.env.EMAIL = (w.priya as Persona).email; // Priya is on the phone, not Hal
      const s = soon(w.today);
      const eventId = await addEvent(c, navy, practice(s.date, s.start, s.end));
      await cancel(c, navy, eventId, "lightning"); // starts within 24 h: urgent
      const urgent = ofKind(await notices(w.priya as Persona), "schedule_event_cancelled");
      assert(
        urgent.length === 1 && urgent[0]?.urgent === true,
        "Priya has one urgent cancel notice",
      );
      c.env.URGENT_NOTICE = (urgent[0] as Notice).id;
      c.env.EVENT_ID = eventId;
    },
    checks: [
      async (c) => {
        const r = await c.s.alice.get<{ items: Notice[]; pinned?: Notice[] }>(
          "/v1/notices?limit=50",
        );
        assert(r.status === 200, `notices answered ${r.status}`);
        assert(
          (r.body.pinned ?? []).length === 0,
          "nothing is pinned once the urgent notice is read",
        );
        const row = r.body.items.find((n) => n.id === c.env.URGENT_NOTICE);
        assert(row !== undefined && row.urgent === true, "the notice stays in items, still urgent");
      },
    ],
  },

  // US4: Luis (head coach of 3rd–4th Navy) adds a practice, finds no buttons on a game, and cancels a practice in 5 taps from the Teams tab (SC-002).
  "sched-011-us4-head-coach": {
    seed: async (c) => {
      const w = await world(c, 1, true);
      const navy = `${TH} Navy`;
      const luis = await coach(c, "luis", { first: "Luis", last: "Ortega" }, navy, "head");
      await coach(c, "kendra", { first: "Kendra", last: "Price" }, navy, "assistant");
      c.s.coach = luis;
      c.env.EMAIL = luis.email; // Luis is on the phone, not Hal
      await kid(c, w, w.priya as Persona, "Ava", "Nguyen", navy);
      const d = (n: number) => addDays(w.today, n);
      // the card shows the next three, by start: P1 (d+2), P2 (d+3), G1 (d+4)
      c.env.P1_ID = await addEvent(c, navy, practice(d(2)));
      c.env.P2_ID = await addEvent(c, navy, practice(d(3)));
      c.env.G1_ID = await addEvent(c, navy, game(d(4), "09:00", "10:30", "08:15"));
      await addEvent(
        c,
        `${TH} Gold`,
        practice(d(2), "18:00", "19:30", "Boerne City Park, Field 4"),
      );
      c.env.NEW_LABEL = dayLabel(d(6));
      c.env.GOLD_ID = team(c, `${TH} Gold`);
    },
    checks: [
      async (c) => {
        const navy = team(c, `${TH} Navy`);
        const luis = c.s.coach;
        const kendra = c.s.people.kendra as Persona;
        // P1 cancelled, P2 and G1 stay, one practice added on the phone: 3 to come (1 game), 1 cancelled
        const s = await luis.get<{
          counts: Counts;
          can: { addGame: boolean; addPractice: boolean };
        }>(`/v1/teams/${navy}/schedule`);
        assert(s.status === 200, `Luis reads his team's schedule (${s.status})`);
        assert(
          s.body.counts.toCome === 3 &&
            s.body.counts.gamesToCome === 1 &&
            s.body.counts.cancelledToCome === 1,
          "3 to come (1 game) and 1 cancelled",
        );
        assert(
          s.body.can.addPractice === true && s.body.can.addGame === false,
          "Luis adds practices, not games",
        );
        // US4-AS4: the assistant reads but cannot add; the head coach cannot add a game; nobody reads another team
        const k = await kendra.get<{ can: { addPractice: boolean } }>(`/v1/teams/${navy}/schedule`);
        assert(
          k.status === 200 && k.body.can.addPractice === false,
          "Kendra reads, with no Add practice",
        );
        const body = {
          addId: randomUUID(),
          ...practice(addDays(c.env.NEW_LABEL ? "2099-01-01" : "2099-01-01", 0)),
        };
        assert(
          (await kendra.post(`/v1/teams/${navy}/events`, body)).status === 404,
          "Kendra's add is refused (404)",
        );
        const g = { addId: randomUUID(), ...game("2099-01-01", "09:00", "10:30", null) };
        assert(
          (await luis.post(`/v1/teams/${navy}/events`, g)).status === 404,
          "Luis's game is refused (404)",
        );
        assert(
          (await status(luis, `/v1/teams/${c.env.GOLD_ID}/schedule`)) === 404,
          "another team's schedule is refused",
        );
        // audit and notices: the seed adds P1, P2, G1 and Gold's practice (4 saves) + Luis's 1 = 5 added; 1 cancelled by Luis
        assert(
          (await audit(c, "team_event.added")) === 5,
          "five added entries (four seeded, one on the phone)",
        );
        assert((await audit(c, "team_event.cancelled")) === 1, "one cancelled entry");
        const priya = await notices(c.s.alice);
        // Priya's child is on Navy only: Navy's three seeded adds + Luis's add = 4
        assert(ofKind(priya, "schedule_event_added").length === 4, "four added notices");
        assert(ofKind(priya, "schedule_event_cancelled").length === 1, "one cancelled notice");
      },
    ],
  },

  // US5: Priya reads Leo's next event and schedule in 3 taps (SC-003), opens a changed game read-only; another team's schedule is closed to her.
  "sched-011-us5-guardian": {
    seed: async (c) => {
      const w = await world(c, 1, true);
      const navy = `${TH} Navy`;
      const gold = `${TH} Gold`;
      const priya = w.priya as Persona;
      c.env.EMAIL = priya.email; // Priya is on the phone, not Hal
      const leo = await kid(c, w, priya, "Leo", "Ortega", navy);
      const ben = await c.h.adult(c.h.email("ben"), BEN);
      c.s.bob = ben;
      await kid(c, w, ben, "Eli", "Hart", gold);
      const d = (n: number) => addDays(w.today, n);
      // E1 (first, cancelled for lightning), E2 (next that is not cancelled), E3 (a game, moved from 10:00 AM to 9:00 AM)
      c.env.E1_ID = await addEvent(c, navy, practice(d(2)));
      c.env.E2_ID = await addEvent(c, navy, practice(d(3)));
      c.env.E3_ID = await addEvent(c, navy, game(d(4), "10:00", "11:30", "08:15"));
      await cancel(c, navy, c.env.E1_ID, "lightning");
      await c.h.changeEventAs(c.s.ida, c.s.orgId, seasonId(c), team(c, navy), c.env.E3_ID, {
        startTime: "09:00",
      });
      c.env.GOLD_EV = await addEvent(
        c,
        gold,
        practice(d(2), "18:00", "19:30", "Boerne City Park, Field 4"),
      );
      c.env.LEO_REG = leo.regId;
      c.env.LEO_ID = leo.childId;
      c.env.NAVY_ID = team(c, navy);
      c.env.GOLD_ID = team(c, gold);
    },
    checks: [
      async (c) => {
        const priya = c.s.alice;
        const mine = await priya.get<{ upcoming: { id: string }[]; child: { firstName: string } }>(
          `/v1/children/${c.env.LEO_ID}/teams/${c.env.NAVY_ID}/schedule`,
        );
        assert(mine.status === 200, `Priya reads Leo's team schedule (${mine.status})`);
        assert(mine.body.upcoming.length === 3, "three events, cancelled one included");
        assert(mine.body.child.firstName === "Leo", "the schedule names Leo");
        const detail = await priya.get<{
          history: unknown;
          can: { edit: boolean; cancel: boolean; delete: boolean };
        }>(`/v1/children/${c.env.LEO_ID}/teams/${c.env.NAVY_ID}/events/${c.env.E3_ID}`);
        assert(detail.status === 200, `the event page read answered ${detail.status}`);
        assert(detail.body.history === null, "no History for a guardian");
        assert(
          !detail.body.can.edit && !detail.body.can.cancel && !detail.body.can.delete,
          "every can is false for a guardian",
        );
        // US5-AS5: a team the child is not on is closed, schedule and event, whatever the ids
        assert(
          (await status(priya, `/v1/children/${c.env.LEO_ID}/teams/${c.env.GOLD_ID}/schedule`)) ===
            404,
          "Gold's schedule is refused (404)",
        );
        assert(
          (await status(
            priya,
            `/v1/children/${c.env.LEO_ID}/teams/${c.env.GOLD_ID}/events/${c.env.GOLD_EV}`,
          )) === 404,
          "Gold's event is refused (404)",
        );
        // the Next box: the cancelled E1 is `next`, E2 is `nextOpen`
        const boxes = await priya.get<{
          items: {
            registrationId: string;
            next: { id: string } | null;
            nextOpen: { id: string } | null;
          }[];
        }>(`/v1/children/${c.env.LEO_ID}/schedules`);
        assert(boxes.status === 200, `child schedules answered ${boxes.status}`);
        const box = boxes.body.items.find((b) => b.registrationId === c.env.LEO_REG);
        assert(
          box?.next?.id === c.env.E1_ID && box?.nextOpen?.id === c.env.E2_ID,
          "next is E1, nextOpen is E2",
        );
      },
    ],
  },

  // US6: Hal's archive and delete of 3rd–4th White (two practices to come) are refused with OK; a shorter season end is refused with the count.
  "sched-011-us6-team-refusals": {
    seed: async (c) => {
      const today = await chargers(c);
      const startIn = startWhoseEndIsMidMonth(today);
      await season(c, today, "Fall 2027", startIn);
      c.s.teams = {};
      c.s.people = {};
      for (const [div, n] of [
        [TH, "Navy"],
        [TH, "White"],
      ] as const)
        c.s.teams[`${div} ${n}`] = (
          await c.h.addTeam(c.s.ida, c.s.orgId, seasonId(c), divisionId(c, div), `${div} ${n}`)
        ).id;
      const start = addDays(today, startIn);
      const end = addDays(start, 90);
      const newEnd = addDays(end, -3);
      // White: two practices well inside the season; Navy: two practices on the season's last two days (end - 1 and end), outside the shortened end (end - 3)
      await addEvent(c, `${TH} White`, practice(addDays(start, 1)));
      await addEvent(c, `${TH} White`, practice(addDays(start, 2)));
      await addEvent(c, `${TH} Navy`, practice(addDays(end, -1)));
      await addEvent(c, `${TH} Navy`, practice(end));
      c.env.NEW_END_LABEL = dayLabel(newEnd);
      // the dialog's range (contracts "Season events outside"): the start without a year, the new end with it; when the
      // range crosses a year the start carries its year too, as the app writes it ("Dec 10, 2026 – Mar 7, 2027")
      const startYear = start.slice(0, 4) === newEnd.slice(0, 4) ? "" : `, ${start.slice(0, 4)}`;
      c.env.OUTSIDE_RANGE = `${monDay(start)}${startYear} – ${monDay(newEnd)}, ${newEnd.slice(0, 4)}`;
    },
    checks: [
      async (c) => {
        const white = await adminSchedule(c, `${TH} White`);
        assert(white.counts.toCome === 2, "White still has its two practices");
        const navy = await adminSchedule(c, `${TH} Navy`);
        assert(
          navy.counts.toCome === 2,
          "Navy still has its two late practices (the season edit was refused)",
        );
        const r = await c.s.ida.get<{
          divisions: { teams: { id: string; archived: unknown }[] }[];
        }>(base(c));
        const t = r.body.divisions
          .flatMap((d) => d.teams)
          .find((x) => x.id === team(c, `${TH} White`));
        assert(t !== undefined, "3rd–4th White still exists");
        assert(t?.archived === null, "and is not archived");
      },
    ],
  },
};
