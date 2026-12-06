import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";
import { scheduleNoticeSentence } from "../src/schedule.js";

// 011 (specs/011-schedules T002; contracts/api.md "Wording" rows "Notices" and "Org activity", spec US1-AS3/4, US3-AS2/4/5, US4-AS3, P66).
// scheduleNoticeSentence(kind, params): `params` is the notice's NoticeParams (contracts "Changed schemas"); the kind is one of the eight
// (the guardian and staff kinds give the same sentence: who = `<actorRoleLabel> <actorName>` when both are present, else the org name).
// orgActivitySentence reads `schedule` ({teamName, eventKind, eventCount, eventDate, reason, reasonText}) from the audit snapshot.

const TEAM = "3rd–4th Navy";
const GOLD = "3rd–4th Gold";
const ORG_NAME = "Boerne Youth Chargers";
const admin = { orgName: ORG_NAME };
const coach = { orgName: ORG_NAME, actorName: "Luis Ortega", actorRoleLabel: "Coach" };

const both = (suffix: "added" | "changed" | "cancelled" | "removed") =>
  [`schedule_event_${suffix}`, `staff_schedule_event_${suffix}`] as const;

describe("scheduleNoticeSentence: added [US1-AS3, US1-AS4]", () => {
  it.each(both("added"))("%s: one game", (kind) => {
    expect(
      scheduleNoticeSentence(kind, {
        ...admin,
        teamName: TEAM,
        eventKind: "game",
        eventCount: 1,
        eventDate: "2027-09-11",
        startTime: "09:00",
        opponent: "Helotes Hawks",
      }),
    ).toBe(
      "Boerne Youth Chargers added a game to 3rd–4th Navy's schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks.",
    );
  });
  it.each(both("added"))("%s: one practice", (kind) => {
    expect(
      scheduleNoticeSentence(kind, {
        ...admin,
        teamName: TEAM,
        eventKind: "practice",
        eventCount: 1,
        eventDate: "2027-09-14",
        startTime: "18:00",
      }),
    ).toBe(
      "Boerne Youth Chargers added a practice to 3rd–4th Navy's schedule: Tue, Sep 14, 6:00 PM.",
    );
  });
  it.each(both("added"))("%s: several practices name no date", (kind) => {
    expect(
      scheduleNoticeSentence(kind, {
        ...admin,
        teamName: TEAM,
        eventKind: "practice",
        eventCount: 20,
      }),
    ).toBe("Boerne Youth Chargers added 20 practices to 3rd–4th Navy's schedule.");
  });
  it("a head coach's save names the coach (US4-AS3)", () => {
    expect(
      scheduleNoticeSentence("schedule_event_added", {
        ...coach,
        teamName: TEAM,
        eventKind: "practice",
        eventCount: 1,
        eventDate: "2027-09-14",
        startTime: "18:00",
      }),
    ).toBe("Coach Luis Ortega added a practice to 3rd–4th Navy's schedule: Tue, Sep 14, 6:00 PM.");
    expect(
      scheduleNoticeSentence("staff_schedule_event_added", {
        ...coach,
        teamName: TEAM,
        eventKind: "practice",
        eventCount: 3,
      }),
    ).toBe("Coach Luis Ortega added 3 practices to 3rd–4th Navy's schedule.");
  });
});

