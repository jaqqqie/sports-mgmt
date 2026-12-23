/**
 * 048 A5: the sending and the opening each have a line in the child's and the club's Activity.
 */
import { describe, expect, it } from "vitest";
import { activityLines } from "../src/activity.js";
import { orgActivitySentence } from "../src/orgActivity.js";

const actor = { kind: "adult", name: "Luis Ortega", isMe: false } as const;
const ACTIONS = ["registration.emergency_sent", "registration.emergency_opened"] as const;
const registration = {
  orgName: "Boerne Youth Chargers",
  seasonName: "Fall 2027",
  childName: "Ava Nguyen",
  teamName: "Navy",
  divisionName: null,
  fromDivisionName: null,
  closeDate: null,
  openedAt: "2027-09-01T17:00:00.000Z",
};

describe("emergency details in Activity", () => {
  it.each(ACTIONS)("%s has its own line for the family", (action) => {
    const line = activityLines({ actor, action, registration }, { childName: "Ava" }).join(" ");
    expect(line).toContain("Luis Ortega");
    expect(line).toContain("Ava");
    expect(line).not.toMatch(/made a change|removed/);
  });

  it.each(ACTIONS)("%s has its own line for the club", (action) => {
    const line = orgActivitySentence(
      { actor, action, season: { name: "Fall 2027" }, registration },
      { orgName: "Boerne Youth Chargers" },
    );
    expect(line).toContain("Luis Ortega");
    expect(line).toContain("Ava Nguyen");
    expect(line).not.toMatch(/made a change/);
  });

  it("tells a sending from an opening", () => {
    const [sent, opened] = ACTIONS.map((action) =>
      activityLines({ actor, action, registration }, { childName: "Ava" }).join(" "),
    );
    expect(sent).not.toBe(opened);
  });
});

describe("an opening sent later", () => {
  const action = "registration.emergency_opened";
  const lines = (at: string) => [
    activityLines({ actor, action, registration, at }, { childName: "Ava" }).join(" "),
    orgActivitySentence({ actor, action, registration, at }),
  ];

  it("says when it happened, and only then", () => {
    const soon = lines("2027-09-01T17:00:30.000Z");
    const later = lines("2027-09-03T17:00:00.000Z");
    for (const i of [0, 1]) {
      expect(later[i]).toMatch(/Sep 1 at \d/);
      expect(soon[i]).not.toMatch(/Sep 1/);
    }
  });
});
