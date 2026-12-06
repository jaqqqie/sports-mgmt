import { afterEach, describe, expect, it, vi } from "vitest";
import {
  changedText,
  dayLabel,
  dayLabelLong,
  eventLine,
  eventTitle,
  historyLine,
  listAnd,
  reasonLabel,
  timeLabel,
  timeRange,
  weekGroups,
} from "../src/schedule.js";

// 011 (specs/011-schedules T002; contracts/api.md "Wording", spec SC-007, FR-017). The wording functions are pure and never use Intl or Date
// time-zone math (a 6:00 PM practice reads 6:00 PM on every screen, across the Nov 7, 2027 clock change). Argument shapes (the contract names
// the functions, not their parameters), each field named as in contracts/api.md "ScheduleEvent" and "HistoryEntry":
//   dayLabel(date), dayLabelLong(date), timeLabel(time), timeRange(start, end), reasonLabel(reason, reasonText)
//   eventTitle({kind, opponent}), eventLine({kind, startTime, endTime, opponent})
//   changedText({kind, startTime, endTime, changed: {was} | null}) -> string | null
//   historyLine({at, on, actor: {name, isMe}, action, changes: [{field, from, to}], reason, reasonText}) -> string
//   weekGroups(events: {date}[], today) -> {heading, events}[]   (empty weeks left out; the order of events kept)
// "–" is the en dash U+2013, "·" the middle dot U+00B7, as in the contract.

afterEach(() => {
  vi.restoreAllMocks();
});

describe("day labels [contracts 'Wording']", () => {
  it.each([
    ["2027-09-07", "Tue, Sep 7"],
    ["2027-09-11", "Sat, Sep 11"],
    ["2027-09-09", "Thu, Sep 9"],
    ["2027-09-06", "Mon, Sep 6"],
    ["2027-11-04", "Thu, Nov 4"],
    ["2027-11-11", "Thu, Nov 11"],
    ["2027-03-14", "Sun, Mar 14"],
    ["2028-02-29", "Tue, Feb 29"],
  ])("dayLabel(%s) = %s", (iso, text) => {
    expect(dayLabel(iso)).toBe(text);
  });
  it.each([
    ["2027-09-11", "Sat, Sep 11, 2027"],
    ["2027-11-14", "Sun, Nov 14, 2027"],
    ["2028-01-02", "Sun, Jan 2, 2028"],
  ])("dayLabelLong(%s) = %s", (iso, text) => {
    expect(dayLabelLong(iso)).toBe(text);
  });
});

