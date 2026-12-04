import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";

// 008a (specs/008-league-layer T017; data-model §3 "Activity sentences", spec US2-AS1..AS3).
// The actor is written "Sports app team" exactly as the spec words the three sentences (no leading "The", unlike the 002 sentences that use
// OPERATOR_NAME = "The Sports app team"). If the spec's wording is meant to follow OPERATOR_NAME, change TEAM here, in one place.
const TEAM = "The Sports app team";
const operator = { kind: "operator" } as const;

const league = (
  before: string | null,
  after: string | null,
  ctx: { orgName?: string } = { orgName: "Wimberley Youth Football" },
) =>
  orgActivitySentence(
    {
      actor: operator,
      action: "org.league_changed",
      changes: [{ field: "league", before, after }],
    },
    ctx,
  );

describe("org.league_changed sentences [US2-AS1, AS2, AS3, FR-006]", () => {
  it("added: no league before", () => {
    expect(league(null, "Central Texas Youth Football League")).toBe(
      `${TEAM} added Wimberley Youth Football to Central Texas Youth Football League`,
    );
  });
  it("taken out: no league after", () => {
    expect(
      league("Hill Country Youth Football and Cheer", null, {
        orgName: "Kerrville Youth Football",
      }),
    ).toBe(`${TEAM} took Kerrville Youth Football out of Hill Country Youth Football and Cheer`);
  });
  it("moved: both leagues", () => {
    expect(
      league("Central Texas Youth Football League", "Hill Country Youth Football and Cheer", {
        orgName: "Round Rock Youth Football",
      }),
    ).toBe(
      `${TEAM} moved Round Rock Youth Football from Central Texas Youth Football League to Hill Country Youth Football and Cheer`,
    );
  });
  it("uses the caller's org name, whichever org it is", () => {
    expect(league(null, "A League", { orgName: "Chargers" })).toBe(
      `${TEAM} added Chargers to A League`,
    );
  });
  it("reads a missing before or after as no league, like null", () => {
    expect(
      orgActivitySentence(
        {
          actor: operator,
          action: "org.league_changed",
          changes: [{ field: "league", after: "A League" }],
        },
        { orgName: "Chargers" },
      ),
    ).toBe(`${TEAM} added Chargers to A League`);
  });
  it("never prints null, undefined, an empty bracket or a placeholder", () => {
    for (const s of [league(null, "L"), league("L", null), league("L", "M")]) {
      expect(s).not.toMatch(/null|undefined|\(\)|\[\]|No league/);
    }
  });
  it("the 002 sentences are unchanged (the operator is still 'The Sports app team' there)", () => {
    expect(
      orgActivitySentence({ actor: operator, action: "org.created" }, { orgName: "Chargers" }),
    ).toBe("The Sports app team created Chargers");
  });
});
