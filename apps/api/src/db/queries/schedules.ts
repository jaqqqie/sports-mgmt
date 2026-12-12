import type {
  AddEventsRequest as AddEventsRequestSchema,
  AddEventsResponse as AddEventsResponseSchema,
  CancelEventRequest as CancelEventRequestSchema,
  ChangeEventRequest as ChangeEventRequestSchema,
  ChildSchedulesResponse as ChildSchedulesResponseSchema,
  EventDetail,
  EventForm as EventFormSchema,
  HistoryEntry as HistoryEntrySchema,
  PreviewPracticesResponse as PreviewPracticesResponseSchema,
  ScheduleEvent,
  SeasonSchedule as SeasonScheduleSchema,
  SeasonScheduleSummary as SeasonScheduleSummarySchema,
  TeamSchedule,
} from "@sm/contracts";
import { SEASON_SCHEDULE_PAGE } from "@sm/contracts";
import type { z } from "zod";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { canUse } from "./authz.js";
import { MICROS_FORMAT } from "./cursor.js";
import { seasonDivisions, seasonFacts } from "./registrations.js";
import { orgToday } from "./seasons.js";

type AddEventsRequest = z.infer<typeof AddEventsRequestSchema>;
type AddEventsResponse = z.infer<typeof AddEventsResponseSchema>;
type CancelEventRequest = z.infer<typeof CancelEventRequestSchema>;
type ChangeEventRequest = z.infer<typeof ChangeEventRequestSchema>;
type ChildSchedulesResponse = z.infer<typeof ChildSchedulesResponseSchema>;
type EventForm = z.infer<typeof EventFormSchema>;
type HistoryEntry = z.infer<typeof HistoryEntrySchema>;
type PreviewPracticesResponse = z.infer<typeof PreviewPracticesResponseSchema>;
type SeasonSchedule = z.infer<typeof SeasonScheduleSchema>;
type SeasonScheduleSummary = z.infer<typeof SeasonScheduleSummarySchema>;

/**
 * Schedules (011, contracts/api.md; data-model §3). Writes are `app.*` commands; every read is one of the definer
 * functions of §3.4, so each derived value (ended, counts, "changed was", audience) has one source in SQL (FR-017).
 * Nothing here knows who added or changed an event: the reads never return it (FR-009, FR-010).
 */

/** Who is acting: the command's `p_as`, and which reads and gates apply. */
export interface Acting {
  as: "org" | "coach" | "child"; // role-literal-ok: schedule actor path, not a role key
}

/** The columns of an event row, "E" (§3.4). */
export interface EventRow {
  id: string;
  version: number;
  team_id: string;
  kind: "game" | "practice";
  event_date: string;
  start_time: string;
  end_time: string;
  arrive_time: string | null;
  location: string;
  opponent: string | null;
  home_away: "home" | "away" | null;
  notes: string | null;
  cancel_reason: "weather" | "lightning" | "heat" | "field_closed" | "other" | null;
  cancel_reason_text: string | null;
  changed_was: Record<string, string | null> | null;
  ended: boolean;
}

/** `E` as SQL text, every time as `HH:MM` and the date as text (the database's `time` prints seconds). */
const E_COLUMNS = (alias: string) => `
  ${alias}.id, ${alias}.version::int as version, ${alias}.team_id, ${alias}.kind::text as kind,
  ${alias}.event_date::text as event_date, to_char(${alias}.start_time, 'HH24:MI') as start_time,
  to_char(${alias}.end_time, 'HH24:MI') as end_time, to_char(${alias}.arrive_time, 'HH24:MI') as arrive_time,
  ${alias}.location, ${alias}.opponent, ${alias}.home_away::text as home_away, ${alias}.notes,
  ${alias}.cancel_reason::text as cancel_reason, ${alias}.cancel_reason_text, ${alias}.changed_was, ${alias}.ended`;

const hhmm = (v: string | null): string | null => (v === null ? null : v.slice(0, 5));