describe("scheduleNoticeSentence: changed [US3-AS2, R25]", () => {
  const changed = (
    fields: string[],
    was: Record<string, string | null>,
    now: Record<string, string | null>,
  ) => ({
    ...admin,
    teamName: GOLD,
    eventKind: "game" as const,
    eventDate: "2027-09-11",
    changes: { fields, was, now },
  });
  it.each(both("changed"))("%s: the start, as in the spec", (kind) => {
    expect(
      scheduleNoticeSentence(
        kind,
        changed(["startTime"], { startTime: "10:00" }, { startTime: "11:00" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).",
    );
  });
  it("the event is named by its date before the change; the date field reads now X (was Y)", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["date"], { date: "2027-09-11" }, { date: "2027-09-18" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now Sat, Sep 18 (was Sat, Sep 11).",
    );
  });
  it("the end", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["endTime"], { endTime: "19:30" }, { endTime: "20:00" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now ends 8:00 PM (was 7:30 PM).",
    );
  });
  it("Arrive by, including when there was none", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["arriveTime"], { arriveTime: "08:15" }, { arriveTime: "08:30" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now arrive by 8:30 AM (was 8:15 AM).",
    );
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["arriveTime"], { arriveTime: null }, { arriveTime: "08:30" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now arrive by 8:30 AM (was none).",
    );
  });
  it("the location, the opponent, Home or Away", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["location"], { location: "Tivy HS, Field 2" }, { location: "Kerrville Stadium" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now at Kerrville Stadium (was Tivy HS, Field 2).",
    );
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["opponent"], { opponent: "Kerrville Knights" }, { opponent: "Comfort Bobcats" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now vs Comfort Bobcats (was Kerrville Knights).",
    );
    expect(
      scheduleNoticeSentence(
        "schedule_event_changed",
        changed(["homeAway"], { homeAway: "home" }, { homeAway: "away" }),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now away (was home).",
    );
  });
  it("several fields are joined with '; ', in the order the notice lists them", () => {
    expect(
      scheduleNoticeSentence(
        "staff_schedule_event_changed",
        changed(
          ["date", "startTime", "location"],
          { date: "2027-09-11", startTime: "10:00", location: "Tivy HS, Field 2" },
          { date: "2027-09-18", startTime: "11:00", location: "Kerrville Stadium" },
        ),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Gold's game on Sat, Sep 11: now Sat, Sep 18 (was Sat, Sep 11); now 11:00 AM (was 10:00 AM); now at Kerrville Stadium (was Tivy HS, Field 2).",
    );
  });
  it("a head coach's change names the coach", () => {
    expect(
      scheduleNoticeSentence("schedule_event_changed", {
        ...coach,
        teamName: TEAM,
        eventKind: "practice",
        eventDate: "2027-09-14",
        changes: {
          fields: ["startTime"],
          was: { startTime: "18:00" },
          now: { startTime: "17:30" },
        },
      }),
    ).toBe(
      "Coach Luis Ortega changed 3rd–4th Navy's practice on Tue, Sep 14: now 5:30 PM (was 6:00 PM).",
    );
  });
});

describe("scheduleNoticeSentence: cancelled [US3-AS4, US4-AS3]", () => {
  const cancelled = (over: Record<string, unknown>) => ({
    ...admin,
    teamName: TEAM,
    eventKind: "practice" as const,
    eventDate: "2027-09-09",
    startTime: "18:00",
    cancelReason: "lightning" as const,
    ...over,
  });
  it.each(both("cancelled"))("%s: the spec's example", (kind) => {
    expect(scheduleNoticeSentence(kind, cancelled({}))).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): lightning.",
    );
  });
  it.each([
    ["weather", "weather"],
    ["heat", "heat"],
    ["field_closed", "field closed"],
  ] as const)("the reason %s reads in lower case: %s", (reason, text) => {
    expect(
      scheduleNoticeSentence("schedule_event_cancelled", cancelled({ cancelReason: reason })),
    ).toBe(
      `Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): ${text}.`,
    );
  });
  it("Other reads as typed", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_cancelled",
        cancelled({ cancelReason: "other", cancelReasonText: "Field flooded" }),
      ),
    ).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): Field flooded.",
    );
  });
  it("a head coach's cancellation names the coach", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_cancelled",
        cancelled({ ...coach, eventDate: "2027-09-14", cancelReason: "weather" }),
      ),
    ).toBe(
      "Coach Luis Ortega cancelled 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM): weather.",
    );
  });
  it("a game reads 'game'", () => {
    expect(
      scheduleNoticeSentence(
        "schedule_event_cancelled",
        cancelled({ eventKind: "game", startTime: "09:00", eventDate: "2027-09-11" }),
      ),
    ).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's game on Sat, Sep 11 (9:00 AM): lightning.",
    );
  });
});

describe("scheduleNoticeSentence: removed [US3-AS5]", () => {
  it.each(both("removed"))("%s", (kind) => {
    expect(
      scheduleNoticeSentence(kind, {
        ...admin,
        teamName: TEAM,
        eventKind: "practice",
        eventDate: "2027-09-14",
        startTime: "18:00",
      }),
    ).toBe(
      "Boerne Youth Chargers removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule.",
    );
  });
  it("a head coach's removal names the coach", () => {
    expect(
      scheduleNoticeSentence("staff_schedule_event_removed", {
        ...coach,
        teamName: TEAM,
        eventKind: "practice",
        eventDate: "2027-09-14",
        startTime: "18:00",
      }),
    ).toBe(
      "Coach Luis Ortega removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule.",
    );
  });
});

