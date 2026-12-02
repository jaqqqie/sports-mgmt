import { describe, expect, it } from "vitest";
import {
  BASIS_LABELS,
  compareDivisions,
  compareSeasonsForCard,
  DIVISION_BASES,
  divisionLimitsLine,
  divisionSummary,
  formatDate,
  formatDateRange,
  formatShortDate,
  gradeLabel,
  isCalendarDate,
  nextDivisionDefaults,
  rangeLabel,
  SEASON_LIMITS,
  SPORT_LABELS,
  SPORTS,
  seasonStatus,
  statusLabel,
  validateDivisionFields,
  validateSeasonFields,
  weightLabel,
} from "../src/season.js";

describe("constants", () => {
  it("lists the sports and bases with labels", () => {
    expect(SPORTS).toEqual(["tackle_football", "flag_football", "cheer"]);
    expect(SPORT_LABELS).toEqual({
      tackle_football: "Tackle football",
      flag_football: "Flag football",
      cheer: "Cheer",
    });
    expect(DIVISION_BASES).toEqual(["grade", "age"]);
    expect(BASIS_LABELS).toEqual({ grade: "By grade", age: "By age" });
  });
  it("pins the limits shared with the database", () => {
    expect(SEASON_LIMITS).toEqual({
      seasonNameMax: 60,
      divisionNameMax: 40,
      maxDivisions: 30,
      gradeMin: 0,
      gradeMax: 12,
      ageMin: 3,
      ageMax: 19,
      weightMinLb: 40,
      weightMaxLb: 300,
      dateMin: "2000-01-01",
      dateMax: "2099-12-31",
    });
  });
});