export function toEvent(r: EventRow): ScheduleEvent {
  const was: Record<string, string | null> = r.changed_was ?? {};
  const changed =
    r.changed_was === null || Object.keys(was).length === 0
      ? null
      : { was: r.changed_was as NonNullable<ScheduleEvent["changed"]>["was"] };
  return {
    id: r.id,
    version: r.version,
    kind: r.kind,
    date: r.event_date,
    startTime: hhmm(r.start_time) as string,
    endTime: hhmm(r.end_time) as string,
    arriveTime: hhmm(r.arrive_time),
    location: r.location,
    opponent: r.opponent,
    homeAway: r.home_away,
    notes: r.notes,
    cancelled:
      r.cancel_reason === null
        ? null
        : { reason: r.cancel_reason, reasonText: r.cancel_reason_text },
    changed,
    ended: r.ended,
  };
}

/** `app.my_child_schedules` hands `next` over as jsonb of the same columns (snake_case, times with seconds). */
function eventFromJson(j: Record<string, unknown> | null): ScheduleEvent | null {
  if (j === null) return null;
  const s = (k: string): string | null => (typeof j[k] === "string" ? (j[k] as string) : null);
  return toEvent({
    id: s("id") as string,
    version: Number(j.version),
    team_id: s("team_id") as string,
    kind: s("kind") as EventRow["kind"],
    event_date: s("event_date") as string,
    start_time: s("start_time") as string,
    end_time: s("end_time") as string,
    arrive_time: s("arrive_time"),
    location: s("location") as string,
    opponent: s("opponent"),
    home_away: s("home_away") as EventRow["home_away"],
    notes: s("notes"),
    cancel_reason: s("cancel_reason") as EventRow["cancel_reason"],
    cancel_reason_text: s("cancel_reason_text"),
    changed_was: (j.changed_was ?? null) as EventRow["changed_was"],
    ended: j.ended === true,
  });
}

// --- the header and the team's schedule -----------------------------------------------------------------------------------------------

interface HeaderRow {
  team_name: string;
  team_archived: boolean;
  division_id: string;
  division_name: string;
  season_id: string;
  season_name: string;
  season_start: string;
  season_end: string;
  season_archived: boolean;
  org_id: string;
  org_name: string;
}

async function teamHeader(tx: Tx, teamId: string): Promise<HeaderRow> {
  const rows = await tx<HeaderRow[]>`
    select team_name, team_archived, division_id, division_name, season_id, season_name,
           season_start::text as season_start, season_end::text as season_end, season_archived, org_id, org_name
      from app.team_schedule_header(${teamId}::uuid)`;
  const h = rows[0];
  if (!h) throw ApiProblem.of("not_found");
  return h;
}

/**
 * A coach's org id, and the gate of the coach view. A coach reads no `app.team` row under RLS (006), so it comes from the header read, whose own gate
 * (`authz.can_read_team_schedule`) is `SM001` for an ex-coach: 404 (contracts "Coach").
 */
export async function coachTeamOrg(tx: Tx, teamId: string): Promise<string> {
  // The Teams paths are the coach view: an org admin who is not on this team reads it through the admin paths only.
  const mine = await tx<{ held: boolean }[]>`
    select ${teamId}::uuid in (select authz.my_team_ids_with('own_team_schedules.read'::app.permission_key)) as held`;
  if (mine[0]?.held !== true) throw ApiProblem.of("not_found");
  return (await teamHeader(tx, teamId)).org_id;
}

/** True when the team is one where I hold the position permission that sets practices. */
export async function holdsPracticesOn(tx: Tx, teamId: string): Promise<boolean> {
  const rows = await tx<{ held: boolean }[]>`
    select ${teamId}::uuid in (select authz.my_team_ids_with('own_team_practices.manage'::app.permission_key)) as held`;
  return rows[0]?.held === true;
}

