import { describe, expect, it } from "vitest";
import {
  defaultItems,
  gradeNow,
  recentlyConfirmed,
  SIGNUP_ITEMS,
  sharingWordingV3,
} from "../src/details.js";

describe("gradeNow: last sign-up's grade, moved up [047 A2]", () => {
  it.each([
    ["2", "2026-09-01", "2027-09-01", "3"],
    ["k", "2026-09-01", "2027-09-01", "1"],
    ["pre_k", "2026-09-01", "2028-08-01", "1"],
    ["2", "2026-09-01", "2027-03-01", "2"], // spring of the same school year
    ["2", "2027-07-31", "2027-08-01", "3"],
    ["12", "2026-09-01", "2027-09-01", null],
    ["not_in_school", "2026-09-01", "2027-09-01", null],
    ["4", "2027-09-01", "2026-09-01", "4"], // an older season never moves a grade down
  ] as const)("%s from %s to %s is %s", (grade, from, to, want) => {
    expect(gradeNow(grade, from, to)).toBe(want);
  });
});

it("an answer is 'already have it' for 30 days", () => {
  const now = Date.parse("2027-03-01T12:00:00Z");
  expect(recentlyConfirmed("2027-02-01T12:00:00Z", now)).toBe(true);
  expect(recentlyConfirmed("2027-01-30T12:00:00Z", now)).toBe(false);
});

it("no season starts by asking for doctor or insurance", () => {
  for (const sport of ["tackle_football", "flag_football", "cheer"] as const) {
    expect(defaultItems(sport)).not.toContain("doctor");
    expect(defaultItems(sport)).not.toContain("insurance");
  }
});

// Principle VII: the words are pinned to registration.sharing.v3. A change needs a new version.
describe("registration.sharing.v3", () => {
  const words = (items: readonly (typeof SIGNUP_ITEMS)[number][]) =>
    sharingWordingV3({
      childFirstName: "Leo",
      orgName: "Boerne Youth Chargers",
      guardians: [{ firstName: "Priya", lastName: "Ortega", isMe: true }],
      items,
    });
  it("names each item asked once, and only those", () => {
    expect(words(["address", "contact_1", "health", "contact_2", "jersey"]).asked).toEqual([
      "home address",
      "emergency contacts",
      "health notes",
      "jersey size",
    ]);
  });
  it("every item has words, except the second guardian (listed as a guardian)", () => {
    expect(words(SIGNUP_ITEMS).asked).toHaveLength(SIGNUP_ITEMS.length - 2);
  });
  it("says what coaches see", () => {
    const w = words(["address", "contact_1", "health"]);
    expect(w.heading).toBe("What Boerne Youth Chargers will see");
    expect(w.child).toBe("Leo’s name, birth date and grade");
    expect(w.coaches).toBe(
      "Coaches of Leo’s team will see health notes, emergency contacts, and guardians’ names and phones.",
    );
    expect(w.closing).toBe("Nothing else on Leo’s profile is shared.");
  });
});
