import { describe, expect, it } from "vitest";
import {
  ageOn,
  gradeLine,
  gradeNumber,
  isOutsideRange,
  preselect,
  recommendDivisions,
  SCHOOL_GRADES,
  schoolGradeLabel,
  schoolYearLabel,
} from "../src/registration.js";

// 009 (specs/009-registration T011; spec FR-006, SC-003, US1-AS4/4a, Edge Cases "No division fits" / "Two divisions fit" / "Age divisions";
// contracts/api.md "@sm/domain"). Fall 2027, grades and ages as of Sep 1, 2027 (spec "Example data").

const AS_OF = "2027-09-01";
const div = (id: string, basis: "grade" | "age", rangeFrom: number, rangeTo: number) => ({
  id,
  basis,
  rangeFrom,
  rangeTo,
});
// K–2nd (0–2), 3rd–4th (3–4), 5th (5), 6th (6): grade divisions, as in the spec.
const FALL = [
  div("k2", "grade", 0, 2),
  div("g34", "grade", 3, 4),
  div("g5", "grade", 5, 5),
  div("g6", "grade", 6, 6),
];

describe("SCHOOL_GRADES and the grade helpers [FR-006, contracts/api.md]", () => {
  it("lists the 15 choices in the database enum's order", () => {
    expect(SCHOOL_GRADES).toEqual([
      "pre_k",
      "k",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "not_in_school",
    ]);
  });
  it("gradeNumber: K is 0, 1..12 are themselves, Pre-K and Not in school have none [Assumptions: Grade scale]", () => {
    expect(gradeNumber("k")).toBe(0);
    expect(gradeNumber("1")).toBe(1);
    expect(gradeNumber("12")).toBe(12);
    expect(gradeNumber("pre_k")).toBeNull();
    expect(gradeNumber("not_in_school")).toBeNull();
  });
  it("schoolGradeLabel (form and picker)", () => {
    expect(schoolGradeLabel("pre_k")).toBe("Pre-K");
    expect(schoolGradeLabel("k")).toBe("K");
    expect(schoolGradeLabel("1")).toBe("1st");
    expect(schoolGradeLabel("2")).toBe("2nd");
    expect(schoolGradeLabel("3")).toBe("3rd");
    expect(schoolGradeLabel("11")).toBe("11th");
    expect(schoolGradeLabel("12")).toBe("12th");
    expect(schoolGradeLabel("not_in_school")).toBe("Not in school");
  });
  it("gradeLine (list rows): 'Grade 3', 'Kindergarten' [US2-AS2: 'Leo Ortega · Grade 3 · Outside range']", () => {
    expect(gradeLine("3")).toBe("Grade 3");
    expect(gradeLine("k")).toBe("Kindergarten");
    expect(gradeLine("pre_k")).toBe("Pre-K");
    expect(gradeLine("not_in_school")).toBe("Not in school");
    expect(gradeLine("12")).toBe("Grade 12");
  });
});

describe("schoolYearLabel [Assumptions: The school year; contracts/api.md: Aug 1 Y .. Jul 31 Y+1]", () => {
  it("Sep 1, 2027 is the 2027–28 school year (en dash)", () => {
    expect(schoolYearLabel("2027-09-01")).toBe("2027–28 school year");
  });
  it("the boundary: Aug 1, 2027 starts 2027–28; Jul 31, 2027 is still 2026–27", () => {
    expect(schoolYearLabel("2027-08-01")).toBe("2027–28 school year");
    expect(schoolYearLabel("2027-07-31")).toBe("2026–27 school year");
  });
  it("the far end: Jul 31, 2028 is still 2027–28; Aug 1, 2028 starts 2028–29", () => {
    expect(schoolYearLabel("2028-07-31")).toBe("2027–28 school year");
    expect(schoolYearLabel("2028-08-01")).toBe("2028–29 school year");
  });
  it("January belongs to the year that began the previous August", () => {
    expect(schoolYearLabel("2028-01-15")).toBe("2027–28 school year");
  });
  it("a century turn keeps two digits", () => {
    expect(schoolYearLabel("2099-09-01")).toBe("2099–00 school year");
  });
});

describe("ageOn [Edge Cases: Age divisions = whole years on the as-of date]", () => {
  it("Leo (born Mar 14, 2018) is 9 on Sep 1, 2027; Mia (Feb 9, 2015) is 12", () => {
    expect(ageOn("2018-03-14", AS_OF)).toBe(9);
    expect(ageOn("2015-02-09", AS_OF)).toBe(12);
  });
  it("the birthday itself counts; the day before does not", () => {
    expect(ageOn("2018-09-01", "2027-09-01")).toBe(9);
    expect(ageOn("2018-09-02", "2027-09-01")).toBe(8);
  });
  it("a Feb 29 birthday counts on Mar 1 in other years, not on Feb 28", () => {
    expect(ageOn("2016-02-29", "2027-02-28")).toBe(10);
    expect(ageOn("2016-02-29", "2027-03-01")).toBe(11);
  });
  it("a Feb 29 birthday counts on Feb 29 in a leap year", () => {
    expect(ageOn("2016-02-29", "2028-02-29")).toBe(12);
    expect(ageOn("2016-02-29", "2028-02-28")).toBe(11);
  });
  it("born on the as-of date: 0", () => {
    expect(ageOn("2027-09-01", "2027-09-01")).toBe(0);
  });
});