/** The child must be mine and active, with an active registration on this team (RLS), else 404. */
export async function requireChildOnTeam(tx: Tx, childId: string, teamId: string): Promise<void> {
  const rows = await tx<{ one: number }[]>`
    select 1 as one
      from app.season_registration r
     where r.child_id = ${childId}::uuid and r.team_id = ${teamId}::uuid and r.status = 'active'
       and r.child_id in (select authz.my_active_child_ids())`;
  if (rows.length === 0) throw ApiProblem.of("not_found");
}

export async function requireMyActiveChild(tx: Tx, childId: string): Promise<void> {
  const rows = await tx<{ mine: boolean }[]>`
    select ${childId}::uuid in (select authz.my_active_child_ids()) as mine`;
  if (rows[0]?.mine !== true) throw ApiProblem.of("not_found");
}

async function childFirstName(tx: Tx, childId: string): Promise<string> {
  const rows = await tx<{ first_name: string }[]>`
    select first_name from app.child where id = ${childId}::uuid`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("not_found");
  return r.first_name;
}

/**
 * The team's schedule (`can` is decided by the caller from its permissions). `app.team_schedule` returns ended and to come
 * in one list, oldest first; it is split here into `upcoming` and `past` (newest first), nothing is counted here.
 */
export async function teamSchedule(
  tx: Tx,
  teamId: string,
  past: boolean,
  can: { manage: boolean },
): Promise<TeamSchedule> {
  const h = await teamHeader(tx, teamId);
  const rows = await tx<EventRow[]>`
    select ${tx.unsafe(E_COLUMNS("e"))} from app.team_schedule(${teamId}::uuid, ${past}::boolean) e
     order by e.event_date, e.start_time, e.id`;
  const counts = await tx<
    { to_come: number; games_to_come: number; cancelled_to_come: number; past: number }[]
  >`
    select to_come::int, games_to_come::int, cancelled_to_come::int, past::int
      from app.team_schedule_counts(${teamId}::uuid)`;
  const c = counts[0] ?? { to_come: 0, games_to_come: 0, cancelled_to_come: 0, past: 0 };
  const today = await orgToday(tx, h.org_id);
  const events = rows.map(toEvent);
  const open = !h.team_archived && !h.season_archived;
  return {
    org: { id: h.org_id, name: h.org_name },
    team: { id: teamId, name: h.team_name, archived: h.team_archived },
    division: { id: h.division_id, name: h.division_name },
    season: seasonOf(h),
    today,
    counts: {
      toCome: c.to_come,
      gamesToCome: c.games_to_come,
      cancelledToCome: c.cancelled_to_come,
      past: c.past,
    },
    upcoming: events.filter((e) => !e.ended),
    past: past ? events.filter((e) => e.ended).reverse() : null,
    can: { addGame: can.manage && open, addPractice: can.manage && open },
  };
}

function seasonOf(h: HeaderRow) {
  return {
    id: h.season_id,
    name: h.season_name,
    startDate: h.season_start,
    endDate: h.season_end,
    archived: h.season_archived,
  };
}

/** Same page for a guardian, with the child's first name; the child is already known to be on the team. */
export async function childTeamSchedule(tx: Tx, childId: string, teamId: string, past: boolean) {
  const base = await teamSchedule(tx, teamId, past, { manage: false });
  return { ...base, child: { id: childId, firstName: await childFirstName(tx, childId) } };
}

/** Coach: `addPractice` from the position permission; a game can never be added by a coach. */
export async function coachTeamSchedule(
  tx: Tx,
  teamId: string,
  past: boolean,
): Promise<TeamSchedule> {
  await coachTeamOrg(tx, teamId);
  const base = await teamSchedule(tx, teamId, past, { manage: false });
  const open = !base.team.archived && !base.season.archived;
  return {
    ...base,
    can: { addGame: false, addPractice: open && (await holdsPracticesOn(tx, teamId)) },
  };
}

// --- the add form ----------------------------------------------------------------------------------------------------------------------

