import { describe, expect, it } from "vitest";
import {
  ACCEPTED_SHARING_VERSIONS,
  likelyGrades,
  SCHOOL_GRADES,
  SHARING_WORDING_VERSION,
  sharingLinesV1,
  sharingWording,
} from "../src/registration.js";

// 009 (FR-007, Principle VII), 037. Each wording is pinned to its version: changing any of these words without a new
// SHARING_WORDING_VERSION must fail here, and every version an installed build can still show keeps its test.

const priya = { firstName: "Priya", lastName: "Ortega", isMe: true };
const sam = { firstName: "Sam", lastName: "Ortega", isMe: false };
const jo = { firstName: "Jo", lastName: "Lee", isMe: false };
const ORG = "Boerne Youth Chargers";

describe("sharing wording versions [037 A4]", () => {
  it("v2 is current; v1 and v2 are the accepted ones", () => {
    expect(SHARING_WORDING_VERSION).toBe("registration.sharing.v2");
    expect(ACCEPTED_SHARING_VERSIONS).toEqual([
      "registration.sharing.v1",
      "registration.sharing.v2",
    ]);
  });
});

describe("registration.sharing.v2", () => {
  const words = (guardians: (typeof priya)[], childFirstName = "Leo") =>
    sharingWording({ childFirstName, orgName: ORG, guardians });

  it("two guardians, the reader first", () => {
    expect(words([priya, sam])).toEqual({
      heading: "What Boerne Youth Chargers will see",
      child: "Leo’s name, birth date and grade",
      guardians: [
        { name: "Priya Ortega (you)", detail: "Name, phone and email" },
        { name: "Sam Ortega", detail: "Name, phone and email" },
      ],
      closing: "Nothing else on Leo’s profile is shared.",
    });
  });
  it("one guardian", () => {
    expect(words([priya], "Mia").guardians).toEqual([
      { name: "Priya Ortega (you)", detail: "Name, phone and email" },
    ]);
  });
  it("three guardians in the order given, '(you)' once and only on the reader", () => {
    expect(words([sam, priya, jo]).guardians.map((g) => g.name)).toEqual([
      "Sam Ortega",
      "Priya Ortega (you)",
      "Jo Lee",
    ]);
  });
});

describe("registration.sharing.v1 stays as installed builds show it", () => {
  const lines = (guardians: (typeof priya)[]) =>
    sharingLinesV1({ childFirstName: "Leo", orgName: ORG, guardians });

  it("two guardians: exactly the four lines of v1", () => {
    expect(lines([priya, sam])).toEqual([
      "Boerne Youth Chargers will see:",
      "Leo’s name, birth date and grade",
      "The name, phone and email of You (Priya Ortega) and Sam Ortega",
      "Nothing else on Leo’s profile is shared.",
    ]);
  });
  it("one guardian, and three", () => {
    expect(lines([priya])[2]).toBe("The name, phone and email of You (Priya Ortega)");
    expect(lines([priya, sam, jo])[2]).toBe(
      "The name, phone and email of You (Priya Ortega), Sam Ortega and Jo Lee",
    );
  });
});

describe("likelyGrades: three grades near the child's age [037 A2]", () => {
  it.each([
    [8, ["2", "3", "4"]],
    [6, ["k", "1", "2"]],
    [5, ["pre_k", "k", "1"]],
    [4, ["pre_k", "k", "1"]],
    [0, ["pre_k", "k", "1"]],
    [15, ["9", "10", "11"]],
    [16, ["10", "11", "12"]],
    [17, ["10", "11", "12"]],
    [25, ["10", "11", "12"]],
  ])("age %i", (age, grades) => {
    expect(likelyGrades(age)).toEqual(grades);
  });
  it("is always three in a row of the school grades, never 'not in school'", () => {
    for (let age = 0; age <= 30; age++) {
      const got = likelyGrades(age);
      const at = SCHOOL_GRADES.indexOf(got[0] as (typeof SCHOOL_GRADES)[number]);
      expect(got).toEqual(SCHOOL_GRADES.slice(at, at + 3));
      expect(got).toHaveLength(3);
      expect(got).not.toContain("not_in_school");
    }
  });
});
