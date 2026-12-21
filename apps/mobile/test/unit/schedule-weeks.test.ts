/** 032 [A7] The Schedule list's weeks: Monday start, headings, empty weeks dropped, the 4-week cut, the child filter, the hand-over month. */
import { describe, expect, it } from "@jest/globals";
import type { FamilyEvent } from "@sm/contracts";
import { forChild } from "@/features/home/homeEvents";
import {
  handOverMonth,
  LIST_WEEKS,
  listEnd,
  mondayOf,
  weekHeading,
  weeksOf,
} from "@/features/home/scheduleWeeks";
import { FAM, famEvent } from "../schedules-support";

const full = (row: ReturnType<typeof famEvent>): FamilyEvent => ({
  ...row,
  startsAt: `${row.date}T14:00:00Z`,
  endsAt: `${row.date}T15:00:00Z`,
});
const ev = (n: number, team: "hawks" | "comets" | "rangers", date: string) =>
  full(famEvent(n, team, { date }));

describe("weeks start on Monday", () => {
  it("a Sunday belongs to the week before it, a Monday starts its own", () => {
    expect(mondayOf("2027-09-12")).toBe("2027-09-06"); // Sunday
    expect(mondayOf("2027-09-13")).toBe("2027-09-13"); // Monday
    expect(mondayOf("2027-09-11")).toBe("2027-09-06"); // Saturday
  });
});

describe("headings", () => {
  const today = "2027-09-08";
  it("this week, next week, then 'Week of'", () => {
    expect(weekHeading("2027-09-06", today)).toBe("This week · Sep 6–12");
    expect(weekHeading("2027-09-13", today)).toBe("Next week · Sep 13–19");
    expect(weekHeading("2027-09-20", today)).toBe("Week of Sep 20");
  });
  it("a week crossing a month or a year names both ends", () => {
    expect(weekHeading("2027-09-27", "2027-09-27")).toBe("This week · Sep 27–Oct 3");
    expect(weekHeading("2027-12-27", "2027-12-20")).toBe("Next week · Dec 27–Jan 2");
  });
});

describe("grouping and the 4-week cut", () => {
  const today = FAM.today; // Sat 2027-09-11: weeks of 9/6, 9/13, 9/20, 9/27 (ends Sun 10/3)
  it("the list ends on the Sunday of the 4th week", () => {
    expect(LIST_WEEKS).toBe(4);
    expect(listEnd(today)).toBe("2027-10-03");
  });
  it("groups by week in order, leaves empty weeks out, and drops what is after the 4th week", () => {
    const events = [
      ev(1, "hawks", "2027-09-11"),
      ev(2, "hawks", "2027-09-12"),
      ev(3, "hawks", "2027-09-14"),
      ev(4, "hawks", "2027-10-03"),
      ev(5, "hawks", "2027-10-04"),
    ];
    const weeks = weeksOf(events, today);
    expect(weeks.map((w) => w.monday)).toEqual(["2027-09-06", "2027-09-13", "2027-09-27"]);
    expect(weeks.map((w) => w.events.length)).toEqual([2, 1, 1]);
    expect(weeks[0]?.heading).toBe("This week · Sep 6–12");
  });
  it("an event dated before this Monday sits in this week", () => {
    const weeks = weeksOf([ev(1, "hawks", "2027-09-05")], today);
    expect(weeks.map((w) => w.monday)).toEqual(["2027-09-06"]);
  });
  it("orders a week by the org's date even when the server's start order differs (time zones)", () => {
    const wed = ev(1, "hawks", "2027-09-15");
    const tue = ev(2, "comets", "2027-09-14");
    const weeks = weeksOf([wed, tue], today);
    expect(weeks[0]?.events.map((e) => e.id)).toEqual([tue.id, wed.id]);
  });
  it("nothing in the weeks is no weeks", () => {
    expect(weeksOf([], today)).toEqual([]);
  });
  it("follows the child filter: a sibling event stays under either child", () => {
    const events = [
      ev(1, "hawks", "2027-09-11"), // Ava
      ev(2, "comets", "2027-09-14"), // Ben
      ev(3, "rangers", "2027-09-16"), // both
    ];
    const ben = weeksOf(forChild(events, FAM.ben), today).flatMap((w) => w.events.map((e) => e.id));
    expect(ben).toEqual([events[1]?.id, events[2]?.id]);
  });
});

describe("the month 'See more in Month' opens", () => {
  it("is the month of the day after the list's last day", () => {
    expect(handOverMonth("2027-09-11")).toBe("2027-10"); // list ends Oct 3
    expect(handOverMonth("2027-09-06")).toBe("2027-10"); // ends Oct 3
    expect(handOverMonth("2027-09-01")).toBe("2027-09"); // ends Sep 26: Sep 27 is still September
  });
  it("crosses a year", () => {
    expect(handOverMonth("2027-12-15")).toBe("2028-01"); // list ends Jan 9 2028
    expect(listEnd("2027-12-15")).toBe("2028-01-09");
  });
});
