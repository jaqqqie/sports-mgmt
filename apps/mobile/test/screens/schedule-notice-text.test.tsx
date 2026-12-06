/**
 * [US1-AS8, US3-AS3, US3-AS9, US4-AS2, FR-013, FR-014, SC-006] `noticeSentence` for the eight schedule kinds
 * (`@/features/notices/noticeText`; contracts/api.md "Wording" row "Notices (`scheduleNoticeSentence`)"): `<who>` = `<actorRoleLabel> <actorName>` when present
 * ("Coach Luis Ortega"), else the org's name ("Boerne Youth Chargers"). The staff kinds read the same as the guardians' (`staff_schedule_event_*` = `schedule_event_*`).
 *   added 1   `<who> added a game to <team>'s schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks.` / `… a practice … : Tue, Sep 14, 6:00 PM.`
 *   added n   `<who> added <n> practices to <team>'s schedule.`
 *   changed   `<who> changed <team>'s game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).`; each field `now X (was Y)`, joined with `; `: date `now Sat, Sep 18 (was Sat, Sep 11)`,
 *             start `now 11:00 AM (was 10:00 AM)`, end `now ends 8:00 PM (was 7:30 PM)`, arrive `now arrive by 8:30 AM (was none)`, location `now at <loc> (was <loc>)`,
 *             opponent `now vs <opp> (was <opp>)`, home/away `now away (was home)`.  `eventDate` is the event's date BEFORE the change.
 *   cancelled `<who> cancelled <team>'s practice on Thu, Sep 9 (6:00 PM): lightning.` (reason lower case; Other as typed)
 *   removed   `<who> removed <team>'s practice on Tue, Sep 14 (6:00 PM) from the schedule.`
 * Dates of 2027: Sep 9 is a Thursday, Sep 11 a Saturday, Sep 14 a Tuesday, Sep 18 a Saturday (contracts' own examples).
 * Pure function tests. Kinds and params the contracts add (T041) are cast (`as never`) so the file compiles before then.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { noticeSentence } from "@/features/notices/noticeText";
import { notice } from "../fixtures";

const ORG = "Boerne Youth Chargers";
const mk = (kind: string, params: Record<string, unknown>, audience = "guardian"): NoticeItem =>
  notice({
    kind: kind as never,
    audience: audience as never,
    params: { orgName: ORG, teamName: "3rd–4th Navy", ...params } as never,
  });
const COACH = { actorName: "Luis Ortega", actorRoleLabel: "Coach" };
const changed = (
  fields: string[],
  was: Record<string, string | null>,
  now: Record<string, string | null>,
) => ({
  eventKind: "game",
  eventDate: "2027-09-11",
  startTime: "09:00",
  changes: { fields, was, now },
});

describe("[FR-013] added", () => {
  it("one game: 'Boerne Youth Chargers added a game to 3rd–4th Navy's schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks.'", () => {
    expect(
      noticeSentence(
        mk("schedule_event_added", {
          eventKind: "game",
          eventDate: "2027-09-11",
          startTime: "09:00",
          opponent: "Helotes Hawks",
          eventCount: 1,
        }),
      ),
    ).toBe(
      "Boerne Youth Chargers added a game to 3rd–4th Navy's schedule: Sat, Sep 11, 9:00 AM vs Helotes Hawks.",
    );
  });
  it("one practice: 'added a practice to … schedule: Tue, Sep 14, 6:00 PM.'", () => {
    expect(
      noticeSentence(
        mk("schedule_event_added", {
          eventKind: "practice",
          eventDate: "2027-09-14",
          startTime: "18:00",
          eventCount: 1,
        }),
      ),
    ).toBe(
      "Boerne Youth Chargers added a practice to 3rd–4th Navy's schedule: Tue, Sep 14, 6:00 PM.",
    );
  });
  it("several: 'added 20 practices to 3rd–4th Navy's schedule.'", () => {
    expect(
      noticeSentence(
        mk("schedule_event_added", {
          eventKind: "practice",
          eventDate: "2027-09-07",
          startTime: "18:00",
          eventCount: 20,
        }),
      ),
    ).toBe("Boerne Youth Chargers added 20 practices to 3rd–4th Navy's schedule.");
  });
  it("a coach as the actor reads 'Coach Luis Ortega added …' (staff kind and guardian kind alike)", () => {
    const params = {
      ...COACH,
      eventKind: "practice",
      eventDate: "2027-09-14",
      startTime: "18:00",
      eventCount: 1,
    };
    const want =
      "Coach Luis Ortega added a practice to 3rd–4th Navy's schedule: Tue, Sep 14, 6:00 PM.";
    expect(noticeSentence(mk("schedule_event_added", params))).toBe(want);
    expect(noticeSentence(mk("staff_schedule_event_added", params, "subject"))).toBe(want);
  });
});

describe("[FR-013, FR-014] changed", () => {
  it("one field: 'changed 3rd–4th Navy's game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).'", () => {
    expect(
      noticeSentence(
        mk(
          "schedule_event_changed",
          changed(["startTime"], { startTime: "10:00" }, { startTime: "11:00" }),
        ),
      ),
    ).toBe(
      "Boerne Youth Chargers changed 3rd–4th Navy's game on Sat, Sep 11: now 11:00 AM (was 10:00 AM).",
    );
  });

  const CASES: [string, Record<string, string | null>, Record<string, string | null>, string][] = [
    ["date", { date: "2027-09-11" }, { date: "2027-09-18" }, "now Sat, Sep 18 (was Sat, Sep 11)"],
    ["startTime", { startTime: "10:00" }, { startTime: "11:00" }, "now 11:00 AM (was 10:00 AM)"],
    ["endTime", { endTime: "19:30" }, { endTime: "20:00" }, "now ends 8:00 PM (was 7:30 PM)"],
    [
      "arriveTime",
      { arriveTime: null },
      { arriveTime: "08:30" },
      "now arrive by 8:30 AM (was none)",
    ],
    [
      "arriveTime",
      { arriveTime: "08:15" },
      { arriveTime: "08:30" },
      "now arrive by 8:30 AM (was 8:15 AM)",
    ],
    ["location", { location: "Field 2" }, { location: "Field 3" }, "now at Field 3 (was Field 2)"],
    [
      "opponent",
      { opponent: "Helotes Hawks" },
      { opponent: "Kerrville Kings" },
      "now vs Kerrville Kings (was Helotes Hawks)",
    ],
    ["homeAway", { homeAway: "home" }, { homeAway: "away" }, "now away (was home)"],
  ];
  it.each(CASES)("the %s field reads '%s'", (field, was, now, text) => {
    const s = noticeSentence(mk("schedule_event_changed", changed([field], was, now)));
    expect(s).toBe(`Boerne Youth Chargers changed 3rd–4th Navy's game on Sat, Sep 11: ${text}.`);
  });

  it("several fields are joined with '; ' in the order sent", () => {
    const s = noticeSentence(
      mk(
        "schedule_event_changed",
        changed(
          ["date", "startTime"],
          { date: "2027-09-11", startTime: "10:00" },
          { date: "2027-09-18", startTime: "11:00" },
        ),
      ),
    );
    expect(s).toBe(
      "Boerne Youth Chargers changed 3rd–4th Navy's game on Sat, Sep 11: now Sat, Sep 18 (was Sat, Sep 11); now 11:00 AM (was 10:00 AM).",
    );
  });

  it("a practice changed by the head coach: 'Coach Luis Ortega changed 3rd–4th Navy's practice on …'", () => {
    const s = noticeSentence(
      mk(
        "staff_schedule_event_changed",
        {
          ...COACH,
          eventKind: "practice",
          eventDate: "2027-09-14",
          startTime: "18:00",
          changes: {
            fields: ["startTime"],
            was: { startTime: "17:00" },
            now: { startTime: "18:00" },
          },
        },
        "subject",
      ),
    );
    expect(s).toBe(
      "Coach Luis Ortega changed 3rd–4th Navy's practice on Tue, Sep 14: now 6:00 PM (was 5:00 PM).",
    );
  });
});

describe("[FR-013] cancelled and removed", () => {
  const cancelled = (reason: string, text?: string) => ({
    eventKind: "practice",
    eventDate: "2027-09-09",
    startTime: "18:00",
    cancelReason: reason,
    ...(text ? { cancelReasonText: text } : null),
  });
  it.each([
    ["weather", "weather"],
    ["lightning", "lightning"],
    ["heat", "heat"],
    ["field_closed", "field closed"],
  ])("%s reads in lower case: '%s'", (reason, word) => {
    expect(noticeSentence(mk("schedule_event_cancelled", cancelled(reason)))).toBe(
      `Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): ${word}.`,
    );
  });
  it("Other is the text as typed", () => {
    expect(
      noticeSentence(mk("schedule_event_cancelled", cancelled("other", "Field flooded"))),
    ).toBe(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Thu, Sep 9 (6:00 PM): Field flooded.",
    );
  });
  it("a game reads 'game' and a coach as actor names the coach (staff kind)", () => {
    expect(
      noticeSentence(
        mk(
          "staff_schedule_event_cancelled",
          { ...COACH, ...cancelled("weather"), eventKind: "game" },
          "subject",
        ),
      ),
    ).toBe("Coach Luis Ortega cancelled 3rd–4th Navy's game on Thu, Sep 9 (6:00 PM): weather.");
  });
  it("removed: '… removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule.'", () => {
    const params = { eventKind: "practice", eventDate: "2027-09-14", startTime: "18:00" };
    expect(noticeSentence(mk("schedule_event_removed", params))).toBe(
      "Boerne Youth Chargers removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule.",
    );
    expect(
      noticeSentence(mk("staff_schedule_event_removed", { ...COACH, ...params }, "subject")),
    ).toBe(
      "Coach Luis Ortega removed 3rd–4th Navy's practice on Tue, Sep 14 (6:00 PM) from the schedule.",
    );
  });
});

describe("[FR-014, ADR 0008] the sentence carries only what the notice params carry", () => {
  it("none of the eight reads as the generic fallback", () => {
    const fallback = noticeSentence(mk("a_kind_nobody_knows", {}));
    const full = {
      eventKind: "practice",
      eventDate: "2027-09-14",
      startTime: "18:00",
      eventCount: 1,
      cancelReason: "weather",
      changes: { fields: ["startTime"], was: { startTime: "17:00" }, now: { startTime: "18:00" } },
    };
    for (const kind of [
      "schedule_event_added",
      "schedule_event_changed",
      "schedule_event_cancelled",
      "schedule_event_removed",
      "staff_schedule_event_added",
      "staff_schedule_event_changed",
      "staff_schedule_event_cancelled",
      "staff_schedule_event_removed",
    ]) {
      const s = noticeSentence(mk(kind, full, kind.startsWith("subject") ? "subject" : "guardian"));
      expect(s).not.toBe(fallback);
      expect(s).toContain("3rd–4th Navy's");
      expect(s).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });
});
