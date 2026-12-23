// 046 (brief A5): each listing change says who made it public or private, or changed the town.
import { describe, expect, it } from "vitest";
import { leagueActivitySentence, orgActivitySentence } from "../src/index.js";

const actor = { kind: "adult" as const, name: "Carla Mendez", isMe: false };
const visibility = (before: string, after: string) => ({ field: "visibility", before, after });
const town = (before: string | null, after: string | null) => ({ field: "town", before, after });

describe("listing changes in activity", () => {
  const cases = [
    ["made public", [visibility("private", "public")], /public/],
    ["made private", [visibility("public", "private")], /private/],
    ["town changed", [town("Boerne, TX", "Comfort, TX")], /town to Comfort, TX/],
    ["town removed", [town("Boerne, TX", null)], /removed the town/],
    [
      "both",
      [visibility("private", "public"), town(null, "Boerne, TX")],
      /public and set the town to Boerne, TX/,
    ],
  ] as const;

  it.each(cases)("%s, in the club's and the league's activity", (_name, changes, expected) => {
    const sentences = [
      orgActivitySentence(
        { actor, action: "org.listing_changed", changes },
        { orgName: "Boerne Chargers" },
      ),
      leagueActivitySentence({ actor, action: "league.listing_changed", changes }),
    ];
    for (const s of sentences) {
      expect(s).toContain("Carla Mendez");
      expect(s).toMatch(expected);
    }
  });
});
