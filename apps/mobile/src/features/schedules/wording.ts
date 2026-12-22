/**
 * Every string the schedule screens say (specs/011-schedules contracts/api.md "Wording (app)"). Single owner: screens import from
 * here and never inline these. Dates and times come from `@sm/domain` (`dayLabel`, `timeLabel`, …), never from `Intl`.
 */
import {
  dayLabel,
  formatDateRange,
  formatShortDate,
  listAnd,
  reasonLabel,
  timeLabel,
  weekdayName,
} from "@sm/domain";

const plural = (n: number, one: string, many: string = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const coachCount = (n: number) => `${n} coach${n === 1 ? "" : "es"}`;

/** "5 to come · 2 games" (`1 game`; the games part is left out at 0). The numbers are the server's. */
export const scheduleCounts = (toCome: number, gamesToCome: number): string =>
  `${toCome} to come${gamesToCome > 0 ? ` · ${plural(gamesToCome, "game")}` : ""}`;

/** "12 events to come · 2 cancelled" (`1 event`; the cancelled part is left out at 0). */
export const seasonCounts = (toCome: number, cancelled: number): string =>
  `${plural(toCome, "event")} to come${cancelled > 0 ? ` · ${cancelled} cancelled` : ""}`;

/** The status word on a cancelled event's row. */
export const CANCELLED_WORD = "Cancelled";

/** "Cancelled · Lightning". */
export const cancelledLine = (c: { reason: string; reasonText: string | null }): string =>
  `Cancelled · ${reasonLabel(c.reason, c.reasonText)}`;

/** The line under every schedule empty title (plan.md wording table). */
export const SCHEDULE_EMPTY_BODY = "Games and practices show up here once they're added.";

export const CARD = {
  heading: "Schedule",
  empty: "Nothing on the schedule yet",
  addEvent: "Add event",
  addPractice: "Add practice",
  seeAll: "See full schedule",
  /** The admin team page's row (040): "Next: practice Tue, Aug 3, 6:00 PM". */
  next: (kind: "game" | "practice", date: string, start: string) =>
    `Next: ${kind} ${dayLabel(date)}, ${timeLabel(start)}`,
  gamesSetBy: (org: string) => `Games are set by ${org}.`,
  setsSchedule: (org: string) => `${org} sets the schedule.`,
} as const;

export const SEASON_CARD = {
  heading: "Schedule",
  open: "See schedule",
  empty: "Nothing on the schedule yet",
} as const;

export const SEASON_PAGE = {
  title: (season: string) => `${season} schedule`,
  allDivisions: "All divisions",
  allTeams: (n: number) => `All ${n} teams`,
  showPast: "Show past",
  empty: "Nothing on the schedule yet",
  changed: "Changed",
  place: (location: string, homeAway: "home" | "away" | null) =>
    homeAway === null ? location : `${location} · ${homeAway === "home" ? "Home" : "Away"}`,
} as const;

export const TEAM_PAGE = {
  empty: "Nothing on the schedule yet",
  past: "Past",
  showPast: (n: number) => `Show past (${n})`,
  header: (org: string, season: string, child?: string) =>
    child ? `${child} · ${org} · ${season}` : `${org} · ${season}`,
} as const;

/** The child page's per-team link to its schedule (011's Next box; 018 keeps only the link, the Next up card shows the event). */
export const NEXT_BOX = {
  seeSchedule: "See schedule",
} as const;

export const EVENT = {
  teamLine: (team: string, season: string) => `${team} · ${season}`,
  arrive: (time: string) => `Arrive by ${time}`,
  home: "Home",
  away: "Away",
  edit: "Edit event",
  cancel: "Cancel event",
  delete: "Delete",
  saved: "Saved.",
  deleted: "Deleted.",
  cancelledAnnounce: "Cancelled. Families have been told.",
  ended: "This event has ended, so it can't be changed.",
  wasCancelled: "This event was cancelled, so it can't be changed.",
  removed: "This event was removed from the schedule.",
  deleteDismiss: "Cancel",
  history: "History",
  deleteTitle: (kind: "game" | "practice") => `Delete this ${kind}?`,
  deleteMessage: (alreadyCancelled: boolean) =>
    alreadyCancelled
      ? "It's already cancelled, so no one will be told."
      : "Use this for an event added by mistake. Families will be told it's off the schedule.",
} as const;

/** The parent's event sheet (030): the reply button and the next event of a cancelled one. */
export const EVENT_SHEET = {
  reply: "Reply in the team chat",
  next: (kind: "game" | "practice") => `Next ${kind}`,
  /** "Tomorrow, 6:00 PM". */
  nextWhen: (day: string, time: string) => `${day}, ${time}`,
  childTeam: (child: string, team: string) => `${child} · ${team}`,
} as const;

export const CANCEL_SHEET = {
  title: (date: string, kind: "game" | "practice") => `Cancel ${weekdayName(date)}'s ${kind}?`,
  reasonLabels: {
    weather: "Weather",
    lightning: "Lightning",
    heat: "Heat",
    field_closed: "Field closed",
    other: "Other",
  },
  reasonField: "Reason",
  pickReason: "Pick a reason.",
  enterReason: "Enter a reason.",
  audience: (players: number, coaches: number): string => {
    if (players === 0 && coaches === 0)
      return "No one is told: the team has no players or coaches.";
    if (coaches === 0) return `This notice goes to the families of ${plural(players, "player")}:`;
    if (players === 0) return `This notice goes to ${coachCount(coaches)}:`;
    return `This notice goes to the families of ${plural(players, "player")} and ${coachCount(coaches)}:`;
  },
  urgent: "Urgent: it's within 24 hours",
  confirm: (kind: "game" | "practice") => `Cancel ${kind} and tell families`,
  keep: "Keep it",
} as const;

export const FORM = {
  titleAdd: "Add event",
  titlePractice: "Add practice",
  titleEdit: "Edit event",
  header: (team: string, season: string) => `${team} · ${season}`,
  cancel: "Cancel",
  save: "Save",
  saveMany: (n: number) => `Add ${n} practices`,
  game: "Game",
  practice: "Practice",
  date: "Date",
  start: "Start",
  end: "End",
  arrive: "Arrive by (optional)",
  opponent: "Opponent",
  home: "Home",
  away: "Away",
  homeAway: "Home or away",
  location: "Location",
  notes: "Notes (optional)",
  repeat: "Repeats every week",
  days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  firstDate: "First date",
  until: "Until",
  kindGroup: "Kind of event",
  daysGroup: "Days",
  suggestions: "Places you've used",
  generic: "Something went wrong. Try again.",
  noDays: "Pick at least one day.",
  pickDate: "Pick a date.",
  pickStart: "Pick a start time.",
  pickEnd: "Pick an end time.",
  pickFirst: "Pick a first date.",
  pickUntil: "Pick an until date.",
  added: (a: { kind: "game" | "practice"; count: number; firstDate: string }): string =>
    a.count > 1 ? `Added ${a.count} practices.` : `Added a ${a.kind} on ${dayLabel(a.firstDate)}.`,
  archived: {
    season_archived: "This season is archived, so its schedule can't be changed.",
    team_archived: "This team is archived, so its schedule can't be changed.",
  },
} as const;

type Ctx = {
  seasonName: string;
  seasonStart: string;
  seasonEnd: string;
  date: string | null;
  eventCount?: number | undefined;
};

/** The sentence beside a field for a 422 `fields` entry (`field:reason`), or null when it has no sentence of its own. */
export function fieldSentence(field: string, reason: string, ctx: Ctx): string | null {
  switch (`${field}:${reason}`) {
    case "endTime:before_start":
      return "End must be after the start.";
    case "arriveTime:after_start":
      return "Arrive by must be at or before the start.";
    case "date:past":
    case "firstDate:past":
      return "Pick a date that hasn't passed.";
    case "date:outside_season":
      return `Pick a date in ${ctx.seasonName} (${formatDateRange(ctx.seasonStart, ctx.seasonEnd)}).`;
    case "startTime:nonexistent":
    case "endTime:nonexistent":
    case "arriveTime:nonexistent":
      return `That time doesn't exist on ${ctx.date ? dayLabel(ctx.date) : "that day"} because the clocks change. Pick another time.`;
    case "location:required":
      return "Enter a location.";
    case "opponent:required":
      return "Enter the opponent.";
    case "homeAway:required":
      return "Pick Home or Away.";
    case "firstDate:before_season_start":
      return `${ctx.seasonName} starts ${formatShortDate(ctx.seasonStart)}. Pick a first date on or after it.`;
    case "untilDate:after_season_end":
      return `${ctx.seasonName} ends ${formatShortDate(ctx.seasonEnd)}. Pick an until date on or before it.`;
    case "untilDate:before_first":
      return "Pick an until date after the first date.";
    case "untilDate:too_many":
      return tooMany(ctx.eventCount);
    case "weekdays:required":
      return FORM.noDays;
    case "weekdays:no_dates":
    case "untilDate:no_dates":
      return "None of those days fall between these dates.";
    default:
      return null;
  }
}

export const tooMany = (n: number | undefined): string =>
  n === undefined
    ? "That makes too many practices. Pick fewer days or an earlier until date."
    : `That makes ${n} practices. Pick fewer days or an earlier until date.`;

/** The preview's issue as a sentence. */
export function issueSentence(
  issue:
    | "before_season_start"
    | "after_season_end"
    | "before_first"
    | "no_dates"
    | "too_many"
    | "past",
  ctx: { seasonName: string; seasonStart: string; seasonEnd: string; count: number },
): string {
  switch (issue) {
    case "before_season_start":
      return `${ctx.seasonName} starts ${formatShortDate(ctx.seasonStart)}. Pick a first date on or after it.`;
    case "after_season_end":
      return `${ctx.seasonName} ends ${formatShortDate(ctx.seasonEnd)}. Pick an until date on or before it.`;
    case "before_first":
      return "Pick an until date after the first date.";
    case "no_dates":
      return "None of those days fall between these dates.";
    case "too_many":
      return tooMany(ctx.count);
    case "past":
      return "Pick a date that hasn't passed.";
  }
}

const DAY_PLURALS = [
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
];
/** "Tuesdays and Thursdays", "Mondays, Wednesdays and Fridays". */
export function weekdaysText(weekdays: readonly number[]): string {
  const names = [...weekdays].sort((a, b) => a - b).map((d) => DAY_PLURALS[d - 1] ?? "");
  return listAnd(names);
}

/** "Sep 7" from an ISO date (the day label without its weekday). */
export const monthDayOf = (iso: string): string => dayLabel(iso).replace(/^\w+, /, "");

export const LOST = {
  guardian: (child: string, team: string) => `${child} is no longer on ${team}.`,
  admin: (org: string) => `You no longer have access to schedules for ${org}.`,
} as const;
