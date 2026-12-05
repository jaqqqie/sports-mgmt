import { describe, expect, it } from "vitest";
import { SHARING_WORDING_VERSION, sharingLines } from "../src/registration.js";

// 009 (T011; FR-007, Principle VII, research R15, contracts/api.md "sharingLines"). The wording is pinned to its version:
// changing any of these lines without a new SHARING_WORDING_VERSION must fail here. If the text has to change, add
// "registration.sharing.v2" and keep a test for v1's text.

const priya = { firstName: "Priya", lastName: "Ortega", isMe: true };
const sam = { firstName: "Sam", lastName: "Ortega", isMe: false };

describe("sharing wording registration.sharing.v1 [FR-007, Principle VII]", () => {
  it("the version is registration.sharing.v1", () => {
    expect(SHARING_WORDING_VERSION).toBe("registration.sharing.v1");
  });
  it("two guardians, the reader first: exactly the four lines of v1", () => {
    expect(
      sharingLines({
        childFirstName: "Leo",
        orgName: "Boerne Youth Chargers",
        guardians: [priya, sam],
      }),
    ).toEqual([
      "Boerne Youth Chargers will see:",
      "Leo’s name, birth date and grade",
      "The name, phone and email of You (Priya Ortega) and Sam Ortega",
      "Nothing else on Leo’s profile is shared.",
    ]);
  });
  it("one guardian (the reader)", () => {
    expect(
      sharingLines({
        childFirstName: "Mia",
        orgName: "Boerne Youth Chargers",
        guardians: [priya],
      })[2],
    ).toBe("The name, phone and email of You (Priya Ortega)");
  });
  it("the other guardian is named, never 'You' [FR-007: naming the child and each guardian]", () => {
    const lines = sharingLines({
      childFirstName: "Leo",
      orgName: "Boerne Youth Chargers",
      guardians: [
        { ...sam, isMe: true },
        { ...priya, isMe: false },
      ],
    });
    expect(lines[2]).toBe("The name, phone and email of You (Sam Ortega) and Priya Ortega");
  });
  it("three guardians: every one is named, and 'You' appears once", () => {
    const lines = sharingLines({
      childFirstName: "Leo",
      orgName: "X",
      guardians: [priya, sam, { firstName: "Jo", lastName: "Lee", isMe: false }],
    });
    expect(lines[2]).toContain("You (Priya Ortega)");
    expect(lines[2]).toContain("Sam Ortega");
    expect(lines[2]).toContain("Jo Lee");
    expect(lines[2]?.match(/You/g)).toHaveLength(1);
  });
  it("says nothing about what is NOT shared beyond the pinned last line (no preferred name, relationship or other children)", () => {
    const text = sharingLines({ childFirstName: "Leo", orgName: "X", guardians: [priya] }).join(
      "\n",
    );
    expect(text).not.toMatch(/preferred|relationship|other child|medical/i);
  });
});