export async function eventForm(
  tx: Tx,
  orgId: string,
  teamId: string,
  as: "org" | "coach", // role-literal-ok: schedule actor path, not a role key
): Promise<EventForm> {
  const h = await teamHeader(tx, teamId);
  const locs = await tx<{ location: string }[]>`
    select location from app.schedule_locations(${orgId}::uuid, ${teamId}::uuid)`;
  const open = !h.team_archived && !h.season_archived;
  return {
    org: { id: h.org_id, name: h.org_name },
    team: { id: teamId, name: h.team_name },
    season: {
      id: h.season_id,
      name: h.season_name,
      startDate: h.season_start,
      endDate: h.season_end,
    },
    today: await orgToday(tx, h.org_id),
    locations: locs.map((l) => l.location).slice(0, 5),
    can: { addGame: as === "org" && open, addPractice: open },
  };
}

export async function previewPractices(
  tx: Tx,
  orgId: string,
  teamId: string,
  rule: { firstDate: string; untilDate: string; weekdays: number[] },
): Promise<PreviewPracticesResponse> {
  const rows = await tx<
    { n: number; first_date: string | null; last_date: string | null; issue: string | null }[]
  >`
    select n::int, first_date::text as first_date, last_date::text as last_date, issue
      from app.preview_practices(${orgId}::uuid, ${teamId}::uuid, ${rule.firstDate}::date, ${rule.untilDate}::date,
             array(select jsonb_array_elements_text(${JSON.stringify(rule.weekdays)}::text::jsonb)::int))`;
  const r = rows[0];
  return {
    count: r?.n ?? 0,
    firstDate: r?.first_date ?? null,
    lastDate: r?.last_date ?? null,
    issue: (r?.issue ?? null) as PreviewPracticesResponse["issue"],
  };
}

// --- writes ----------------------------------------------------------------------------------------------------------------------------

/** All or nothing; `replayed` comes from the rows. The announcement's count and dates come from the rows, not the request. */
export async function addEvents(
  tx: Tx,
  orgId: string,
  teamId: string,
  as: "org" | "coach", // role-literal-ok: schedule actor path, not a role key
  body: AddEventsRequest,
): Promise<AddEventsResponse> {
  const { addId, repeat, ...fields } = body;
  const rows = await tx<{ event_id: string; event_date: string; replayed: boolean }[]>`
    select event_id, event_date::text as event_date, replayed
      from app.add_team_events(${orgId}::uuid, ${teamId}::uuid, ${as}::app.schedule_actor, ${addId}::uuid,
             ${JSON.stringify(fields)}::text::jsonb,
             ${repeat === null ? null : JSON.stringify(repeat)}::text::jsonb)
     order by event_date, event_id`;
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (!first || !last) throw new Error("add_team_events returned no rows");
  return {
    added: {
      kind: body.kind,
      count: rows.length,
      firstDate: first.event_date,
      lastDate: last.event_date,
    },
    replayed: first.replayed,
    eventIds: rows.map((r) => r.event_id),
  };
}

export async function changeEvent(
  tx: Tx,
  orgId: string,
  eventId: string,
  as: "org" | "coach", // role-literal-ok: schedule actor path, not a role key
  body: ChangeEventRequest,
): Promise<{ version: number }> {
  const rows = await tx<{ version: number }[]>`
    select app.change_team_event(${orgId}::uuid, ${eventId}::uuid, ${as}::app.schedule_actor,
             ${body.expectedVersion}::int, ${JSON.stringify(body.patch)}::text::jsonb)::int as version`;
  return { version: (rows[0] as { version: number }).version };
}

export async function cancelEvent(
  tx: Tx,
  orgId: string,
  eventId: string,
  as: "org" | "coach", // role-literal-ok: schedule actor path, not a role key
  body: CancelEventRequest,
): Promise<{ version: number }> {
  const rows = await tx<{ version: number }[]>`
    select app.cancel_team_event(${orgId}::uuid, ${eventId}::uuid, ${as}::app.schedule_actor,
             ${body.expectedVersion}::int, ${body.reason}::app.event_cancel_reason, ${body.reasonText}::text)::int as version`;
  return { version: (rows[0] as { version: number }).version };
}