describe("labels", () => {
  it("renders grades as ordinals with K for 0", () => {
    expect([0, 1, 2, 3, 4, 5, 11, 12].map(gradeLabel)).toEqual([
      "K",
      "1st",
      "2nd",
      "3rd",
      "4th",
      "5th",
      "11th",
      "12th",
    ]);
  });
  it("renders ranges", () => {
    expect(rangeLabel("grade", 0, 2)).toBe("Grades K–2");
    expect(rangeLabel("grade", 3, 4)).toBe("Grades 3–4");
    expect(rangeLabel("grade", 5, 5)).toBe("Grade 5");
    expect(rangeLabel("grade", 0, 0)).toBe("Grade K");
    expect(rangeLabel("age", 7, 8)).toBe("Ages 7–8");
    expect(rangeLabel("age", 8, 8)).toBe("Age 8");
  });
  it("renders weight", () => {
    expect(weightLabel(100)).toBe("Max 100 lb");
    expect(weightLabel(null)).toBe("No weight limit");
  });
  it("summarises a division (US1 AS4, AS5)", () => {
    expect(
      divisionSummary(
        { basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
        "2027-09-01",
      ),
    ).toBe("Grades 3–4 · Max 100 lb");
    expect(
      divisionSummary(
        { basis: "grade", rangeFrom: 5, rangeTo: 5, weightLimitLb: null },
        "2027-09-01",
      ),
    ).toBe("Grade 5");
    expect(
      divisionSummary(
        { basis: "age", rangeFrom: 7, rangeTo: 8, weightLimitLb: null },
        "2027-09-01",
      ),
    ).toBe("Ages 7–8 · as of Sep 1, 2027");
    expect(
      divisionSummary({ basis: "age", rangeFrom: 7, rangeTo: 8, weightLimitLb: 90 }, "2027-09-01"),
    ).toBe("Ages 7–8 · as of Sep 1, 2027 · Max 90 lb");
  });
});

describe("dates", () => {
  it("accepts only real calendar dates", () => {
    expect(isCalendarDate("2027-02-28")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
    expect(isCalendarDate("2027-13-01")).toBe(false);
    expect(isCalendarDate("2027-1-1")).toBe(false);
    expect(isCalendarDate("")).toBe(false);
  });
  it("formats short dates without Intl", () => {
    expect(formatShortDate("2027-11-14")).toBe("Nov 14, 2027");
    expect(formatShortDate("2027-09-01")).toBe("Sep 1, 2027");
    expect(formatShortDate("2028-01-05")).toBe("Jan 5, 2028");
  });
  it("formats long dates with the month in full, and passes bad input through", () => {
    expect(formatDate("2016-04-02")).toBe("April 2, 2016");
    expect(formatDate("2027-09-01")).toBe("September 1, 2027");
    expect(formatDate("2027-13-01")).toBe("2027-13-01");
    expect(formatDate("")).toBe("");
  });
  it("formats ranges", () => {
    expect(formatDateRange("2027-08-03", "2027-11-14")).toBe("Aug 3 – Nov 14, 2027");
    expect(formatDateRange("2027-11-01", "2028-02-28")).toBe("Nov 1, 2027 – Feb 28, 2028");
    expect(formatDateRange("2027-11-01", "2027-11-01")).toBe("Nov 1, 2027");
  });
});

describe("seasonStatus (ADR 0013)", () => {
  const s = "2027-08-03";
  const e = "2027-11-14";
  it("is upcoming before the start, current from start to end inclusive, ended after", () => {
    expect(seasonStatus(s, e, "2027-08-02")).toBe("upcoming");
    expect(seasonStatus(s, e, "2027-08-03")).toBe("current");
    expect(seasonStatus(s, e, "2027-11-14")).toBe("current");
    expect(seasonStatus(s, e, "2027-11-15")).toBe("ended");
  });
  it("handles a season across New Year", () => {
    expect(seasonStatus("2027-11-01", "2028-02-28", "2028-01-01")).toBe("current");
    expect(seasonStatus("2027-11-01", "2028-02-28", "2028-03-01")).toBe("ended");
  });
  it("labels status as text", () => {
    expect(statusLabel("current", e)).toBe("Current");
    expect(statusLabel("upcoming", e)).toBe("Upcoming");
    expect(statusLabel("ended", e)).toBe("Ended Nov 14, 2027");
  });
});

describe("compareSeasonsForCard", () => {
  const mk = (
    id: string,
    name: string,
    status: "upcoming" | "current" | "ended",
    startDate: string,
  ) => ({
    id,
    name,
    status,
    startDate,
  });
  it("orders current, upcoming, ended; start desc; name; id", () => {
    const items = [
      mk("1", "Old", "ended", "2026-08-01"),
      mk("2", "Next", "upcoming", "2027-09-01"),
      mk("3", "Cur A", "current", "2027-03-01"),
      mk("4", "Cur B", "current", "2027-06-01"),
      mk("5", "Soon", "upcoming", "2027-12-01"),
      mk("6", "Older", "ended", "2025-08-01"),
      mk("8", "beta", "ended", "2025-08-01"),
      mk("7", "Alpha", "ended", "2025-08-01"),
    ];
    expect([...items].sort(compareSeasonsForCard).map((i) => i.id)).toEqual([
      "4",
      "3",
      "5",
      "2",
      "1",
      "7",
      "8",
      "6",
    ]);
  });
  it("breaks a full tie by id", () => {
    const a = mk("a", "Same", "current", "2027-01-01");
    const b = mk("b", "Same", "current", "2027-01-01");
    expect(compareSeasonsForCard(a, b)).toBeLessThan(0);
    expect(compareSeasonsForCard(b, a)).toBeGreaterThan(0);
  });
});

describe("compareDivisions (FR-008)", () => {
  const d = (id: string, name: string, basis: "grade" | "age", rangeFrom: number) => ({
    id,
    name,
    basis,
    rangeFrom,
  });
  it("orders grade by start, then age by start, then name case-insensitively, then id", () => {
    const items = [
      d("1", "8U", "age", 7),
      d("2", "5th", "grade", 5),
      d("3", "6U", "age", 5),
      d("4", "K–2nd", "grade", 0),
      d("5", "b", "grade", 5),
      d("6", "A", "grade", 5),
    ];
    expect([...items].sort(compareDivisions).map((i) => i.id)).toEqual([
      "4",
      "2",
      "6",
      "5",
      "3",
      "1",
    ]);
    expect(compareDivisions(d("a", "x", "grade", 1), d("b", "x", "grade", 1))).toBeLessThan(0);
  });
});

describe("validateSeasonFields", () => {
  const ok = {
    name: "Fall 2027",
    sport: "tackle_football",
    startDate: "2027-08-03",
    endDate: "2027-11-14",
    ageAsOf: "2027-09-01",
  };
  it("accepts a valid season, including an as-of date outside the season", () => {
    expect(validateSeasonFields(ok)).toEqual({});
    expect(validateSeasonFields({ ...ok, ageAsOf: "2027-01-01" })).toEqual({});
    expect(validateSeasonFields({ ...ok, endDate: "2027-08-03" })).toEqual({});
  });
  it("reports each issue on its field", () => {
    expect(validateSeasonFields({ ...ok, name: "   " })).toEqual({ name: "required" });
    expect(validateSeasonFields({ ...ok, name: "x".repeat(61) })).toEqual({ name: "too_long" });
    expect(validateSeasonFields({ ...ok, name: "x".repeat(60) })).toEqual({});
    expect(validateSeasonFields({ ...ok, sport: "" })).toEqual({ sport: "required" });
    expect(validateSeasonFields({ ...ok, sport: "golf" })).toEqual({ sport: "invalid" });
    expect(validateSeasonFields({ ...ok, startDate: "" })).toEqual({ startDate: "required" });
    expect(validateSeasonFields({ ...ok, startDate: "2027-02-30" })).toEqual({
      startDate: "invalid_date",
    });
    expect(validateSeasonFields({ ...ok, startDate: "1999-12-31" })).toEqual({
      startDate: "out_of_range",
    });
    expect(validateSeasonFields({ ...ok, endDate: "2100-01-01" })).toEqual({
      endDate: "out_of_range",
    });
    expect(validateSeasonFields({ ...ok, ageAsOf: "nope" })).toEqual({ ageAsOf: "invalid_date" });
    expect(validateSeasonFields({ ...ok, endDate: "2027-08-02" })).toEqual({
      endDate: "end_before_start",
    });
  });
  it("reports several fields at once, and no end-before-start when a date is already wrong", () => {
    expect(
      validateSeasonFields({ ...ok, name: "", startDate: "bad", endDate: "2027-01-01" }),
    ).toEqual({
      name: "required",
      startDate: "invalid_date",
    });
  });
});

describe("validateDivisionFields", () => {
  const ok = { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 };
  it("accepts valid divisions, overlapping ranges and no weight", () => {
    expect(validateDivisionFields(ok)).toEqual({});
    expect(validateDivisionFields({ ...ok, weightLimitLb: null })).toEqual({});
    expect(validateDivisionFields({ ...ok, basis: "age", rangeFrom: 3, rangeTo: 19 })).toEqual({});
    expect(validateDivisionFields({ ...ok, rangeFrom: 0, rangeTo: 12, weightLimitLb: 40 })).toEqual(
      {},
    );
    expect(validateDivisionFields({ ...ok, weightLimitLb: 300 })).toEqual({});
  });
  it("reports each issue", () => {
    expect(validateDivisionFields({ ...ok, name: " " })).toEqual({ name: "required" });
    expect(validateDivisionFields({ ...ok, name: "x".repeat(41) })).toEqual({ name: "too_long" });
    expect(validateDivisionFields({ ...ok, basis: "grade", rangeFrom: 3, rangeTo: 13 })).toEqual({
      rangeTo: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, basis: "grade", rangeFrom: -1, rangeTo: 3 })).toEqual({
      rangeFrom: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, basis: "age", rangeFrom: 2, rangeTo: 8 })).toEqual({
      rangeFrom: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, basis: "age", rangeFrom: 8, rangeTo: 20 })).toEqual({
      rangeTo: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, rangeFrom: 5, rangeTo: 4 })).toEqual({
      rangeTo: "from_after_to",
    });
    expect(validateDivisionFields({ ...ok, weightLimitLb: 39 })).toEqual({
      weightLimitLb: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, weightLimitLb: 301 })).toEqual({
      weightLimitLb: "out_of_range",
    });
    expect(validateDivisionFields({ ...ok, weightLimitLb: 100.5 })).toEqual({
      weightLimitLb: "not_whole",
    });
    expect(validateDivisionFields({ ...ok, basis: "x" })).toEqual({ basis: "invalid" });
  });
});

