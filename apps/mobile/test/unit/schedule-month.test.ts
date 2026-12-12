/**
 * 017 T002 [US1] [FR-003] The Month view's pure date helpers (`features/home/month.ts`): no `Intl`, no zone math (ADR 0013).
 */
import { describe, expect, it } from "@jest/globals";
import {
  addMonths,
  dayCellLabel,
  lastDay,
  monthCells,
  monthOf,
  monthTitle,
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

  it("monthTitle names the month in full with its year", () => {
    expect(monthTitle("2026-12")).toBe("December 2026");
    expect(monthTitle("2027-09")).toBe("September 2027");
  });

  it("lastDay knows month lengths, leap February included", () => {
    expect(lastDay("2026-12")).toBe("2026-12-31");
    expect(lastDay("2027-09")).toBe("2027-09-30");
    expect(lastDay("2027-02")).toBe("2027-02-28");
    expect(lastDay("2028-02")).toBe("2028-02-29");
  });

  it("monthCells puts blanks before the 1st up to Sunday, then each day", () => {
    // Dec 1, 2026 is a Tuesday: two blanks (Sun, Mon).
    const dec = monthCells("2026-12");
    expect(dec.slice(0, 3)).toEqual([null, null, "2026-12-01"]);
    expect(dec.filter((c) => c !== null)).toHaveLength(31);
    expect(dec.at(-1)).toBe("2026-12-31");
    // Feb 1, 2028 is a Tuesday too; 29 days.
    const feb = monthCells("2028-02");
    expect(feb.slice(0, 3)).toEqual([null, null, "2028-02-01"]);
    expect(feb.filter((c) => c !== null)).toHaveLength(29);
    // Aug 1, 2027 is a Sunday: no blanks.
    expect(monthCells("2027-08")[0]).toBe("2027-08-01");
  });

  it("dayCellLabel says the weekday, the date and the count", () => {
    expect(dayCellLabel("2026-12-19", "2026-12-12", 2, false)).toBe(
      "Saturday, December 19, 2 events",
    );
    expect(dayCellLabel("2026-12-19", "2026-12-12", 1, false)).toBe(
      "Saturday, December 19, 1 event",
    );
    expect(dayCellLabel("2026-12-19", "2026-12-12", 0, false)).toBe(
      "Saturday, December 19, no events",
    );
    expect(dayCellLabel("2026-12-19", "2026-12-12", 1, true)).toBe(
      "Saturday, December 19, 1 event, all cancelled",
    );
    expect(dayCellLabel("2026-12-12", "2026-12-12", 2, false)).toBe(
      "Saturday, December 12, today, 2 events",
    );
  });
});