export async function deleteEvent(
  tx: Tx,
  orgId: string,
  eventId: string,
  as: "org" | "coach", // role-literal-ok: schedule actor path, not a role key
  expectedVersion: number,
): Promise<void> {
  await tx`
    select app.delete_team_event(${orgId}::uuid, ${eventId}::uuid, ${as}::app.schedule_actor, ${expectedVersion}::int)`;
}

/** SM022's second transaction (`withEventConflict`): who changed it and when; no row means the event is gone. */
export async function lastChangeToEvent(
  tx: Tx,
  eventId: string,
): Promise<{ changedBy: { name: string; isMe: boolean } | null; changedAt: string } | null> {
  const rows = await tx<{ changed_at: Date; is_me: boolean; changed_by_name: string | null }[]>`
    select changed_at, is_me, changed_by_name from app.team_event_last_change(${eventId}::uuid)`;
  const r = rows[0];
  if (!r) return null;
  return {
    changedBy: r.changed_by_name === null ? null : { name: r.changed_by_name, isMe: r.is_me },
    changedAt: r.changed_at.toISOString(),
  };
}

// --- one event -------------------------------------------------------------------------------------------------------------------------

/** Admin: the event's team, read under RLS, so a missing or foreign id is `410 gone` (contracts "Admin"). */
export async function requireEventOnTeam(tx: Tx, teamId: string, eventId: string): Promise<void> {
  const rows = await tx<{ team_id: string }[]>`
    select team_id from app.team_event where id = ${eventId}::uuid`;
  if (rows[0]?.team_id !== teamId) throw ApiProblem.of("gone");
}

/**
 * `app.team_event_detail` for a coach or a guardian whose team gate has passed: an event that is missing, deleted, foreign or
 * no longer readable is `SM001` there, and here `410 gone` (T096), the same for every one of those.
 */
async function readableEventRows<R extends object>(query: () => Promise<R[]>): Promise<R[]> {
  try {
    return await query();
  } catch (err) {
    if ((err as { code?: string } | null)?.code === "SM001") throw ApiProblem.of("gone");
    throw err;
  }
}

/** Coach: the event must be on the path's team and readable; missing, foreign or unreadable is `410 gone`. */
export async function requireReadableEventOnTeam(
  tx: Tx,
  teamId: string,
  eventId: string,
): Promise<void> {
  const rows = await readableEventRows(
    () => tx<{ team_id: string }[]>`select team_id from app.team_event_detail(${eventId}::uuid)`,
  );
  if (rows[0]?.team_id !== teamId) throw ApiProblem.of("gone");
}

interface DetailRow extends EventRow {
  within_day: boolean;
  team_archived: boolean;
  team_name: string;
  division_id: string;
  division_name: string;
  season_id: string;
  season_name: string;
  season_start: string;
  season_end: string;
  season_archived: boolean;
  org_id: string;
  org_name: string;
  my_name: string | null;
  my_role_label: string | null;
}

interface HistoryRow {
  at: Date;
  on_date: string;
  actor_display_name: string | null;
  action: HistoryEntry["action"];
  changes: HistoryEntry["changes"] | null;
  reason: HistoryEntry["reason"];
  reason_text: string | null;
  is_me: boolean;
}

async function eventHistory(tx: Tx, orgId: string, eventId: string): Promise<HistoryEntry[]> {
  const rows = await tx<HistoryRow[]>`
    select at, on_date::text as on_date, actor_display_name, action, changes, reason::text as reason, reason_text, is_me
      from app.team_event_history(${orgId}::uuid, ${eventId}::uuid)`;
  return rows.map((r) => ({
    at: r.at.toISOString(),
    on: r.on_date,
    actor: { name: r.actor_display_name ?? "", isMe: r.is_me },
    action: r.action,
    changes: r.changes ?? [],
    reason: r.reason,
    reasonText: r.reason_text,
  }));
}

/**
 * The event page. `acting` decides `can`, `noticeActor`, `audience` and `history`. The caller has already checked that
 * the event is on `teamId`'s path (admin) or lets this answer `410 gone` (coach, child).
 */