describe("orgActivitySentence: the four team_event actions [FR-013, data-model §4, P66]", () => {
  const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
  const marcus = { kind: "adult", name: "Marcus Reyes", isMe: false } as const;
  const luis = { kind: "adult", name: "Luis Ortega", isMe: false } as const;
  const you = { kind: "adult", name: "Dana Whitfield", isMe: true } as const;
  const ORG = { orgName: ORG_NAME };
  const sched = (over: Record<string, unknown> = {}) => ({
    teamName: TEAM,
    eventKind: "practice",
    eventCount: 1,
    eventDate: "2027-09-09",
    reason: null,
    reasonText: null,
    ...over,
  });
  const line = (
    actor: typeof dana | typeof marcus | typeof you,
    action: string,
    schedule: ReturnType<typeof sched>,
  ) => orgActivitySentence({ actor, action, schedule } as never, ORG);

  it("team_event.added: one game, one practice, many practices", () => {
    expect(line(dana, "team_event.added", sched({ eventKind: "game" }))).toBe(
      "Dana Whitfield added a game to 3rd–4th Navy's schedule",
    );
    expect(line(dana, "team_event.added", sched())).toBe(
      "Dana Whitfield added a practice to 3rd–4th Navy's schedule",
    );
    expect(line(dana, "team_event.added", sched({ eventCount: 20 }))).toBe(
      "Dana Whitfield added 20 practices to 3rd–4th Navy's schedule",
    );
  });
  it("team_event.changed names the event by its date before the change", () => {
    expect(
      line(
        marcus,
        "team_event.changed",
        sched({ teamName: GOLD, eventKind: "game", eventDate: "2027-09-11" }),
      ),
    ).toBe("Marcus Reyes changed 3rd–4th Gold's game on Sat, Sep 11");
  });
  it("team_event.cancelled names the reason: lower case, Other as typed", () => {
    expect(line(dana, "team_event.cancelled", sched({ reason: "lightning" }))).toBe(
      "Dana Whitfield cancelled 3rd–4th Navy's practice on Thu, Sep 9: lightning",
    );
    expect(
      line(
        luis as never,
        "team_event.cancelled",
        sched({ eventDate: "2027-09-14", reason: "weather" }),
      ),
    ).toBe("Luis Ortega cancelled 3rd–4th Navy's practice on Tue, Sep 14: weather");
    expect(line(dana, "team_event.cancelled", sched({ reason: "field_closed" }))).toBe(
      "Dana Whitfield cancelled 3rd–4th Navy's practice on Thu, Sep 9: field closed",
    );
    expect(
      line(dana, "team_event.cancelled", sched({ reason: "other", reasonText: "Field flooded" })),
    ).toBe("Dana Whitfield cancelled 3rd–4th Navy's practice on Thu, Sep 9: Field flooded");
  });
  it("team_event.deleted", () => {
    expect(line(dana, "team_event.deleted", sched({ eventDate: "2027-09-14" }))).toBe(
      "Dana Whitfield deleted 3rd–4th Navy's practice on Tue, Sep 14",
    );
  });
  it("the reader's own action reads 'You …' (009 style)", () => {
    expect(line(you, "team_event.added", sched({ eventKind: "game" }))).toBe(
      "You added a game to 3rd–4th Navy's schedule",
    );
    expect(line(you, "team_event.added", sched({ eventCount: 20 }))).toBe(
      "You added 20 practices to 3rd–4th Navy's schedule",
    );
    expect(
      line(you, "team_event.changed", sched({ eventKind: "game", eventDate: "2027-09-11" })),
    ).toBe("You changed 3rd–4th Navy's game on Sat, Sep 11");
    expect(line(you, "team_event.cancelled", sched({ reason: "lightning" }))).toBe(
      "You cancelled 3rd–4th Navy's practice on Thu, Sep 9: lightning",
    );
    expect(line(you, "team_event.deleted", sched())).toBe(
      "You deleted 3rd–4th Navy's practice on Thu, Sep 9",
    );
  });
  it("none of the four ever reads 'made a change' (the default)", () => {
    for (const action of [
      "team_event.added",
      "team_event.changed",
      "team_event.cancelled",
      "team_event.deleted",
    ]) {
      expect(line(dana, action, sched({ reason: "heat" }))).not.toContain("made a change");
    }
  });
  it("control: an action nobody knows still reaches the default", () => {
    expect(line(dana, "team_event.weird", sched())).toContain("made a change");
  });
});
