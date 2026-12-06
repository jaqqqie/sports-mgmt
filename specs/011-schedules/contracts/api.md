# Contracts: 011, schedules

Every schema below is in `packages/contracts/src` unless a `@sm/domain` file is named. The Contracts+domain lane writes them first, verbatim; the other lanes consume them. Existing codes keep their meaning: 404 `not_found` (existence hidden, or permission not held), 403 `mfa_required`, 409 `edit_conflict`, 410 `gone`, 422 `validation_failed`.

## Endpoints

### Admin (under `/v1/admin/orgs/{orgId}/seasons/{seasonId}`; new file `apps/api/src/routes/schedules.ts`)

The gates run in this order:
1. `requirePermission(tx, orgId, 'schedules.read')` for GETs and `'schedules.manage'` for writes and the form reads (404 when not held, 403 `mfa_required`).
2. `requireSeasonInOrg` (410).
3. `requireTeamInSeason` (410) on team paths.

Commands are called with `p_as = 'org'`.

| Method and path | Body / query | Answers |
|---|---|---|
| `GET …/schedule/summary` | | `SeasonScheduleSummary` (the season page's card) |
| `GET …/schedule` | `SeasonScheduleQuery` | `SeasonSchedule` (one page) |
| `GET …/teams/{teamId}/schedule` | `?past=true` | `TeamSchedule` (`can` from `schedules.manage`) |
| `GET …/teams/{teamId}/event-form` | | `EventForm` (`schedules.manage`) |
| `POST …/teams/{teamId}/events/preview` | `PreviewPracticesRequest` | `PreviewPracticesResponse` (`schedules.manage`) |
| `POST …/teams/{teamId}/events` | `AddEventsRequest` | 201 `AddEventsResponse`; 200 when `replayed`; 409 `season_archived`, `team_archived`; 422 `fields` |
| `GET …/teams/{teamId}/events/{eventId}` | | `EventDetail` with `history` and `audience`; 410 when the event is gone |
| `PATCH …/teams/{teamId}/events/{eventId}` | `ChangeEventRequest` | `EventVersionResponse`; 409 `edit_conflict` (`withEventConflict`), `event_ended`, `event_cancelled`, `season_archived`, `team_archived`; 410; 422 |
| `POST …/teams/{teamId}/events/{eventId}/cancel` | `CancelEventRequest` | `EventVersionResponse`; same errors |
| `POST …/teams/{teamId}/events/{eventId}/delete` | `DeleteEventRequest` | 204; same errors except `event_cancelled` |
| `PATCH …/teams/{teamId}` (move), `POST …/teams/{teamId}/archive`, `POST …/teams/{teamId}/delete` (changed, 005) | | + 409 `team_has_events` with `error.eventCount` (after `team_has_players`) |
| `PATCH /v1/admin/orgs/{orgId}/seasons/{seasonId}` (changed, 004) | | + 409 `season_events_outside` with `error.eventCount` |

`{eventId}` must belong to `{teamId}`. The route reads `app.team_event_detail(eventId)` first and answers 410 when the event is missing or on another team.

### Coach (under `/v1/teams/{teamId}`; new file `apps/api/src/routes/team-schedule.ts`)

Commands are called with `p_as = 'coach'` and the team's org id. The route first checks the caller holds `own_team_schedules.read` on the team (`authz.my_team_ids_with`), then takes the org id from `app.team_schedule_header`; a coach can't read `app.team` under RLS (its policy needs `season_setup.read`). An ex-coach, or an org admin who isn't on the team, gets 404 (US4-7). (Corrected in stage 5: the first text said the org came from `app.team` under RLS.)

| Method and path | Gate (404 otherwise) | Answers |
|---|---|---|
| `GET …/schedule` (`?past=true`) | `app.team_schedule` (`own_team_schedules.read`) | `TeamSchedule`, `can.addGame = false`, `can.addPractice` = team in `my_team_ids_with('own_team_practices.manage')` |
| `GET …/events/{eventId}` | as above | `EventDetail`, `history: null`; `audience` only with `own_team_practices.manage`; `can` true only for a practice, for that holder |
| `GET …/event-form` | `own_team_practices.manage` | `EventForm` (`can.addGame = false`) |
| `POST …/events/preview` | same | `PreviewPracticesResponse` |
| `POST …/events` | same, practices only (`kind: "game"` → 404) | as admin |
| `PATCH …/events/{eventId}`, `POST …/events/{eventId}/cancel`, `POST …/events/{eventId}/delete` | same; a game → 404, checked in the command's step 1 right after the permission gate, before the version, archived and ended checks (so a stale version on a game is still 404) | as admin; a 409 conflict carries `changedBy: null` unless it was the caller (research R24) |

**Event gone (coach and guardian; fix round T096).** Once the team gate has passed, an event that is deleted, foreign or not readable on that team answers 410 `gone` (GET, and the coach's PATCH, cancel and delete before the command runs); missing and foreign ids answer the same. In the app, 410 `gone` on an event (page, Add/edit, cancel or delete) announces "This event was removed from the schedule." and shows the team schedule (`dismissTo`); 404 stays lost access.

### Guardian (new file `apps/api/src/routes/child-schedule.ts`)

| Method and path | Gate (404 otherwise) | Answers |
|---|---|---|
| `GET /v1/children/{childId}/schedules` | `app.my_child_schedules` (my active child) | `ChildSchedulesResponse` (the Next boxes) |
| `GET /v1/children/{childId}/teams/{teamId}/schedule` (`?past=true`) | child in `my_active_child_ids()` **and** the child has an active registration with `team_id = teamId` (read under RLS from `season_registration`), then `app.team_schedule` | `ChildTeamSchedule` |
| `GET /v1/children/{childId}/teams/{teamId}/events/{eventId}` | same | `EventDetail` with `history: null`, `audience: null` and every `can` false |

### Notices (changed, `apps/api/src/db/queries/notices.ts`)

- `GET /v1/notices`: `NoticesResponse.pinned` on the first page only (no `cursor`): `urgent and read_at is null`, newest first, `limit 20`. `items` leave out the pinned set (the current 20 newest unread urgent ids) on **every** page, not only the first, so an older pinned notice never shows again further down; an unread urgent notice beyond the 20 stays in `items` at its place by time (research R16; fix round T082/T086). The page's ids are chosen first and per-row columns, including `app.schedule_notice_target`, run on those rows only (T102).
- `NoticeItem.urgent` is always sent.
- `GET /v1/notices/{id}`: the same item shape.
- Targets (research R17) come from `app.schedule_notice_target(n.team_id, n.team_event_id)` for the eight schedule kinds. That branch comes **before** every other target branch.
  - Staff kinds: `team_event` when `coach_team and event_exists`; `team_schedule` when `coach_team`; else `none`.
  - Guardian kinds: `child_event` when `child_id` is not null and `event_exists`; `child_schedule` when `child_id` is not null; else `none`.
  - Added notices open the schedule, never the event (US5-4). Removed notices have `team_event_id` null, so they open the schedule.

### Consent (changed)

- `POST /v1/consent`: `RecordConsentRequest`'s staff variant accepts `push.staff_notices.v2`, `push.staff_notices.invite.v2` (plan gate Q2) and `push.staff_notices.invite_org.v1`.
- `app.record_consent_for` still accepts the v1 versions; only the API stops sending them.

### Push (changed)

- `app.dispatch_claim` returns `urgent`.
- `buildPushMessage({to, noticeId, title, kind, urgent})` adds `interruptionLevel: "time-sensitive"` when `urgent`.
- `ExpoPushSender` is unchanged (it passes the message through).

## New file `packages/contracts/src/api/schedules.ts` (exported from `api/index.ts`)

```ts
import { z } from "zod";
import { IsoDate, IsoDateTime, Uuid } from "./common.js";

export const SCHEDULE_REPEAT_MAX = 120; // per save (spec Edge Cases); configured, not measured
export const SEASON_SCHEDULE_PAGE = 200; // research R23; not measured
export const LOCATION_MAX = 120;
export const OPPONENT_MAX = 60;
export const NOTES_MAX = 500;
export const REASON_TEXT_MAX = 60;

/** 24-hour "HH:MM", org-local wall time (ADR 0013 amendment). */
export const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** ISO day of week: 1 = Monday … 7 = Sunday. */
export const Weekday = z.number().int().min(1).max(7);
export const EventKind = z.enum(["game", "practice"]);
export const HomeAway = z.enum(["home", "away"]);
export const CancelReason = z.enum(["weather", "lightning", "heat", "field_closed", "other"]);

/** The fields "Changed: was …" can name (research R9). */
export const ChangedWas = z.strictObject({
  date: IsoDate.optional(),
  startTime: TimeOfDay.optional(),
  endTime: TimeOfDay.optional(),
  arriveTime: TimeOfDay.nullable().optional(),
  location: z.string().optional(),
});

/**
 * One event, the same for every reader (FR-009, FR-010). strictObject: a key beyond these (who added it, timestamps) fails
 * the API's own test parse (SC-005).
 */
export const ScheduleEvent = z.strictObject({
  id: Uuid,
  /** Send back as expectedVersion. */
  version: z.number().int().min(1),
  kind: EventKind,
  date: IsoDate,
  startTime: TimeOfDay,
  endTime: TimeOfDay,
  arriveTime: TimeOfDay.nullable(),
  location: z.string(),
  opponent: z.string().nullable(),
  homeAway: HomeAway.nullable(),
  notes: z.string().nullable(),
  cancelled: z.strictObject({ reason: CancelReason, reasonText: z.string().nullable() }).nullable(),
  /** Values before the last date, time or place change; null when none, or once the event has ended. */
  changed: z.strictObject({ was: ChangedWas }).nullable(),
  /** Server clock, org zone (ADR 0013). */
  ended: z.boolean(),
});
export type ScheduleEvent = z.infer<typeof ScheduleEvent>;

export const ScheduleCounts = z.object({
  /** Not ended, not cancelled. "28 to come". */
  toCome: z.number().int().min(0),
  /** Of toCome, games. "· 9 games". */
  gamesToCome: z.number().int().min(0),
  cancelledToCome: z.number().int().min(0),
  /** Ended, cancelled included. "Show past (N)". */
  past: z.number().int().min(0),
});

export const TeamSchedule = z.object({
  org: z.object({ id: Uuid, name: z.string() }),
  team: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  division: z.object({ id: Uuid, name: z.string() }),
  season: z.object({ id: Uuid, name: z.string(), startDate: IsoDate, endDate: IsoDate, archived: z.boolean() }),
  /** app.org_today: the app's week labels ("This week"). */
  today: IsoDate,
  counts: ScheduleCounts,
  /** Not ended, by start time. The cards show the first three. */
  upcoming: z.array(ScheduleEvent),
  /**
   * With ?past=true: ended, newest first. Otherwise null. app.team_schedule returns ended and to come in one list,
   * oldest first; the API splits it into upcoming and this reversed list, which the page shows after the weeks
   * ("Show past (N)" at the end, newest first: spec US5-2).
   */
  past: z.array(ScheduleEvent).nullable(),
  /** Admin: schedules.manage && neither archived. Coach: addGame false; addPractice from own_team_practices.manage. */
  can: z.object({ addGame: z.boolean(), addPractice: z.boolean() }),
});
export type TeamSchedule = z.infer<typeof TeamSchedule>;
export const ChildTeamSchedule = TeamSchedule.extend({
  child: z.object({ id: Uuid, firstName: z.string() }),
});
export const TeamScheduleQuery = z.object({ past: z.enum(["true", "false"]).optional() });

export const HistoryField = z.enum([
  "date", "startTime", "endTime", "arriveTime", "location", "opponent", "homeAway", "notes",
]);
export const HistoryEntry = z.object({
  at: IsoDateTime,
  /** The org-local date of `at`, computed in SQL (ADR 0013); the phone formats it with dayLabel ("· Sep 2"). */
  on: IsoDate,
  actor: z.object({ name: z.string(), isMe: z.boolean() }),
  action: z.enum(["added", "changed", "cancelled"]),
  /** For "changed": this event's fields only. Values as stored strings ("10:00", "2027-09-11", "away"); null = empty. */
  changes: z.array(z.object({ field: HistoryField, from: z.string().nullable(), to: z.string().nullable() })),
  reason: CancelReason.nullable(),
  reasonText: z.string().nullable(),
});

export const EventDetail = z.object({
  event: ScheduleEvent,
  org: z.object({ id: Uuid, name: z.string() }),
  team: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  division: z.object({ id: Uuid, name: z.string() }),
  season: z.object({ id: Uuid, name: z.string(), startDate: IsoDate, endDate: IsoDate, archived: z.boolean() }),
  today: IsoDate,
  /** Starts within 24 h and hasn't ended: the cancel sheet's "Urgent" line (FR-015). */
  withinDay: z.boolean(),
  /** Each false when ended, archived, or not mine to change; edit and cancel also false when cancelled; delete stays true when cancelled. */
  can: z.object({ edit: z.boolean(), cancel: z.boolean(), delete: z.boolean() }),
  /**
   * Set when the caller would act as coach (Teams paths, with own_team_practices.manage on this team); null otherwise.
   * The cancel sheet's notice preview names them: "Coach Luis Ortega cancelled …".
   */
  noticeActor: z.object({ name: z.string(), roleLabel: z.string() }).nullable(),
  /** Only for a caller who may cancel it: the cancel sheet's "the families of 5 players and 2 coaches" (caller excluded). */
  audience: z.object({ playerCount: z.number().int().min(0), coachCount: z.number().int().min(0) }).nullable(),
  /** schedules.read only; null for coaches and guardians (FR-009, FR-010). Oldest first. */
  history: z.array(HistoryEntry).nullable(),
});
export type EventDetail = z.infer<typeof EventDetail>;

export const EventForm = z.object({
  org: z.object({ id: Uuid, name: z.string() }),
  team: z.object({ id: Uuid, name: z.string() }),
  season: z.object({ id: Uuid, name: z.string(), startDate: IsoDate, endDate: IsoDate }),
  today: IsoDate,
  /** Up to five, most used first (FR-004; app.schedule_locations). */
  locations: z.array(z.string()).max(5),
  can: z.object({ addGame: z.boolean(), addPractice: z.boolean() }),
});

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const RepeatRule = z.object({
  firstDate: IsoDate,
  untilDate: IsoDate,
  weekdays: z.array(Weekday).min(1).max(7)
    .refine((xs) => new Set(xs).size === xs.length, "duplicate weekday"),
});
export const PreviewPracticesRequest = RepeatRule;
export const PreviewIssue = z.enum([
  "before_season_start", "after_season_end", "before_first", "no_dates", "too_many", "past",
]);
export const PreviewPracticesResponse = z.object({
  /** "20 practices": app.practice_dates, the same function the add uses (FR-017). */
  count: z.number().int().min(0),
  firstDate: IsoDate.nullable(),
  lastDate: IsoDate.nullable(),
  issue: PreviewIssue.nullable(),
});

export const AddEventsRequest = z
  .object({
    /** Made when the form opens; reused on retry (ADR 0014). A single add's event id. */
    addId: Uuid,
    kind: EventKind,
    /** Single add only. */
    date: IsoDate.optional(),
    startTime: TimeOfDay,
    endTime: TimeOfDay,
    arriveTime: TimeOfDay.nullable(),
    location: trimmed(LOCATION_MAX),
    opponent: trimmed(OPPONENT_MAX).optional(),
    homeAway: HomeAway.optional(),
    notes: trimmed(NOTES_MAX).nullable(),
    /** Practices only; null for a single add. */
    repeat: RepeatRule.nullable(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.repeat && v.kind !== "practice") issue("repeat", "practice_only");
    if (v.repeat && v.date !== undefined) issue("date", "not_allowed");
    if (!v.repeat && v.date === undefined) issue("date", "required");
    if (v.kind === "game" && v.opponent === undefined) issue("opponent", "required");
    if (v.kind === "game" && v.homeAway === undefined) issue("homeAway", "required");
    if (v.kind === "practice" && (v.opponent !== undefined || v.homeAway !== undefined)) issue("opponent", "not_allowed");
  });
export const AddEventsResponse = z.object({
  /** For the announcement ("Added a game on Sat, Sep 11." / "Added 20 practices."). */
  added: z.object({ kind: EventKind, count: z.number().int().min(1), firstDate: IsoDate, lastDate: IsoDate }),
  replayed: z.boolean(),
  eventIds: z.array(Uuid).min(1),
});

export const EventPatch = z
  .object({
    date: IsoDate,
    startTime: TimeOfDay,
    endTime: TimeOfDay,
    arriveTime: TimeOfDay.nullable(),
    location: trimmed(LOCATION_MAX),
    opponent: trimmed(OPPONENT_MAX),
    homeAway: HomeAway,
    notes: trimmed(NOTES_MAX).nullable(),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "empty patch");
export const ChangeEventRequest = z.object({ expectedVersion: z.number().int().min(1), patch: EventPatch });
export const CancelEventRequest = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: CancelReason,
    reasonText: trimmed(REASON_TEXT_MAX).nullable(),
  })
  .refine((v) => (v.reason === "other") === (v.reasonText !== null), { path: ["reasonText"], message: "required_for_other" });
export const DeleteEventRequest = z.object({ expectedVersion: z.number().int().min(1) });
export const EventVersionResponse = z.object({ version: z.number().int().min(1) });

export const SeasonScheduleRow = z.strictObject({
  ...ScheduleEvent.shape,
  team: z.object({ id: Uuid, name: z.string() }),
  division: z.object({ id: Uuid, name: z.string() }),
});
export const SeasonScheduleQuery = z.object({
  divisionId: Uuid.optional(),
  teamId: Uuid.optional(),
  past: z.enum(["true", "false"]).optional(),
  cursor: z.string().optional(),
});
export const SeasonSchedule = z.object({
  org: z.object({ id: Uuid, name: z.string() }),
  season: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  today: IsoDate,
  /** For the filters; the same SQL order as the rows (lower(name), then the raw name; not re-sorted on the phone); archived teams included. */
  divisions: z.array(z.object({
    id: Uuid,
    name: z.string(),
    teams: z.array(z.object({ id: Uuid, name: z.string(), archived: z.boolean() })),
  })),
  /** Follow the filters (US2-3): app.season_schedule_counts. */
  counts: z.object({ toCome: z.number().int().min(0), cancelledToCome: z.number().int().min(0), past: z.number().int().min(0) }),
  /**
   * By start, then team name (lower(name), then the raw name), then id. Default: to come only. past=true: ended and to come
   * in one chronological list, oldest first (spec US2-3 "adds events that have ended"). The counts stay to-come counts.
   */
  items: z.array(SeasonScheduleRow),
  nextCursor: z.string().nullable(),
});
export const SeasonScheduleSummary = z.object({
  toCome: z.number().int().min(0),
  cancelledToCome: z.number().int().min(0),
});

export const ChildSchedulesResponse = z.object({
  items: z.array(z.object({
    registrationId: Uuid,
    team: z.object({ id: Uuid, name: z.string() }),
    /** The next event that hasn't ended, cancelled or not. */
    next: ScheduleEvent.nullable(),
    /** When next is cancelled: the next one that isn't. */
    nextOpen: ScheduleEvent.nullable(),
    /** "See schedule" is still offered with nothing to come when true. */
    hasPast: z.boolean(),
  })),
});

export const AdminTeamParams = z.object({ orgId: Uuid, seasonId: Uuid, teamId: Uuid });
export const AdminEventParams = AdminTeamParams.extend({ eventId: Uuid });
export const CoachEventParams = z.object({ teamId: Uuid, eventId: Uuid });
export const ChildTeamParams = z.object({ childId: Uuid, teamId: Uuid });
export const ChildEventParams = ChildTeamParams.extend({ eventId: Uuid });
```

## Changed schemas

| Schema (file) | Change |
|---|---|
| `PERMISSION_KEYS` (`api/staff.ts`) | append `schedules.read`, `schedules.manage`, `own_team_schedules.read`, `own_team_practices.manage` (pinned to `app.permission_key` order) |
| `RoleDefinition` (`api/staff.ts`) | **unchanged**: `permissions` lists role-wide permissions; no screen reads position permissions (data-model §7) |
| `NOTICE_KINDS` (`api/notices.ts`) | append `schedule_event_added`, `schedule_event_changed`, `schedule_event_cancelled`, `schedule_event_removed`, `staff_schedule_event_added`, `staff_schedule_event_changed`, `staff_schedule_event_cancelled`, `staff_schedule_event_removed` |
| `NoticeParams` (`api/notices.ts`) | + `actorRoleLabel: z.string().optional()`, `eventKind: EventKind.optional()`, `eventDate: IsoDate.optional()`, `startTime: TimeOfDay.optional()`, `opponent: z.string().optional()`, `eventCount: z.number().int().min(1).optional()`, `cancelReason: CancelReason.optional()`, `cancelReasonText: z.string().optional()`, `changes: z.strictObject({ fields: z.array(z.enum(["date","startTime","endTime","arriveTime","location","opponent","homeAway"])).min(1), was: z.record(z.string(), z.string().nullable()), now: z.record(z.string(), z.string().nullable()) }).optional()`, `childFirstNames: z.array(z.string()).min(1).optional()` |
| `NoticeTarget` (`api/notices.ts`) | + `{type: "team_event", teamId, eventId}`, `{type: "team_schedule", teamId}`, `{type: "child_event", childId, teamId, eventId}`, `{type: "child_schedule", childId, teamId}` |
| `NoticeItem` (`api/notices.ts`) | + `urgent: z.boolean().optional()` (the API always sends it; absent reads as false, so existing fixtures stay valid) |
| `NoticesResponse` (`api/notices.ts`) | + `pinned: z.array(NoticeItem).max(PINNED_NOTICES_MAX).optional()` (first page only); `export const PINNED_NOTICES_MAX = 20` |
| `ORG_AUDIT_ACTIONS` (`api/admin.ts`) | append `team_event.added`, `team_event.changed`, `team_event.cancelled`, `team_event.deleted` |
| `OrgActivityItem` (`api/admin.ts`) | + `schedule: z.object({ teamName: z.string(), eventKind: EventKind, eventCount: z.number().int().min(1), eventDate: IsoDate, reason: CancelReason.nullable(), reasonText: z.string().nullable() }).optional()` (sent on `team_event.*` only; `eventDate` = the first added, or the event's date before the change) |
| `SM_CODES`, `SM_MAPPING` (`errors.ts`) | + `SM047 team_has_events` 409, `SM048 season_events_outside` 409, `SM049 event_ended` 409, `SM050 event_cancelled` 409 |
| `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE` (`errors.ts`) | + the four codes (409) |
| `ApiErrorSchema.error` (`errors.ts`) | + `eventCount: z.number().int().min(1).optional()` |
| `STAFF_PUSH_BODIES` (`push.ts`) | + `staff_schedule_event_added: "A team event was added. Open the app to see it."`, `staff_schedule_event_changed: "A team event was changed. Open the app to see it."`, `staff_schedule_event_cancelled: "A team event was cancelled. Open the app to see it."`, `staff_schedule_event_removed: "A team event was removed. Open the app to see it."` (`PUSH_BODIES` follows) |
| `PushMessage` (`push.ts`) | + `interruptionLevel: z.literal("time-sensitive").optional()` (still strict) |
| `push-registrations.ts` | `STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v2"`; `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v2"` (plan gate Q2); `STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION` unchanged; new `SCHEDULE_PUSH_WORDINGS = ["push.staff_notices.v2", "push.staff_notices.invite.v2"] as const` (the versions that cover schedule pushes; the same list as `app.notice_wordings`) |
| `ERROR_MESSAGES`, `MappedError`, `mapDbError` (`apps/api/src/db/errors.ts`) | messages: `team_has_events: "Cancel or delete this team's events to come first."`, `season_events_outside: "Some events fall outside these dates."`, `event_ended: "This event has ended."`, `event_cancelled: "This event was cancelled."`; `MappedError.error.eventCount`; `SM047`/`SM048` detail → `eventCount`; `SM009` with a detail matching `^(kind\|date\|startTime\|endTime\|arriveTime\|location\|opponent\|homeAway\|notes\|firstDate\|untilDate\|weekdays\|reason\|reasonText):([a-z_]+)(?::([0-9]+))?$` → 422 `fields: { <field>: <reason> }`, plus `eventCount` when the third part is present (`untilDate:too_many:136`); `SM023 teamId` already maps to 410 |

### Errors

| SQLSTATE | API code | HTTP | Extra | Raised by |
|---|---|---|---|---|
| `SM047` | `team_has_events` | 409 | `eventCount` | `update_team` (move), `archive_team` (non-cancelled to come), `delete_team` (any) |
| `SM048` | `season_events_outside` | 409 | `eventCount` | `update_season` |
| `SM049` | `event_ended` | 409 | | change, cancel, delete |
| `SM050` | `event_cancelled` | 409 | | change, cancel |
| `SM022` (detail = event id) | `edit_conflict` | 409 | `conflict: {changedBy, changedAt}` from `withEventConflict` | change, cancel, delete |
| `SM023` | `gone` | 410 | | event or team gone |
| `SM009 field:reason` | `validation_failed` | 422 | `fields`, `eventCount` | add, change, cancel, preview |
| `SM001` | `not_found` | 404 | | assistant, other team, head coach on a game (before `SM022`, `SM026`, `SM030`, `SM049`, `SM050`), no permission |

`withEventConflict(deps, c, {eventId}, fn)` (new, `apps/api/src/routes/withConflict.ts`):
- on `SM022` it reads, in a second transaction, `app.team_event_last_change(eventId)` (data-model §3.4). It is gated on `can_read_team_schedule` and returns `changed_at`, `is_me`, and `changed_by_name` (null unless the caller holds `schedules.read` in the org or is the one who changed it).
- It answers `edit_conflict` with `{changedBy: name ? {name, isMe} : null, changedAt}` and no `current`; the app refetches the event (US3-8).
- No row means 410 `gone`.

## The path of each new key to the screen (feature skill stage 2 step 5)

- **`TeamSchedule.*`** (admin, coach, guardian):
  - Server: `app.team_schedule` + `app.team_schedule_counts`, plus `app.team_schedule_header` (names and archived flags, one definer read for every reader, since guardians can't read `team` rows) and `app.org_today` → `apps/api/src/db/queries/schedules.ts` `teamSchedule(tx, teamId, {past, can})` → `TeamSchedule`.
  - Admin: `features/schedules/useTeamSchedule.ts` (key `["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "schedule", {past}]`) → `ScheduleCard.tsx` on `features/staff/TeamPage.tsx`, and `TeamSchedulePage.tsx` (route `…/teams/[teamId]/schedule`).
  - Coach: key `["teams", teamId, "schedule", {past}]` → `ScheduleCard` on `features/coach/CoachTeamPage.tsx`, and `TeamSchedulePage` (route `(tabs)/teams/[teamId]/schedule`).
  - Guardian: `ChildTeamSchedule`, key `["children", childId, "schedules", "team", teamId, "schedule", {past}]` → `TeamSchedulePage` (route `(tabs)/kids/[childId]/teams/[teamId]/schedule`).
  - Counts: `counts.toCome` and `counts.gamesToCome` are shown as sent (FR-017). The app never counts `upcoming`.
  - Fakes: `apps/mobile/test/fake-api/schedules.ts` (new; the tester writes it in stage 4, the Mobile-A lane owns it afterwards).
- **`ScheduleEvent.changed` / `ended` / `cancelled`**: `app.team_event_rows` (one SQL source) → every read → `ScheduleEvent` → `@sm/domain` `changedText`, `eventLine` → `EventRow.tsx` (struck through and "Cancelled · <reason>", "Changed: was …").
- **`EventDetail`**:
  - Server: `app.team_event_detail` (+ `app.team_event_audience` when the caller may cancel, + `app.team_event_history` for `schedules.read`) and the `can` flags.
  - The API computes `can`: `schedules.manage` (admin path) or `own_team_practices.manage` with a practice (coach path), and not archived, ended or cancelled (edit/cancel); delete is the same but allowed when cancelled.
  - `noticeActor`: on coach paths only, when the caller holds `own_team_practices.manage` on the team, from `app.team_event_detail`'s `my_name` and `my_role_label`; null on admin and guardian paths. `season.startDate` / `season.endDate` from `season_start` / `season_end`.
  - `history[].on`: `app.team_event_history`'s `on_date` (org-local) → `historyLine` with `dayLabel`.
  - Path: `schedules.ts` `eventDetail` → `EventPage.tsx` (three routes) → `HistoryCard.tsx`, `CancelSheet.tsx` (`audience`, `withinDay`, `noticeActor` for the preview), delete `ConfirmDialog`.
  - Keys: admin `["admin", "orgs", orgId, "seasons", seasonId, "team", teamId, "event", eventId]`; coach `["teams", teamId, "event", eventId]`; guardian `["children", childId, "schedules", "team", teamId, "event", eventId]`. Guardian keys sit under `queryKeys.child(childId)` so `handleChildGone` and `LeaveAction` drop them; writes invalidate them by predicate (`key[0] === "children" && key[2] === "schedules"`, `isChildScheduleKey`). The guardian event page reads the child's first name for its lost-access sentence from the query cache (no fetch, no contract field). (Fix round T098.)
  - After a saved edit, cancel or delete, the app invalidates the event, team schedule, season schedule, summary and `["child"]` keys.
- **`EventForm.locations`**: `app.schedule_locations` → `eventForm` → `AddEventPage.tsx` → `LocationField.tsx` (chips).
- **`PreviewPracticesResponse`**: `app.preview_practices` → route → `scheduleApi.preview` (debounced 300 ms, `useQuery` keyed on the rule) → `RepeatFields.tsx` ("20 practices", the summary line, the issue sentence, and the Save label "Add 20 practices").
- **`AddEventsResponse.added`**: `app.add_team_events` rows → route (kind and count from the rows) → `AddEventPage` → `announce(addedSentence(added))` → `router.back()`; the app invalidates the team schedule, the season schedule, the summary and child schedules.
- **`SeasonSchedule`**: `app.season_schedule` + `app.season_schedule_counts` + divisions and teams (RLS, `season_setup.read`, implied by `schedules.read`, rule 5) → `seasonSchedule` (cursor = base64url of `{at, team, id}`) → `useInfiniteQuery` key `["admin", "orgs", orgId, "seasons", seasonId, "schedule", {divisionId, teamId, past}]` → `SeasonSchedulePage.tsx`.
- **`SeasonScheduleSummary`**: `app.season_schedule_counts(org, season, null, null)` → key `["admin", "orgs", orgId, "seasons", seasonId, "schedule-summary"]` → `features/schedules/SeasonScheduleCard.tsx` on `features/seasons/SeasonPage.tsx`. A 404 (no `schedules.read`, e.g. a registrar) hides the card (spec Edge Cases).
- **`ChildSchedulesResponse`**: `app.my_child_schedules` → `childSchedules` → key `["children", childId, "schedules"]` → `NextBox.tsx` in `features/registration/SeasonsCard.tsx`, matched by `registrationId`.
- **`error.eventCount`**: `SM047`/`SM048` detail → `mapDbError` → `MappedError.error.eventCount` → `ApiErrorSchema` → `apps/mobile/src/api/client.ts` (`ApiError.eventCount`, read beside `playerCount`) → `features/teams/TeamHasEventsDialog.tsx` (used by `TeamForm.tsx`, after 010's `TeamHasPlayersDialog` when both apply) and `features/seasons/SeasonEventsOutsideDialog.tsx` (used by `EditSeason.tsx`). Unit: `apps/api/test/unit/db-errors.test.ts`.
- **`fields` from `SM009 field:reason`**: `mapDbError` → `ApiErrorSchema.error.fields` (existing) → `AddEventPage` puts each next to its field (US1-6); `eventCount` with `untilDate: "too_many"`.
- **Notice params, urgent, team, event**:
  - Server: `app.notify_schedule` (whitelist) → `app.notice` (`params`, `urgent`, `team_id`, `team_event_id`) → `notices.ts` (`urgent`, `pinned`, targets via `app.schedule_notice_target`) → `NoticeItem` / `NoticesResponse`.
  - Text: `features/notices/noticeText.ts` `noticeSentence` (eight cases, through `@sm/domain` `scheduleNoticeSentence`).
  - Activity: `app/(tabs)/activity/index.tsx` (pinned section first; "Urgent" label; guardian subtitle `childFirstNames · time`) and `activity/[noticeId].tsx`.
  - Opening: `features/notices/openNotice.ts` (four new targets → routes below).
  - Fakes: `apps/mobile/test/fake-api/notices.ts`, `test/fixtures.ts`.
- **Push `urgent`**: `app.dispatch_claim.urgent` → `apps/api/src/push/dispatcher.ts` (claim row type + `urgent`) → `buildPushMessage` → `PushMessage.interruptionLevel` → `ExpoPushSender`. Unit: `apps/api/test/unit/push-message.test.ts` (iterates `NOTICE_KINDS`; urgent and not).
- **Org activity `schedule`**: `audit.entry` (`activity.read`) → `apps/api/src/db/queries/admin.ts` (new `scheduleParts`; drop `team_event.*` unless `permissionsIn` has `schedules.read`) → `OrgActivityItem.schedule` → `@sm/domain` `orgActivitySentence` (four cases) → `features/admin/ActivityCard.tsx`, `admin/[orgId]/activity.tsx`. Fakes: `fake-api/admin.ts`, `test/admin-fixtures.ts`.
- **Consent v2**: `TeamsGate.tsx` reads `ADULT_KEYS.staffPushPromptVersion` and asks unless it's in `SCHEDULE_PUSH_WORDINGS` → `StaffNotificationsPrompt` (variant `teams` → v2; `invite` → invite.v2) → `push/registration.ts` `recordStaffNoticesConsent` → `POST /v1/consent` → `app.record_consent_for` → `consent_event.wording_version` → `dispatch_claim` (`app.notice_wordings`). The Account switch records v2.
- **Permission keys**: `app.permission_key` → `PERMISSION_KEYS` → `OrgDetail.permissions`. Screens read the `can` flags, never a role key or a position. `apps/mobile/test/no-role-keys.test.ts` is unchanged.

## Routes (mobile; owned by the Mobile-A lane; Mobile-B's `openNotice` uses these paths verbatim)

| Route | Presentation | Screen |
|---|---|---|
| `(tabs)/admin/[orgId]/seasons/[seasonId]/schedule` | push | `SeasonSchedulePage` |
| `(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/schedule` | push | `TeamSchedulePage` (admin) |
| `…/teams/[teamId]/add-event` | `fullScreenModal` (declared in `admin/_layout.tsx`) | `AddEventPage` (Game/Practice) |
| `…/teams/[teamId]/events/[eventId]/index` | push | `EventPage` (admin) |
| `…/teams/[teamId]/events/[eventId]/edit` | `fullScreenModal` (declared) | `AddEventPage` in edit mode |
| `(tabs)/teams/[teamId]/index` (moved from `[teamId].tsx`; `teams/_layout.tsx` names `[teamId]/index`) | push | `CoachTeamPage` |
| `(tabs)/teams/[teamId]/schedule` | push | `TeamSchedulePage` (coach) |
| `(tabs)/teams/[teamId]/add-practice` | `fullScreenModal` (declared in `teams/_layout.tsx`) | `AddEventPage` (practice only) |
| `(tabs)/teams/[teamId]/events/[eventId]/index` | push | `EventPage` (coach) |
| `(tabs)/teams/[teamId]/events/[eventId]/edit` | `fullScreenModal` (declared) | `AddEventPage` edit |
| `(tabs)/kids/[childId]/teams/[teamId]/schedule` | push | `TeamSchedulePage` (guardian) |
| `(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]` | push | `EventPage` (guardian, read-only) |

`openNotice` targets:
- `team_event` → `/(tabs)/teams/[teamId]/events/[eventId]`; `team_schedule` → `/(tabs)/teams/[teamId]/schedule`;
- `child_event` → `/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]`; `child_schedule` → `/(tabs)/kids/[childId]/teams/[teamId]/schedule`;
- each calls `markOpenedFromActivity(teamId)` first, so Back returns to Activity at its scroll (`useOriginBack`, 001);
- the event page and the team schedule (all three variants) call `useOriginBack(teamId)`, which reads that mark.

## Exact-object assertions to update (stage 3 greps them; listed so lanes can claim them)

- `NoticesResponse` / `NoticeItem` whole objects: API `staff-notices.test.ts`, `registrations-notices.test.ts`, `rosters-notices.test.ts`, `sc005-events.test.ts`, `sc006-admin-events.test.ts`, `admin-consent.test.ts`; mobile `activity.test.tsx`, `notice-detail.test.tsx`, `fake-api/notices.ts`, `test/fixtures.ts`. `urgent` and `pinned` are optional in the schema, but the API now **sends** them, so a `toEqual` on a response body fails (API lane).
- `PERMISSION_KEYS` and role pins (grep `"own_team_rosters.read"`, the current last entry): `packages/contracts/test`, API `role-as-data.test.ts`, `staff-invite.test.ts`, `office-*.test.ts`; mobile `staff-invite-step*`, `office-support.ts`.
- The coach role description (research F14): `024_role_invariants.sql:83`, API `staff-invite.test.ts:87`, mobile `office-support.ts:106`, `staff-invite-step2.test.tsx:59`, `staff-invite-step1.test.tsx:49,146`, `staff-page.test.tsx:89`.
- `PushMessage` / `PUSH_BODIES`: `packages/contracts/test/push.test.ts`, API `push-message.test.ts`, `staff-notices.test.ts`, `office-staff-invite.test.ts`, `office-staff-remove.test.ts`.
- Consent wording versions: mobile `teams-notifications-prompt.test.tsx`, `account*.test.tsx`, `admin-accept-invite`/`office-invite-accept`; API `staff-notices.test.ts`, `office-staff-remove.test.ts`.
- `ORG_AUDIT_ACTIONS` list pins: `packages/contracts/test`, mobile `admin-activity.test.tsx`.
- `apps/mobile/test/screens/app-config.test.ts` (entitlements per variant).
- `coach-team.test.tsx`, `my-teams.test.tsx`, the stack-sim tests: the route move `[teamId].tsx` → `[teamId]/index.tsx` (path strings unchanged; file path changes).

## Wording (app)

Formatting lives in `@sm/domain` `schedule.ts` (new, pure, no `Intl`): `dayLabel("2027-09-07")` = "Tue, Sep 7"; `dayLabelLong` = "Sat, Sep 11, 2027"; `timeLabel("18:00")` = "6:00 PM"; `timeRange("18:00","19:30")` = "6:00–7:30 PM" (one meridiem when both share it, else "11:30 AM–1:00 PM"); `eventTitle` = "Game vs Helotes Hawks" / "Practice"; `eventLine` = "Practice · 6:00–7:30 PM" / "Game vs Helotes Hawks · 9:00 AM"; `reasonLabel` = "Weather", "Lightning", "Heat", "Field closed", or the typed text; `weekGroups(events, today)`; `changedText`; `scheduleNoticeSentence`; `historyLine`. Screen strings live in `apps/mobile/src/features/schedules/wording.ts`.

| Where | Text |
|---|---|
| Schedule card (admin team page) | heading `Schedule`; counts `<n> to come · <g> games` (`1 game`; `· <g> games` omitted at 0); rows: `Tue, Sep 7`, `<eventLine>`, `<location>`; cancelled: struck through + `Cancelled · <Reason>`; buttons `Add event`, `See full schedule`; empty `Nothing on the schedule yet`. Read-only (archived): no Add event |
| Schedule card (coach) | as above, with `Add practice` and `Games are set by <org>.` (head: `can.addPractice`), or `<org> sets the schedule.` |
| Add event | title `Add event` (admin) / `Add practice` (coach); header `<team> · <season>`; segments `Game`, `Practice`; labels `Date`, `Start`, `End`, `Arrive by (optional)`, `Opponent`, `Home`, `Away`, `Location`, `Notes (optional)`; switch `Repeats every week`; days `Mon` … `Sun`; `First date`, `Until`; preview `<n> practices` + `<Tuesdays and Thursdays>, <Sep 7> – <Nov 11>, <6:00–7:30 PM>` (the dates are the server's first and last); top bar `Cancel`, `Save` or `Add <n> practices` |
| Add event errors | `End must be after the start.`; `Arrive by must be at or before the start.`; `Pick a date in <season> (<Aug 3> – <Nov 14, 2027>).`; `<season> starts <Aug 3, 2027>. Pick a first date on or after it.`; `<season> ends <Nov 14, 2027>. Pick an until date on or before it.`; `Pick an until date after the first date.`; `Pick at least one day.`; `None of those days fall between these dates.`; `That makes <n> practices. Pick fewer days or an earlier until date.`; `That time doesn't exist on <Sun, Mar 14> because the clocks change. Pick another time.`; `Pick a date that hasn't passed.`; `Enter a location.`; `Enter the opponent.`; `Pick Home or Away.` |
| After Add (announced, then Back) | single: `Added a game on Sat, Sep 11.` / `Added a practice on Tue, Sep 14.`; repeat: `Added <n> practices.` |
| Edit event | title `Edit event`; no Game/Practice, no repeat; after Save the event page announces `Saved.` |
| Event page | title `<eventTitle>`; `<team> · <season>`; `<Sat, Sep 11, 2027> · <timeRange>`; `Arrive by <8:15 AM>`; `Home` / `Away`; location; notes; `Cancelled · <Reason>`; `<changedText>`; buttons `Edit event`, `Cancel event`, `Delete` |
| History card (admin) | heading `History`; `<Name> added it · <Aug 30>`; `<Name> changed the start from 10:00 AM to 9:00 AM · <Sep 2>` (fields: `the date`, `the start`, `the end`, `Arrive by`, `the location`, `the opponent`, `Home or Away`, `the notes`; several joined with `, ` and `and`; notes as `changed the notes`); `<Name> cancelled it: <reason> · <Sep 9>`; `You` for my own |
| Cancel sheet | `Cancel <Thursday>'s <practice>?` (weekday of the event); the event line under it; reasons `Weather`, `Lightning`, `Heat`, `Field closed`, `Other` + field `Reason` (up to 60); `This notice goes to the families of <5 players> and <2 coaches>:` (`1 player`, `1 coach`; no coaches: `This notice goes to the families of <5 players>:`; no players: `This notice goes to <2 coaches>:`; both 0: `No one is told: the team has no players or coaches.`); the notice sentence as guardians will read it; `Urgent: it's within 24 hours` when `withinDay`; buttons `Cancel <practice> and tell families`, `Keep it`. After: `Cancelled. Families have been told.` |
| Delete confirm | `Delete this <practice>?` / `Use this for an event added by mistake. Families will be told it's off the schedule.` (an already-cancelled event: `It's already cancelled, so no one will be told.`) / `Delete`, `Cancel`. After: the opener announces `Deleted.` |
| Season page card | heading `Schedule`; `<n> events to come · <m> cancelled` (`1 event`; `· … cancelled` omitted at 0); `See schedule`; empty `Nothing on the schedule yet` |
| Season schedule | title `<season> schedule`; counts line as the card, following the filters; filters `All divisions` + each, `All <n> teams` + each of the division, `Show past`; day headings `Tue, Sep 7`; row `<team>`, `<eventLine>`, `<location> · Home` / `· Away`, `Cancelled · <Reason>` or `Changed`; empty `Nothing on the schedule yet` |
| Team schedule | title `<team>`; header guardian `<child> · <org> · <season>`, coach and admin `<org> · <season>`; weeks `This week · Sep 6 – 12`, `Next week · Sep 13 – 19`, `Week of Sep 20`; rows: day, line, location, `Cancelled · <Reason>`, `<changedText>`; `Show past (<n>)` (newest first) |
| `changedText` | `Changed: was <values>`: the date as `Sat, Sep 11`; the time as the line shows it (game: start; practice: range, built from the old start and end with the current ones filled in); a game with only `endTime` changed: `Changed: was ends <7:30 PM>` (the line shows only the start, so the old end is named); `arrive by <8:15 AM>` (`no Arrive by time` when it was empty); the location; joined with `, ` |
| Next box (child page) | heading `Next`; `<eventLine with day>` = `Practice · Tue, Sep 7 · 6:00–7:30 PM`, then location; cancelled: struck + `Cancelled · <Reason>`, then `nextOpen` the same way; `See schedule`; empty `Nothing on the schedule yet.` (See schedule only when `hasPast`) |
| Team has events | move/archive: `<team> has <n> events to come. Cancel or delete them first, then try again.` (`1 event`); delete: `<team> has events on its schedule. Archive it instead.`; `OK` |
| Season events outside | `<n> events fall outside <Aug 3> – <Nov 7, 2027>. Move or delete them first.` (`1 event falls`); `OK` |
| Event ended / cancelled (409) | `This event has ended, so it can't be changed.` / `This event was cancelled, so it can't be changed.` (the page refetches) |
| Lost access | coach: 006's `You're no longer a coach of <team>.`; guardian: `<child> is no longer on <team>.` (names from the last good load); both then go to the stack's root |
| Conflict | 009's `ConflictBanner`: `<Who> changed this <when>. Here's what's saved now.` (no name for a coach unless it was them) |
| Notices (`scheduleNoticeSentence`); `<who>` = `<actorRoleLabel> <actorName>` when present, else `<orgName>` | added 1: `<who> added a game to <team>'s schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks.` / `… a practice … : Tue, Sep 14, 6:00 PM.`; added n: `<who> added <n> practices to <team>'s schedule.`; changed: `<who> changed <team>'s game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).` (each field `now X (was Y)`, joined with `; `: date `now Sat, Sep 18 (was Sat, Sep 11)`, start `now 11:00 AM (was 10:00 AM)`, end `now ends 8:00 PM (was 7:30 PM)`, arrive `now arrive by 8:30 AM (was 8:15 AM)` / `(was none)`, location `now at <loc> (was <loc>)`, opponent `now vs <opp> (was <opp>)`, home/away `now away (was home)`); cancelled: `<who> cancelled <team>'s practice on Thu, Sep 9 (6:00 PM): lightning.` (reason lower case; Other as typed); removed: `<who> removed <team>'s practice on Tue, Sep 14 (6:00 PM) from the schedule.` |
| Activity row | `Urgent` label (visible and in the accessibility label: `Urgent. Unread. <sentence>, <time>`); pinned rows first under no extra heading; guardian schedule notices: subtitle `<Leo> · <4:52 PM>` (`Leo and Mia`) |
| Org activity | `<actor> added a game to <team>'s schedule`; `<actor> added <n> practices to <team>'s schedule`; `<actor> changed <team>'s game on Sat, Sep 11`; `<actor> cancelled <team>'s practice on Thu, Sep 9: lightning`; `<actor> deleted <team>'s practice on Tue, Sep 14` |
| Teams-tab ask (v2, confirmed at the spec gate) | `TEAMS_PROMPT.body`: `We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, and when your team's schedule changes. Alerts never include names or team names. You can turn them off in Account.` (title and buttons unchanged) |
| Invite ask (invite.v2; plan gate Q2) | `INVITE_ALERTS_PROMPT.body`: `We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, and when your team's schedule changes. Alerts never include names or team names. You can turn them off in Account.` |
| Account (plan gate Q2) | `ACCOUNT.staffNoticesHint`: `Alerts when an admin adds you to a team, changes your position or removes you, and when your team's schedule changes. They never include names.` |
| Coach push bodies | `A team event was added.` / `…was changed.` / `…was cancelled.` / `…was removed.`, each + ` Open the app to see it.` |