describe("recommendDivisions and preselect: SC-003's four children [FR-006, SC-003]", () => {
  it("Leo (3rd): 3rd–4th is recommended and preselected", () => {
    const rec = recommendDivisions(FALL, "3", ageOn("2018-03-14", AS_OF));
    expect(rec.map((d) => d.id)).toEqual(["g34"]);
    expect(preselect(rec)).toBe("g34");
  });
  it("Sofia (5th): 5th", () => {
    const rec = recommendDivisions(FALL, "5", 10);
    expect(rec.map((d) => d.id)).toEqual(["g5"]);
    expect(preselect(rec)).toBe("g5");
  });
  it("Mia (7th, age 12): nothing is recommended and 'let the org choose' is preselected", () => {
    const rec = recommendDivisions(FALL, "7", ageOn("2015-02-09", AS_OF));
    expect(rec).toEqual([]);
    expect(preselect(rec)).toBe("let_org_choose");
  });
  it("a pre-K child in a grade-only season: the same as Mia (Pre-K never matches a grade division)", () => {
    const rec = recommendDivisions(FALL, "pre_k", 4);
    expect(rec).toEqual([]);
    expect(preselect(rec)).toBe("let_org_choose");
  });
  it("kindergarten matches K–2nd (K is 0, not 'none')", () => {
    expect(recommendDivisions(FALL, "k", 5).map((d) => d.id)).toEqual(["k2"]);
  });
  it("Not in school never matches a grade division", () => {
    expect(recommendDivisions(FALL, "not_in_school", 9)).toEqual([]);
  });
  it("range ends are inclusive: grade 4 is in 3rd–4th, grade 2 in K–2nd", () => {
    expect(recommendDivisions(FALL, "4", 9).map((d) => d.id)).toEqual(["g34"]);
    expect(recommendDivisions(FALL, "2", 7).map((d) => d.id)).toEqual(["k2"]);
  });
  it("two fit (a grade division and an age division both cover Leo): both recommended, none preselected", () => {
    const withAge = [...FALL, div("a89", "age", 8, 9)];
    const rec = recommendDivisions(withAge, "3", 9);
    expect(rec.map((d) => d.id).sort()).toEqual(["a89", "g34"]);
    expect(preselect(rec)).toBeNull();
  });
  it("an age division uses the AGE, not the grade the guardian entered", () => {
    const ages = [div("a78", "age", 7, 8)];
    expect(recommendDivisions(ages, "7", 9)).toEqual([]); // grade 7 is not age 7
    expect(recommendDivisions(ages, "2", 8).map((d) => d.id)).toEqual(["a78"]);
  });
  it("an age division can recommend a child who is not in school; a grade division cannot", () => {
    const mixed = [div("g34", "grade", 3, 4), div("a89", "age", 8, 9)];
    expect(recommendDivisions(mixed, "not_in_school", 9).map((d) => d.id)).toEqual(["a89"]);
  });
  it("returns the input objects, keeping the caller's order", () => {
    const rec = recommendDivisions([div("b", "grade", 3, 4), div("a", "grade", 3, 3)], "3", 9);
    expect(rec.map((d) => d.id)).toEqual(["b", "a"]);
  });
  it("preselect of an empty list is 'let_org_choose', of one is its id, of two is null", () => {
    expect(preselect([])).toBe("let_org_choose");
    expect(preselect([{ id: "x" }])).toBe("x");
    expect(preselect([{ id: "x" }, { id: "y" }])).toBeNull();
  });
});

describe("isOutsideRange [US1-AS4a, US2-AS2: worked out from the division's current range]", () => {
  it("Leo (grade 3) in 5th is outside range", () => {
    expect(isOutsideRange(div("g5", "grade", 5, 5), "3", 9)).toBe(true);
  });
  it("Leo in 3rd–4th is not", () => {
    expect(isOutsideRange(div("g34", "grade", 3, 4), "3", 9)).toBe(false);
  });
  it("no division (Needs a division) is never outside range", () => {
    expect(isOutsideRange(null, "7", 12)).toBe(false);
  });
  it("an age division compares the age on the as-of date", () => {
    expect(isOutsideRange(div("a78", "age", 7, 8), "3", 9)).toBe(true);
    expect(isOutsideRange(div("a89", "age", 8, 9), "3", 9)).toBe(false);
  });
  it("editing a range updates the answer: the same grade against a widened range", () => {
    expect(isOutsideRange(div("g5", "grade", 5, 5), "3", 9)).toBe(true);
    expect(isOutsideRange(div("g5", "grade", 3, 5), "3", 9)).toBe(false);
  });
  it("Pre-K and Not in school are outside every grade division", () => {
    expect(isOutsideRange(div("k2", "grade", 0, 2), "pre_k", 4)).toBe(true);
    expect(isOutsideRange(div("k2", "grade", 0, 2), "not_in_school", 4)).toBe(true);
  });
  it("kindergarten (0) is inside a division that starts at K", () => {
    expect(isOutsideRange(div("k2", "grade", 0, 2), "k", 5)).toBe(false);
  });
});
