/**
 * 011: schedule wording. Pure strings from stored values: no Intl, no Date time-zone math, no locale (ADR 0013). A "6:00 PM"
 * practice reads 6:00 PM on every screen and across a clock change. Structurally typed so this package does not depend on the
 * API contracts.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

type Ymd = { y: number; m: number; d: number };

function parseDate(iso: string): Ymd {
  const [y, m, d] = iso.split("-").map(Number);
  return { y: y ?? 1970, m: m ?? 1, d: d ?? 1 };
}

/** Days since 1970-01-01 (UTC arithmetic only, so no zone is involved). */
function serial({ y, m, d }: Ymd): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function fromSerial(n: number): Ymd {
  const t = new Date(n * 86_400_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = Sunday … 6 = Saturday. */
function weekday(n: number): number {
  return (((n + 4) % 7) + 7) % 7;
}

function monthDay({ m, d }: Ymd): string {
  return `${MONTHS[m - 1]} ${d}`;
}

/** "Tue, Sep 7". */
export function dayLabel(date: string): string {
  const p = parseDate(date);
  return `${DAYS[weekday(serial(p))]}, ${monthDay(p)}`;
}

/** "Sat, Sep 11, 2027". */
export function dayLabelLong(date: string): string {
  const p = parseDate(date);
  return `${dayLabel(date)}, ${p.y}`;
}

/** "Aug 30": a history line's day. */
function shortDay(date: string): string {
  return monthDay(parseDate(date));
}

/** Weekday name of an ISO date: "Thursday". */
export function weekdayName(date: string): string {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return names[weekday(serial(parseDate(date)))] ?? "";
}

function clock(time: string): { h12: number; mm: string; ap: "AM" | "PM" } {
  const [hs, mm] = time.split(":");
  const h = Number(hs);
  return { h12: h % 12 === 0 ? 12 : h % 12, mm: mm ?? "00", ap: h < 12 ? "AM" : "PM" };
}

/** "18:00" -> "6:00 PM". */
export function timeLabel(time: string): string {
  const c = clock(time);
  return `${c.h12}:${c.mm} ${c.ap}`;
}

/** "6:00–7:30 PM", or "11:30 AM–1:00 PM" when the meridiems differ. */
export function timeRange(start: string, end: string): string {
  const a = clock(start);
  const b = clock(end);
  if (a.ap === b.ap) return `${a.h12}:${a.mm}–${b.h12}:${b.mm} ${b.ap}`;
  return `${timeLabel(start)}–${timeLabel(end)}`;
}

export type ScheduleEventKind = "game" | "practice";

const KIND_WORD: Record<ScheduleEventKind, string> = { game: "game", practice: "practice" };

function capitalised(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "Game vs Helotes Hawks" / "Practice". */
export function eventTitle(e: { kind: ScheduleEventKind; opponent: string | null }): string {
  return e.kind === "game" ? `Game vs ${e.opponent ?? "TBD"}` : capitalised(KIND_WORD[e.kind]);
}

/** "Practice · 6:00–7:30 PM" / "Game vs Helotes Hawks · 9:00 AM". */
export function eventLine(e: {
  kind: ScheduleEventKind;
  /** Accepted so a whole ScheduleEvent can be passed; not read. */
  date?: string | undefined;
  startTime: string;
  endTime: string;
  opponent: string | null;
}): string {
  const when = e.kind === "game" ? timeLabel(e.startTime) : timeRange(e.startTime, e.endTime);
  return `${eventTitle(e)} · ${when}`;
}

const REASON_LABELS: Record<string, string> = {
  weather: "Weather",
  lightning: "Lightning",
  heat: "Heat",
  field_closed: "Field closed",
};

/** "Weather", "Lightning", "Heat", "Field closed", or the typed text for Other. */
export function reasonLabel(reason: string, reasonText: string | null): string {
  if (reason === "other") return reasonText ?? "Other";
  return REASON_LABELS[reason] ?? reason;
}

/** The reason inside a sentence: lower case, Other as typed. */
function reasonInSentence(reason: string, reasonText: string | null | undefined): string {
  if (reason === "other") return reasonText ?? "other";
  return (REASON_LABELS[reason] ?? reason).toLowerCase();
}

export type ChangedWasInput = {
  date?: string | undefined;
  startTime?: string | undefined;
  endTime?: string | undefined;
  arriveTime?: string | null | undefined;
  location?: string | undefined;
};

/** "Changed: was Sat, Sep 11, 10:00 AM", or null when nothing changed. */
export function changedText(e: {
  kind: ScheduleEventKind;
  startTime: string;
  endTime: string;
  changed: { was: ChangedWasInput } | null;
}): string | null {
  if (!e.changed) return null;
  const was = e.changed.was;
  const parts: string[] = [];
  if (was.date !== undefined) parts.push(dayLabel(was.date));
  if (e.kind === "practice") {
    if (was.startTime !== undefined || was.endTime !== undefined) {
      parts.push(timeRange(was.startTime ?? e.startTime, was.endTime ?? e.endTime));
    }
  } else {
    if (was.startTime !== undefined) parts.push(timeLabel(was.startTime));
    if (was.endTime !== undefined) parts.push(`ends ${timeLabel(was.endTime)}`);
  }
  if (was.arriveTime !== undefined) {
    parts.push(
      was.arriveTime === null ? "no Arrive by time" : `arrive by ${timeLabel(was.arriveTime)}`,
    );
  }
  if (was.location !== undefined) parts.push(was.location);
  if (parts.length === 0) return null;
  return `Changed: was ${parts.join(", ")}`;
}

export type HistoryEntryInput = {
  at: string;
  on: string;
  actor: { name: string; isMe: boolean };
  action: "added" | "changed" | "cancelled";
  changes: readonly { field: string; from: string | null; to: string | null }[];
  reason: string | null;
  reasonText: string | null;
};

/** "a", "a and b", "a, b and c". */
export function listAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

const HISTORY_FIELDS: Record<string, string> = {
  date: "the date",
  startTime: "the start",
  endTime: "the end",
  arriveTime: "Arrive by",
  location: "the location",
  opponent: "the opponent",
  homeAway: "Home or Away",
  notes: "the notes",
};

function historyValue(field: string, v: string | null): string {
  if (v === null) return "none";
  if (field === "date") return dayLabel(v);
  if (field === "startTime" || field === "endTime" || field === "arriveTime") return timeLabel(v);
  if (field === "homeAway") return capitalised(v);
  return v;
}

/** "Marcus Reyes changed the start from 10:00 AM to 9:00 AM · Sep 2". */
export function historyLine(h: HistoryEntryInput): string {
  const name = h.actor.isMe ? "You" : h.actor.name;
  const day = shortDay(h.on);
  switch (h.action) {
    case "added":
      return `${name} added it · ${day}`;
    case "cancelled":
      return `${name} cancelled it: ${reasonInSentence(h.reason ?? "other", h.reasonText)} · ${day}`;
    case "changed": {
      const parts = h.changes.map((c) => {
        const label = HISTORY_FIELDS[c.field] ?? c.field;
        if (c.field === "notes") return label;
        return `${label} from ${historyValue(c.field, c.from)} to ${historyValue(c.field, c.to)}`;
      });
      return `${name} changed ${listAnd(parts)} · ${day}`;
    }
  }
}

/** Monday-based week groups: "This week · Sep 6 – 12", "Next week · Sep 13 – 19", "Week of Sep 20". */
export function weekGroups<E extends { date: string }>(
  events: readonly E[],
  today: string,
): { heading: string; events: E[] }[] {
  const monday = (iso: string) => {
    const n = serial(parseDate(iso));
    return n - ((weekday(n) + 6) % 7);
  };
  const thisMonday = monday(today);
  const groups = new Map<number, E[]>();
  for (const e of events) {
    const key = monday(e.date);
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  const out: { heading: string; events: E[] }[] = [];
  for (const [mon, list] of groups) {
    const start = fromSerial(mon);
    const end = fromSerial(mon + 6);
    const range =
      start.m === end.m ? `${monthDay(start)} – ${end.d}` : `${monthDay(start)} – ${monthDay(end)}`;
    const weeks = Math.round((mon - thisMonday) / 7);
    const heading =
      weeks === 0
        ? `This week · ${range}`
        : weeks === 1
          ? `Next week · ${range}`
          : `Week of ${monthDay(start)}`;
    out.push({ heading, events: list });
  }
  return out;
}

/** The parts of NoticeParams the sentences read. */
export type ScheduleNoticeParams = {
  orgName?: string | undefined;
  actorName?: string | undefined;
  actorRoleLabel?: string | undefined;
  teamName?: string | undefined;
  eventKind?: ScheduleEventKind | undefined;
  eventDate?: string | undefined;
  startTime?: string | undefined;
  opponent?: string | undefined;
  eventCount?: number | undefined;
  cancelReason?: string | undefined;
  cancelReasonText?: string | undefined;
  changes?:
    | {
        fields: readonly string[];
        was: Record<string, string | null>;
        now: Record<string, string | null>;
      }
    | undefined;
};

function noticeChange(field: string, was: string | null, now: string | null): string {
  const none = (v: string | null, f: (x: string) => string) => (v === null ? "none" : f(v));
  switch (field) {
    case "date":
      return `now ${none(now, dayLabel)} (was ${none(was, dayLabel)})`;
    case "startTime":
      return `now ${none(now, timeLabel)} (was ${none(was, timeLabel)})`;
    case "endTime":
      return `now ends ${none(now, timeLabel)} (was ${none(was, timeLabel)})`;
    case "arriveTime":
      return `now arrive by ${none(now, timeLabel)} (was ${none(was, timeLabel)})`;
    case "location":
      return `now at ${now ?? "none"} (was ${was ?? "none"})`;
    case "opponent":
      return `now vs ${now ?? "none"} (was ${was ?? "none"})`;
    default:
      return `now ${now ?? "none"} (was ${was ?? "none"})`;
  }
}

/** The sentence of the eight schedule notice kinds (guardian and staff kinds read the same). */
export function scheduleNoticeSentence(kind: string, p: ScheduleNoticeParams): string {
  const who =
    p.actorRoleLabel && p.actorName
      ? `${p.actorRoleLabel} ${p.actorName}`
      : (p.orgName ?? "An organization");
  const team = `${p.teamName ?? "the team"}'s`;
  const noun = KIND_WORD[p.eventKind ?? "practice"];
  const on = p.eventDate ? ` on ${dayLabel(p.eventDate)}` : "";
  const at = p.startTime ? ` (${timeLabel(p.startTime)})` : "";
  const action = kind.replace(/^staff_/, "");
  switch (action) {
    case "schedule_event_added": {
      const count = p.eventCount ?? 1;
      if (count > 1) return `${who} added ${count} ${noun}s to ${team} schedule.`;
      const detail: string[] = [];
      if (p.eventDate) detail.push(dayLabel(p.eventDate));
      if (p.startTime) detail.push(timeLabel(p.startTime));
      let tail = detail.length > 0 ? `: ${detail.join(", ")}` : "";
      if (tail && p.opponent) tail += ` vs ${p.opponent}`;
      return `${who} added a ${noun} to ${team} schedule${tail}.`;
    }
    case "schedule_event_changed": {
      const c = p.changes;
      const parts = (c?.fields ?? []).map((f) =>
        noticeChange(f, c?.was[f] ?? null, c?.now[f] ?? null),
      );
      return `${who} changed ${team} ${noun}${on}: ${parts.join("; ")}.`;
    }
    case "schedule_event_cancelled": {
      const why = reasonInSentence(p.cancelReason ?? "other", p.cancelReasonText);
      return `${who} cancelled ${team} ${noun}${on}${at}: ${why}.`;
    }
    default:
      return `${who} removed ${team} ${noun}${on}${at} from the schedule.`;
  }
}

/** Org activity: one line for a `team_event.*` audit action (no trailing full stop, like its neighbours). */
export function scheduleActivitySentence(
  actor: string,
  action: string,
  s: {
    teamName: string;
    eventKind: ScheduleEventKind;
    eventCount: number;
    eventDate: string;
    reason: string | null;
    reasonText: string | null;
  },
): string | null {
  const team = `${s.teamName}'s`;
  const noun = KIND_WORD[s.eventKind];
  switch (action) {
    case "team_event.added":
      return s.eventCount > 1
        ? `${actor} added ${s.eventCount} ${noun}s to ${team} schedule`
        : `${actor} added a ${noun} to ${team} schedule`;
    case "team_event.changed":
      return `${actor} changed ${team} ${noun} on ${dayLabel(s.eventDate)}`;
    case "team_event.cancelled":
      return `${actor} cancelled ${team} ${noun} on ${dayLabel(s.eventDate)}: ${reasonInSentence(s.reason ?? "other", s.reasonText)}`;
    case "team_event.deleted":
      return `${actor} deleted ${team} ${noun} on ${dayLabel(s.eventDate)}`;
    default:
      return null;
  }
}