describe("time labels [contracts 'Wording', SC-007]", () => {
  it.each([
    ["18:00", "6:00 PM"],
    ["09:00", "9:00 AM"],
    ["08:15", "8:15 AM"],
    ["00:00", "12:00 AM"],
    ["00:30", "12:30 AM"],
    ["12:00", "12:00 PM"],
    ["12:45", "12:45 PM"],
    ["13:05", "1:05 PM"],
    ["23:59", "11:59 PM"],
  ])("timeLabel(%s) = %s", (t, text) => {
    expect(timeLabel(t)).toBe(text);
  });
  it("timeRange uses one meridiem when both ends share it", () => {
    expect(timeRange("18:00", "19:30")).toBe("6:00–7:30 PM");
    expect(timeRange("09:00", "10:30")).toBe("9:00–10:30 AM");
    expect(timeRange("12:00", "13:00")).toBe("12:00–1:00 PM");
    expect(timeRange("00:15", "00:45")).toBe("12:15–12:45 AM");
  });
  it("timeRange names both meridiems when they differ", () => {
    expect(timeRange("11:30", "13:00")).toBe("11:30 AM–1:00 PM");
    expect(timeRange("11:00", "12:00")).toBe("11:00 AM–12:00 PM");
  });
  it("SC-007: 6:00 PM reads 6:00 PM for events dated before and after the Nov 7, 2027 clock change", () => {
    const line = (date: string) =>
      eventLine({ kind: "practice", date, startTime: "18:00", endTime: "19:30", opponent: null });
    expect(timeLabel("18:00")).toBe("6:00 PM");
    expect(line("2027-11-04")).toBe("Practice · 6:00–7:30 PM");
    expect(line("2027-11-11")).toBe("Practice · 6:00–7:30 PM");
    expect(line("2027-11-04")).toBe(line("2027-11-11"));
  });
  it("SC-007: no Intl, no locale formatting and no time-zone offset is read", () => {
    const dtf = vi.spyOn(Intl, "DateTimeFormat");
    const offset = vi.spyOn(Date.prototype, "getTimezoneOffset");
    const t = vi.spyOn(Date.prototype, "toLocaleTimeString");
    const d = vi.spyOn(Date.prototype, "toLocaleDateString");
    const s = vi.spyOn(Date.prototype, "toLocaleString");
    timeLabel("18:00");
    timeRange("18:00", "19:30");
    dayLabel("2027-11-11");
    dayLabelLong("2027-11-11");
    weekGroups([{ date: "2027-11-11" }], "2027-11-08");
    historyLine({
      at: "2027-11-05T15:00:00.000Z",
      on: "2027-11-05",
      actor: { name: "Marcus Reyes", isMe: false },
      action: "added",
      changes: [],
      reason: null,
      reasonText: null,
    });
    expect([dtf, offset, t, d, s].map((m) => m.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("event title and line [contracts 'Wording']", () => {
  it("eventTitle", () => {
    expect(eventTitle({ kind: "game", opponent: "Helotes Hawks" })).toBe("Game vs Helotes Hawks");
    expect(eventTitle({ kind: "practice", opponent: null })).toBe("Practice");
  });
  it("eventLine: a game shows its start only, a practice its range", () => {
    expect(
      eventLine({ kind: "game", startTime: "09:00", endTime: "10:30", opponent: "Helotes Hawks" }),
    ).toBe("Game vs Helotes Hawks · 9:00 AM");
    expect(
      eventLine({ kind: "practice", startTime: "18:00", endTime: "19:30", opponent: null }),
    ).toBe("Practice · 6:00–7:30 PM");
  });
});

describe("reasonLabel [contracts 'Wording']", () => {
  it.each([
    ["weather", null, "Weather"],
    ["lightning", null, "Lightning"],
    ["heat", null, "Heat"],
    ["field_closed", null, "Field closed"],
  ] as const)("%s reads %s", (reason, text, label) => {
    expect(reasonLabel(reason, text)).toBe(label);
  });
  it("Other reads as typed", () => {
    expect(reasonLabel("other", "Field flooded")).toBe("Field flooded");
  });
});

describe("changedText [US5-AS2, SC-004, contracts 'Wording']", () => {
  const practice = { kind: "practice" as const, startTime: "18:00", endTime: "19:30" };
  const gameEv = { kind: "game" as const, startTime: "11:00", endTime: "12:30" };
  it("nothing changed: null (the row shows no Changed line)", () => {
    expect(changedText({ ...gameEv, changed: null })).toBeNull();
  });
  it("SC-004: Gold's game moved from 10:00 to 11:00 reads 'Changed: was 10:00 AM'", () => {
    expect(changedText({ ...gameEv, changed: { was: { startTime: "10:00" } } })).toBe(
      "Changed: was 10:00 AM",
    );
  });
  it("a date change names the day", () => {
    expect(changedText({ ...gameEv, changed: { was: { date: "2027-09-11" } } })).toBe(
      "Changed: was Sat, Sep 11",
    );
  });
  it("a practice's time is its range, built from the old value with the current one filled in", () => {
    expect(changedText({ ...practice, changed: { was: { startTime: "17:30" } } })).toBe(
      "Changed: was 5:30–7:30 PM",
    );
    expect(changedText({ ...practice, changed: { was: { endTime: "19:00" } } })).toBe(
      "Changed: was 6:00–7:00 PM",
    );
    expect(
      changedText({ ...practice, changed: { was: { startTime: "17:00", endTime: "18:30" } } }),
    ).toBe("Changed: was 5:00–6:30 PM");
  });
  it("a game with only its end changed names the end, because the line shows only the start", () => {
    expect(changedText({ ...gameEv, changed: { was: { endTime: "12:00" } } })).toBe(
      "Changed: was ends 12:00 PM",
    );
  });
  it("Arrive by, including when there was none", () => {
    expect(changedText({ ...gameEv, changed: { was: { arriveTime: "08:15" } } })).toBe(
      "Changed: was arrive by 8:15 AM",
    );
    expect(changedText({ ...gameEv, changed: { was: { arriveTime: null } } })).toBe(
      "Changed: was no Arrive by time",
    );
  });
  it("the location as it was", () => {
    expect(changedText({ ...gameEv, changed: { was: { location: "Tivy HS, Field 1" } } })).toBe(
      "Changed: was Tivy HS, Field 1",
    );
  });
  it("several fields are joined with ', ', date first", () => {
    expect(
      changedText({ ...gameEv, changed: { was: { date: "2027-09-11", startTime: "10:00" } } }),
    ).toBe("Changed: was Sat, Sep 11, 10:00 AM");
  });
});

describe("historyLine [US3-AS1, contracts 'Wording' History card]", () => {
  const entry = (over: Record<string, unknown>) => ({
    at: "2027-09-02T15:00:00.000Z",
    on: "2027-09-02",
    actor: { name: "Marcus Reyes", isMe: false },
    action: "changed" as const,
    changes: [] as { field: string; from: string | null; to: string | null }[],
    reason: null,
    reasonText: null,
    ...over,
  });
  it("added", () => {
    expect(historyLine(entry({ action: "added", on: "2027-08-30" }))).toBe(
      "Marcus Reyes added it · Aug 30",
    );
  });
  it("the spec's own example: a start change", () => {
    expect(
      historyLine(entry({ changes: [{ field: "startTime", from: "10:00", to: "09:00" }] })),
    ).toBe("Marcus Reyes changed the start from 10:00 AM to 9:00 AM · Sep 2");
  });
  it("my own entry reads 'You'", () => {
    expect(
      historyLine(
        entry({
          actor: { name: "Marcus Reyes", isMe: true },
          changes: [{ field: "startTime", from: "10:00", to: "09:00" }],
        }),
      ),
    ).toBe("You changed the start from 10:00 AM to 9:00 AM · Sep 2");
    expect(
      historyLine(
        entry({ action: "added", on: "2027-08-30", actor: { name: "Dana Whitfield", isMe: true } }),
      ),
    ).toBe("You added it · Aug 30");
  });
  it("several fields are joined with ', ' and 'and'", () => {
    expect(
      historyLine(
        entry({
          changes: [
            { field: "startTime", from: "10:00", to: "09:00" },
            { field: "endTime", from: "11:30", to: "10:30" },
          ],
        }),
      ),
    ).toBe(
      "Marcus Reyes changed the start from 10:00 AM to 9:00 AM and the end from 11:30 AM to 10:30 AM · Sep 2",
    );
    expect(
      historyLine(
        entry({
          changes: [
            { field: "startTime", from: "10:00", to: "09:00" },
            { field: "endTime", from: "11:30", to: "10:30" },
            { field: "location", from: "Tivy HS, Field 1", to: "Tivy HS, Field 2" },
          ],
        }),
      ),
    ).toBe(
      "Marcus Reyes changed the start from 10:00 AM to 9:00 AM, the end from 11:30 AM to 10:30 AM and the location from Tivy HS, Field 1 to Tivy HS, Field 2 · Sep 2",
    );
  });
  it("the date and Arrive by", () => {
    expect(
      historyLine(entry({ changes: [{ field: "date", from: "2027-09-11", to: "2027-09-18" }] })),
    ).toBe("Marcus Reyes changed the date from Sat, Sep 11 to Sat, Sep 18 · Sep 2");
    expect(
      historyLine(entry({ changes: [{ field: "arriveTime", from: "08:15", to: "08:30" }] })),
    ).toBe("Marcus Reyes changed Arrive by from 8:15 AM to 8:30 AM · Sep 2");
  });
  it("notes are named, never quoted", () => {
    expect(
      historyLine(entry({ changes: [{ field: "notes", from: null, to: "Bring water" }] })),
    ).toBe("Marcus Reyes changed the notes · Sep 2");
  });
  it("cancelled: the reason in lower case, Other as typed", () => {
    expect(historyLine(entry({ action: "cancelled", on: "2027-09-09", reason: "lightning" }))).toBe(
      "Marcus Reyes cancelled it: lightning · Sep 9",
    );
    expect(
      historyLine(entry({ action: "cancelled", on: "2027-09-09", reason: "field_closed" })),
    ).toBe("Marcus Reyes cancelled it: field closed · Sep 9");
    expect(
      historyLine(
        entry({
          action: "cancelled",
          on: "2027-09-09",
          reason: "other",
          reasonText: "Field flooded",
        }),
      ),
    ).toBe("Marcus Reyes cancelled it: Field flooded · Sep 9");
  });
});

describe("weekGroups [US5-AS2, contracts 'Wording']", () => {
  const ev = (date: string) => ({ date });
  const headings = (events: { date: string }[], today: string) =>
    weekGroups(events, today).map((g) => g.heading);
  const dates = (events: { date: string }[], today: string) =>
    weekGroups(events, today).map((g) => g.events.map((e) => e.date));

  it("the spec's example on Mon, Sep 6, 2027: this week, next week, then 'Week of Sep 20'", () => {
    const events = [
      ev("2027-09-07"),
      ev("2027-09-09"),
      ev("2027-09-11"),
      ev("2027-09-14"),
      ev("2027-09-21"),
      ev("2027-09-28"),
    ];
    expect(headings(events, "2027-09-06")).toEqual([
      "This week · Sep 6 – 12",
      "Next week · Sep 13 – 19",
      "Week of Sep 20",
      "Week of Sep 27",
    ]);
    expect(dates(events, "2027-09-06")).toEqual([
      ["2027-09-07", "2027-09-09", "2027-09-11"],
      ["2027-09-14"],
      ["2027-09-21"],
      ["2027-09-28"],
    ]);
  });
  it("Monday and Sunday are the week's edges", () => {
    const events = [
      ev("2027-09-06"),
      ev("2027-09-12"),
      ev("2027-09-13"),
      ev("2027-09-19"),
      ev("2027-09-20"),
    ];
    expect(dates(events, "2027-09-06")).toEqual([
      ["2027-09-06", "2027-09-12"],
      ["2027-09-13", "2027-09-19"],
      ["2027-09-20"],
    ]);
  });
  it("today on a Sunday is still this week; the next day starts next week", () => {
    expect(headings([ev("2027-09-12"), ev("2027-09-13")], "2027-09-12")).toEqual([
      "This week · Sep 6 – 12",
      "Next week · Sep 13 – 19",
    ]);
    expect(headings([ev("2027-09-13")], "2027-09-13")).toEqual(["This week · Sep 13 – 19"]);
  });
  it("a week that crosses a month names both months", () => {
    expect(headings([ev("2027-09-29")], "2027-09-29")).toEqual(["This week · Sep 27 – Oct 3"]);
    expect(headings([ev("2027-10-04")], "2027-09-29")).toEqual(["Next week · Oct 4 – 10"]);
  });
  it("a week with no events has no heading, and nothing means no groups", () => {
    expect(headings([ev("2027-09-21")], "2027-09-06")).toEqual(["Week of Sep 20"]);
    expect(weekGroups([], "2027-09-06")).toEqual([]);
  });
  it("events keep the order they came in", () => {
    const events = [ev("2027-09-08"), ev("2027-09-07")];
    expect(dates(events, "2027-09-06")).toEqual([["2027-09-08", "2027-09-07"]]);
  });
});

describe("listAnd", () => {
  it("joins as 'a', 'a and b', 'a, b and c'", () => {
    expect(listAnd([])).toBe("");
    expect(listAnd(["Leo"])).toBe("Leo");
    expect(listAnd(["Leo", "Mia"])).toBe("Leo and Mia");
    expect(listAnd(["Leo", "Mia", "Zoe"])).toBe("Leo, Mia and Zoe");
  });
});
