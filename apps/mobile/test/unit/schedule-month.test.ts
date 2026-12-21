/**
 * 017 T002 [US1] [FR-003] The Month view's pure date helpers (`features/home/month.ts`): no `Intl`, no zone math (ADR 0013).
 */
import { describe, expect, it } from "@jest/globals";
import {
  addMonths,
  dayCellLabel,
  dayContents,
  lastDay,
  monthCells,
  monthHeading,
  monthOf,
} from "@/features/home/month";

describe("[FR-003] month helpers", () => {
  it("monthOf takes the month of a day", () => {
    expect(monthOf("2026-12-19")).toBe("2026-12");
    expect(monthOf("2027-01-01")).toBe("2027-01");
  });

  it("addMonths crosses years both ways", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2027-09", 12)).toBe("2028-09");
    expect(addMonths("2027-09", 0)).toBe("2027-09");
  });

  it("monthHeading names the month, with the year only when it is not this year", () => {
    expect(monthHeading("2026-09", 2026)).toBe("September");
    expect(monthHeading("2028-01", 2026)).toBe("January 2028");
  });

  it("lastDay knows month lengths, leap February included", () => {
    expect(lastDay("2026-12")).toBe("2026-12-31");
    expect(lastDay("2027-09")).toBe("2027-09-30");
    expect(lastDay("2027-02")).toBe("2027-02-28");
    expect(lastDay("2028-02")).toBe("2028-02-29");
  });

  it("monthCells starts on Monday: blanks before the 1st up to Monday, then each day", () => {
    // Dec 1, 2026 is a Tuesday: one blank (Mon).
    const dec = monthCells("2026-12");
    expect(dec.slice(0, 2)).toEqual([null, "2026-12-01"]);
    expect(dec.filter((c) => c !== null)).toHaveLength(31);
    expect(dec.at(-1)).toBe("2026-12-31");
    // Aug 1, 2027 is a Sunday: six blanks (Mon to Sat).
    const aug = monthCells("2027-08");
    expect(aug.slice(0, 7)).toEqual([null, null, null, null, null, null, "2027-08-01"]);
    // Feb 1, 2027 is a Monday: no blanks; 28 days make exactly four rows.
    const feb = monthCells("2027-02");
    expect(feb[0]).toBe("2027-02-01");
    expect(feb).toHaveLength(28);
    // Feb 1, 2028 is a Tuesday; 29 days.
    const leap = monthCells("2028-02");
    expect(leap.slice(0, 2)).toEqual([null, "2028-02-01"]);
    expect(leap.filter((c) => c !== null)).toHaveLength(29);
  });
});

const LEO = { id: "leo", name: "Leo" };
const SOFIA = { id: "sofia", name: "Sofia" };
const MAYA = { id: "maya", name: "Maya" };
const SLOTS = new Map([
  ["leo", 0],
  ["sofia", 1],
  ["maya", 2],
]);
type Ev = Parameters<typeof dayContents>[0][number];
const ev = (
  kind: "game" | "practice",
  children: { id: string; name: string }[],
  cancelled = false,
): Ev => ({ kind, children, cancelled: cancelled ? { reason: "Rain" } : null }) as unknown as Ev;

describe("[B3] a day's contents", () => {
  it("nothing on: null", () => {
    expect(dayContents([], SLOTS, null)).toBeNull();
  });

  it("marks the children with a not-cancelled event, in colour-slot order, no game mark for a practice", () => {
    const c = dayContents([ev("practice", [SOFIA, LEO])], SLOTS, null);
    expect(c?.marks.map((m) => m.id)).toEqual(["leo", "sofia"]);
    expect(c?.game).toBe(false);
    expect(c?.allCancelled).toBe(false);
  });

  it("a game anywhere that day adds the game mark", () => {
    const c = dayContents([ev("practice", [LEO]), ev("game", [SOFIA])], SLOTS, null);
    expect(c?.game).toBe(true);
    expect(c?.marks.map((m) => m.id)).toEqual(["leo", "sofia"]);
  });

  it("leaves cancelled events out: a cancelled game gives no game mark and no child mark", () => {
    const c = dayContents([ev("game", [SOFIA], true), ev("practice", [LEO])], SLOTS, null);
    expect(c?.game).toBe(false);
    expect(c?.marks.map((m) => m.id)).toEqual(["leo"]);
  });

  it("every event cancelled: all cancelled, no marks", () => {
    const c = dayContents([ev("game", [LEO], true), ev("practice", [SOFIA], true)], SLOTS, null);
    expect(c).toMatchObject({ allCancelled: true, marks: [], game: false });
  });

  it("the child filter keeps only that child's mark", () => {
    const c = dayContents([ev("practice", [LEO, SOFIA])], SLOTS, "sofia");
    expect(c?.marks.map((m) => m.id)).toEqual(["sofia"]);
  });

  it("at most two marks, the rest as a count", () => {
    const c = dayContents([ev("practice", [MAYA, SOFIA, LEO])], SLOTS, null);
    expect(c?.marks.map((m) => m.id)).toEqual(["leo", "sofia"]);
    expect(c?.more).toBe(1);
    expect(dayContents([ev("practice", [LEO, SOFIA])], SLOTS, null)?.more).toBe(0);
  });

  it("children without a colour slot yet (Kids list loading or failed) still count, so the day isn't blank", () => {
    const c = dayContents([ev("practice", [LEO, SOFIA])], new Map(), null);
    expect(c?.marks).toEqual([]);
    expect(c?.more).toBe(2);
  });
});

describe("[B5] a day cell's spoken label", () => {
  const TODAY = "2026-09-07";
  const label = (iso: string, events: Ev[]) =>
    dayCellLabel(iso, TODAY, dayContents(events, SLOTS, null));

  it("says the weekday, the date and who it is for, games first", () => {
    expect(label("2026-09-08", [ev("practice", [LEO, SOFIA])])).toBe(
      "Tuesday, September 8, practice for Leo and Sofia",
    );
    expect(label("2026-09-12", [ev("practice", [SOFIA]), ev("game", [LEO])])).toBe(
      "Saturday, September 12, game for Leo, practice for Sofia",
    );
  });

  it("all cancelled; a cancelled event beside a live one is not spoken", () => {
    expect(label("2026-09-10", [ev("game", [LEO], true)])).toBe(
      "Thursday, September 10, all cancelled",
    );
    expect(label("2026-09-10", [ev("game", [LEO], true), ev("practice", [SOFIA])])).toBe(
      "Thursday, September 10, practice for Sofia",
    );
  });

  it("an empty day is just its date; today says so", () => {
    expect(label("2026-09-09", [])).toBe("Wednesday, September 9");
    expect(label(TODAY, [ev("game", [LEO])])).toBe("Monday, September 7, today, game for Leo");
    expect(label(TODAY, [])).toBe("Monday, September 7, today");
  });
});
