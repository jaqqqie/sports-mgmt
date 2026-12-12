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

/** `GET /v1/family/events` (015, FR-007). Not `CursorQuery`: its max of 50 stays for the other lists. */
export const FamilyEventsQuery = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type FamilyEventsQuery = z.infer<typeof FamilyEventsQuery>;

export const FamilyEvent = ScheduleEvent.extend({
  team: z.strictObject({ id: Uuid, name: z.string() }),
  /** The event's org's today (ADR 0013): the banner is the events whose `date` equals it. */
  orgToday: IsoDate,
  /** The caller's children on the team, by display name; at least one. */
  children: z.array(z.strictObject({ id: Uuid, name: z.string() })).min(1),
  /** 017 (FR-008): the start and end instants, computed on the server from the org's wall times (ADR 0013); for the phone calendar. */
  startsAt: IsoDateTime,
  endsAt: IsoDateTime,
});
export type FamilyEvent = z.infer<typeof FamilyEvent>;

export const FamilyEventsResponse = z.object({
  items: z.array(FamilyEvent),
  nextCursor: z.string().nullable(),
});
export type FamilyEventsResponse = z.infer<typeof FamilyEventsResponse>;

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
  season: z.object({
    id: Uuid,
    name: z.string(),
    startDate: IsoDate,
    endDate: IsoDate,
    archived: z.boolean(),
  }),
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
  "date",
  "startTime",
  "endTime",
  "arriveTime",
  "location",
  "opponent",
  "homeAway",
  "notes",
]);
export const HistoryEntry = z.object({
  at: IsoDateTime,
  /** The org-local date of `at`, computed in SQL (ADR 0013); the phone formats it with dayLabel ("· Sep 2"). */
  on: IsoDate,
  actor: z.object({ name: z.string(), isMe: z.boolean() }),
  action: z.enum(["added", "changed", "cancelled"]),
  /** For "changed": this event's fields only. Values as stored strings ("10:00", "2027-09-11", "away"); null = empty. */
  changes: z.array(
    z.object({ field: HistoryField, from: z.string().nullable(), to: z.string().nullable() }),
  ),
  reason: CancelReason.nullable(),
  reasonText: z.string().nullable(),
});

export const EventDetail = z.object({
  event: ScheduleEvent,
  org: z.object({ id: Uuid, name: z.string() }),
  team: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  division: z.object({ id: Uuid, name: z.string() }),
  season: z.object({
    id: Uuid,
    name: z.string(),
    startDate: IsoDate,
    endDate: IsoDate,
    archived: z.boolean(),
  }),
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
  audience: z
    .object({ playerCount: z.number().int().min(0), coachCount: z.number().int().min(0) })
    .nullable(),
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
  weekdays: z
    .array(Weekday)
    .min(1)
    .max(7)
    .refine((xs) => new Set(xs).size === xs.length, "duplicate weekday"),
});
export const PreviewPracticesRequest = RepeatRule;
export const PreviewIssue = z.enum([
  "before_season_start",
  "after_season_end",
  "before_first",
  "no_dates",
  "too_many",
  "past",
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
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.repeat && v.kind !== "practice") issue("repeat", "practice_only");
    if (v.repeat && v.date !== undefined) issue("date", "not_allowed");
    if (!v.repeat && v.date === undefined) issue("date", "required");
    if (v.kind === "game" && v.opponent === undefined) issue("opponent", "required");
    if (v.kind === "game" && v.homeAway === undefined) issue("homeAway", "required");
    if (v.kind === "practice" && (v.opponent !== undefined || v.homeAway !== undefined))
      issue("opponent", "not_allowed");
  });
export const AddEventsResponse = z.object({
  /** For the announcement ("Added a game on Sat, Sep 11." / "Added 20 practices."). */
  added: z.object({
    kind: EventKind,
    count: z.number().int().min(1),
    firstDate: IsoDate,
    lastDate: IsoDate,
  }),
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
export const ChangeEventRequest = z.object({
  expectedVersion: z.number().int().min(1),
  patch: EventPatch,
});
export const CancelEventRequest = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: CancelReason,
    reasonText: trimmed(REASON_TEXT_MAX).nullable(),
  })
  .refine((v) => (v.reason === "other") === (v.reasonText !== null), {
    path: ["reasonText"],
    message: "required_for_other",
  });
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
  divisions: z.array(
    z.object({
      id: Uuid,
      name: z.string(),
      teams: z.array(z.object({ id: Uuid, name: z.string(), archived: z.boolean() })),
    }),
  ),
  /** Follow the filters (US2-3): app.season_schedule_counts. */
  counts: z.object({
    toCome: z.number().int().min(0),
    cancelledToCome: z.number().int().min(0),
    past: z.number().int().min(0),
  }),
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
  items: z.array(
    z.object({
      registrationId: Uuid,
      team: z.object({ id: Uuid, name: z.string() }),
      /** The next event that hasn't ended, cancelled or not. */
      next: ScheduleEvent.nullable(),
      /** When next is cancelled: the next one that isn't. */
      nextOpen: ScheduleEvent.nullable(),
      /** "See schedule" is still offered with nothing to come when true. */
      hasPast: z.boolean(),
    }),
  ),
});

export const AdminTeamParams = z.object({ orgId: Uuid, seasonId: Uuid, teamId: Uuid });
export const AdminEventParams = AdminTeamParams.extend({ eventId: Uuid });
export const CoachEventParams = z.object({ teamId: Uuid, eventId: Uuid });
export const ChildTeamParams = z.object({ childId: Uuid, teamId: Uuid });
export const ChildEventParams = ChildTeamParams.extend({ eventId: Uuid });

// Inferred types for every schema (API-A report, stage 5).
export type TimeOfDay = z.infer<typeof TimeOfDay>;
export type Weekday = z.infer<typeof Weekday>;
export type EventKind = z.infer<typeof EventKind>;
export type HomeAway = z.infer<typeof HomeAway>;
export type CancelReason = z.infer<typeof CancelReason>;
export type ChangedWas = z.infer<typeof ChangedWas>;
export type ScheduleCounts = z.infer<typeof ScheduleCounts>;
export type TeamScheduleQuery = z.infer<typeof TeamScheduleQuery>;
export type HistoryField = z.infer<typeof HistoryField>;
export type HistoryEntry = z.infer<typeof HistoryEntry>;
export type EventForm = z.infer<typeof EventForm>;
export type RepeatRule = z.infer<typeof RepeatRule>;
export type PreviewIssue = z.infer<typeof PreviewIssue>;
export type PreviewPracticesResponse = z.infer<typeof PreviewPracticesResponse>;
export type AddEventsResponse = z.infer<typeof AddEventsResponse>;
export type ChangeEventRequest = z.infer<typeof ChangeEventRequest>;
export type DeleteEventRequest = z.infer<typeof DeleteEventRequest>;
export type EventVersionResponse = z.infer<typeof EventVersionResponse>;
export type SeasonScheduleRow = z.infer<typeof SeasonScheduleRow>;
export type SeasonScheduleQuery = z.infer<typeof SeasonScheduleQuery>;
export type SeasonSchedule = z.infer<typeof SeasonSchedule>;
export type SeasonScheduleSummary = z.infer<typeof SeasonScheduleSummary>;
export type ChildSchedulesResponse = z.infer<typeof ChildSchedulesResponse>;
export type AdminTeamParams = z.infer<typeof AdminTeamParams>;
export type CoachEventParams = z.infer<typeof CoachEventParams>;
export type ChildTeamParams = z.infer<typeof ChildTeamParams>;