describe("nextDivisionDefaults", () => {
  it("starts at the bottom of the basis when there are no divisions of it", () => {
    expect(nextDivisionDefaults([], "grade")).toEqual({ basis: "grade", rangeFrom: 0, rangeTo: 1 });
    expect(nextDivisionDefaults([], "age")).toEqual({ basis: "age", rangeFrom: 3, rangeTo: 4 });
    expect(nextDivisionDefaults([{ basis: "grade", rangeFrom: 0, rangeTo: 2 }], "age")).toEqual({
      basis: "age",
      rangeFrom: 3,
      rangeTo: 4,
    });
  });
  it("goes just above the highest division of the same basis", () => {
    const grades = [
      { basis: "grade" as const, rangeFrom: 0, rangeTo: 2 },
      { basis: "grade" as const, rangeFrom: 3, rangeTo: 4 },
    ];
    expect(nextDivisionDefaults(grades, "grade")).toEqual({
      basis: "grade",
      rangeFrom: 5,
      rangeTo: 6,
    });
    expect(nextDivisionDefaults([{ basis: "age", rangeFrom: 7, rangeTo: 8 }], "age")).toEqual({
      basis: "age",
      rangeFrom: 9,
      rangeTo: 10,
    });
  });
  it("clamps at the top of the basis", () => {
    expect(nextDivisionDefaults([{ basis: "grade", rangeFrom: 11, rangeTo: 11 }], "grade")).toEqual(
      {
        basis: "grade",
        rangeFrom: 12,
        rangeTo: 12,
      },
    );
    expect(nextDivisionDefaults([{ basis: "age", rangeFrom: 18, rangeTo: 19 }], "age")).toEqual({
      basis: "age",
      rangeFrom: 19,
      rangeTo: 19,
    });
  });
  it("defaults to grade", () => {
    expect(nextDivisionDefaults([]).basis).toBe("grade");
  });
});

describe("divisionLimitsLine [005]", () => {
  it("grade with weight, age without", () => {
    expect(
      divisionLimitsLine({ basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 }),
    ).toBe("Grades 3–4 · Max 100 lb");
    expect(
      divisionLimitsLine({ basis: "age", rangeFrom: 7, rangeTo: 8, weightLimitLb: null }),
    ).toBe("Ages 7–8");
  });
});