export async function eventDetail(
  tx: Tx,
  teamId: string,
  eventId: string,
  acting: Acting,
): Promise<EventDetail> {
  const rows = await readableEventRows(
    () => tx<DetailRow[]>`
    select ${tx.unsafe(E_COLUMNS("d"))}, d.within_day, d.team_archived, d.team_name, d.division_id, d.division_name,
           d.season_id, d.season_name, d.season_start::text as season_start, d.season_end::text as season_end,
           d.season_archived, d.org_id, d.org_name, d.my_name, d.my_role_label
      from app.team_event_detail(${eventId}::uuid) d`,
  );
  const d = rows[0];
  if (!d || d.team_id !== teamId) throw ApiProblem.of("gone");
  const event = toEvent(d);
  const open = !d.ended && !d.team_archived && !d.season_archived;
  const holdsPractices = acting.as === "coach" ? await holdsPracticesOn(tx, teamId) : false; // role-literal-ok: schedule actor path, not a role key
  let mine: boolean;
  if (acting.as === "org") mine = await canUse(tx, d.org_id, "schedules.manage");
  else mine = holdsPractices && d.kind === "practice"; // holdsPractices is false unless the actor is on the team path
  const cancelled = event.cancelled !== null;
  const can = {
    edit: mine && open && !cancelled,
    cancel: mine && open && !cancelled,
    delete: mine && open,
  };
  let audience: EventDetail["audience"] = null;
  if (can.cancel) {
    const a = await tx<{ player_count: number; coach_count: number }[]>`
      select player_count::int, coach_count::int from app.team_event_audience(${eventId}::uuid)`;
    if (a[0]) audience = { playerCount: a[0].player_count, coachCount: a[0].coach_count };
  }
  const noticeActor =
    acting.as === "coach" && holdsPractices && d.my_name !== null && d.my_role_label !== null // role-literal-ok: schedule actor path, not a role key
      ? { name: d.my_name, roleLabel: d.my_role_label }
      : null;
  return {
    event,
    org: { id: d.org_id, name: d.org_name },
    team: { id: teamId, name: d.team_name, archived: d.team_archived },
    division: { id: d.division_id, name: d.division_name },
    season: {
      id: d.season_id,
      name: d.season_name,
      startDate: d.season_start,
      endDate: d.season_end,
      archived: d.season_archived,
    },
    today: await orgToday(tx, d.org_id),
    withinDay: d.within_day,
    can,
    noticeActor,
    audience,
    history: acting.as === "org" ? await eventHistory(tx, d.org_id, eventId) : null,
  };
}

// --- the season's schedule -------------------------------------------------------------------------------------------------------------

/** Opaque keyset cursor: `at` is the row's `starts_at` as text with microseconds; it goes back as `::text::timestamptz`, because postgres.js would send a `::timestamptz` parameter through a JS Date and cut it to milliseconds. */
interface SeasonCursor {
  at: string;
  team: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encodeSeasonCursor(c: SeasonCursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

export function decodeSeasonCursor(raw: string | undefined): SeasonCursor | null {
  if (raw === undefined) return null;
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<SeasonCursor>;
    if (
      typeof v.at === "string" &&
      typeof v.team === "string" &&
      typeof v.id === "string" &&
      UUID.test(v.id) &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v.at)
    ) {
      return { at: v.at, team: v.team, id: v.id };
    }
  } catch {
    // falls through to the problem below
  }
  throw ApiProblem.of("validation_failed", { fields: { cursor: "invalid_cursor" } });
}

interface SeasonRow extends EventRow {
  team_name: string;
  division_id: string;
  division_name: string;
  at_key: string;
}

const SEASON_PAGE = SEASON_SCHEDULE_PAGE;

export async function seasonSchedule(
  tx: Tx,
  orgId: string,
  seasonId: string,
  q: { divisionId?: string; teamId?: string; past: boolean; cursor: SeasonCursor | null },
): Promise<SeasonSchedule> {
  const season = await seasonFacts(tx, orgId, seasonId);
  const division = q.divisionId ?? null;
  const team = q.teamId ?? null;
  const page = async (after: SeasonCursor | null, limit: number) =>
    tx<SeasonRow[]>`
      select ${tx.unsafe(E_COLUMNS("s"))}, s.team_name, s.division_id, s.division_name,
             to_char(s.starts_at at time zone 'UTC', ${MICROS_FORMAT}::text) as at_key
        from app.season_schedule(${orgId}::uuid, ${seasonId}::uuid, ${division}::uuid, ${team}::uuid,
               ${q.past}::boolean, ${after?.at ?? null}::text::timestamptz, ${after?.team ?? null}::text,
               ${after?.id ?? null}::uuid, ${limit}::int) s
       order by s.starts_at, lower(s.team_name), s.team_name collate "C", s.id`;
  const rows = await page(q.cursor, SEASON_PAGE);
  let nextCursor: string | null = null;
  const last = rows[rows.length - 1];
  if (last && rows.length >= SEASON_PAGE) {
    const key = { at: last.at_key, team: last.team_name, id: last.id };
    if ((await page(key, 1)).length > 0) nextCursor = encodeSeasonCursor(key);
  }
  const counts = await tx<{ to_come: number; cancelled_to_come: number; past: number }[]>`
    select to_come::int, cancelled_to_come::int, past::int
      from app.season_schedule_counts(${orgId}::uuid, ${seasonId}::uuid, ${division}::uuid, ${team}::uuid)`;
  const c = counts[0] ?? { to_come: 0, cancelled_to_come: 0, past: 0 };
  const divisions = await seasonDivisions(tx, orgId, seasonId);
  const teams = await tx<{ id: string; name: string; division_id: string; archived: boolean }[]>`
    select t.id, t.name, t.division_id, (t.archived_at is not null) as archived
      from app.team t
     where t.season_id = ${seasonId}::uuid and t.organization_id = ${orgId}::uuid
     order by lower(t.name), t.name collate "C", t.id`;
  return {
    org: { id: orgId, name: season.org_name },
    season: { id: season.id, name: season.name, archived: season.archived },
    today: await orgToday(tx, orgId),
    divisions: divisions.map((d) => ({
      id: d.id,
      name: d.name,
      teams: teams
        .filter((t) => t.division_id === d.id)
        .map((t) => ({ id: t.id, name: t.name, archived: t.archived })),
    })),
    counts: { toCome: c.to_come, cancelledToCome: c.cancelled_to_come, past: c.past },
    items: rows.map((r) => ({
      ...toEvent(r),
      team: { id: r.team_id, name: r.team_name },
      division: { id: r.division_id, name: r.division_name },
    })),
    nextCursor,
  };
}

export async function seasonScheduleSummary(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonScheduleSummary> {
  const rows = await tx<{ to_come: number; cancelled_to_come: number }[]>`
    select to_come::int, cancelled_to_come::int
      from app.season_schedule_counts(${orgId}::uuid, ${seasonId}::uuid, null::uuid, null::uuid)`;
  return { toCome: rows[0]?.to_come ?? 0, cancelledToCome: rows[0]?.cancelled_to_come ?? 0 };
}

// --- the guardian's Next boxes ---------------------------------------------------------------------------------------------------------

export async function childSchedules(tx: Tx, childId: string): Promise<ChildSchedulesResponse> {
  const rows = await tx<
    {
      registration_id: string;
      team_id: string;
      team_name: string;
      next: Record<string, unknown> | null;
      next_open: Record<string, unknown> | null;
      has_past: boolean;
    }[]
  >`
    select registration_id, team_id, team_name, next, next_open, has_past
      from app.my_child_schedules(${childId}::uuid)
     order by lower(team_name), team_name collate "C", team_id`;
  return {
    items: rows.map((r) => ({
      registrationId: r.registration_id,
      team: { id: r.team_id, name: r.team_name },
      next: eventFromJson(r.next),
      nextOpen: eventFromJson(r.next_open),
      hasPast: r.has_past,
    })),
  };
}
