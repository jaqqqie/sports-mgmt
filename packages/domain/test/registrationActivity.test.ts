import { describe, expect, it } from "vitest";
import { activityLines } from "../src/activity.js";
import { orgActivitySentence } from "../src/orgActivity.js";

// 009 (T011; FR-020, data-model §4 "Audit and activity", research R13). The input key `registration` mirrors the contract's
// `ActivityItem.registration` and `OrgActivityItem.registration` (contracts/api.md "Changed schemas"); the domain package is structurally typed.
// Names come from the payload snapshot. Both functions keep their `default` ("made a change"): none of the new actions may reach it.

const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
const you = { kind: "adult", name: "Dana Whitfield", isMe: true } as const;
const ORG = { orgName: "Boerne Youth Chargers" };
const season = { name: "Fall 2027" };
const reg = (
  over: Partial<{
    childName: string | null;
    divisionName: string | null;
    fromDivisionName: string | null;
    closeDate: string | null;
  }> = {},
) => ({
  childName: null,
  divisionName: null,
  fromDivisionName: null,
  closeDate: null,
  ...over,
});

describe("org activity, the eight registration actions [FR-020, data-model §4]", () => {
  it("registration_window.opened, with and without a close date", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration_window.opened",
          season,
          registration: reg({ closeDate: "2027-07-15" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield opened registration for Fall 2027, closing Jul 15, 2027");
    expect(
      orgActivitySentence(
        { actor: dana, action: "registration_window.opened", season, registration: reg() },
        ORG,
      ),
    ).toBe("Dana Whitfield opened registration for Fall 2027");
  });
  it("registration_window.closed", () => {
    expect(
      orgActivitySentence(
        { actor: dana, action: "registration_window.closed", season, registration: reg() },
        ORG,
      ),
    ).toBe("Dana Whitfield closed registration for Fall 2027");
  });
  it("registration_window.close_date_changed: to a date, and removed", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration_window.close_date_changed",
          season,
          registration: reg({ closeDate: "2027-07-20" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield changed the registration close date for Fall 2027 to Jul 20, 2027");
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration_window.close_date_changed",
          season,
          registration: reg({ closeDate: null }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield removed the registration close date for Fall 2027");
  });
  it("registration.created: in a division, and needing a division (the spec's example, by a guardian)", () => {
    const priya = { kind: "adult", name: "Priya Ortega", isMe: false } as const;
    expect(
      orgActivitySentence(
        {
          actor: priya,
          action: "registration.created",
          season,
          registration: reg({ childName: "Leo Ortega", divisionName: "3rd–4th" }),
        },
        ORG,
      ),
    ).toBe("Priya Ortega registered Leo Ortega in 3rd–4th");
    expect(
      orgActivitySentence(
        {
          actor: priya,
          action: "registration.created",
          season,
          registration: reg({ childName: "Mia Castillo" }),
        },
        ORG,
      ),
    ).toBe("Priya Ortega registered Mia Castillo for Fall 2027, needing a division");
  });
  it("registration.withdrawn", () => {
    const sam = { kind: "adult", name: "Sam Ortega", isMe: false } as const;
    expect(
      orgActivitySentence(
        {
          actor: sam,
          action: "registration.withdrawn",
          season,
          registration: reg({ childName: "Sofia Ortega" }),
        },
        ORG,
      ),
    ).toBe("Sam Ortega withdrew Sofia Ortega from Fall 2027");
  });
  it("registration.placed (the spec's example) and registration.moved", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.placed",
          season,
          registration: reg({ childName: "Mia Castillo", divisionName: "6th" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield placed Mia Castillo in 6th");
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.moved",
          season,
          registration: reg({
            childName: "Leo Ortega",
            fromDivisionName: "3rd–4th",
            divisionName: "5th",
          }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield moved Leo Ortega from 3rd–4th to 5th");
  });
  it("registration.removed", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.removed",
          season,
          registration: reg({ childName: "Sofia Ortega" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield removed Sofia Ortega’s registration for Fall 2027");
  });
  it("the reader's own action reads 'You …' (org style)", () => {
    expect(
      orgActivitySentence(
        {
          actor: you,
          action: "registration.placed",
          season,
          registration: reg({ childName: "Mia Castillo", divisionName: "6th" }),
        },
        ORG,
      ),
    ).toBe("You placed Mia Castillo in 6th");
    expect(
      orgActivitySentence(
        { actor: you, action: "registration_window.closed", season, registration: reg() },
        ORG,
      ),
    ).toBe("You closed registration for Fall 2027");
  });
  it("no new action falls to the default", () => {
    for (const action of [
      "registration_window.opened",
      "registration_window.closed",
      "registration_window.close_date_changed",
      "registration.created",
      "registration.withdrawn",
      "registration.placed",
      "registration.moved",
      "registration.removed",
    ])
      expect(
        orgActivitySentence(
          {
            actor: dana,
            action,
            season,
            registration: reg({ childName: "A B", divisionName: "D", fromDivisionName: "E" }),
          },
          ORG,
        ),
      ).not.toMatch(/made a change/);
  });
  it("never prints a date of birth, contact or grade: the sentences carry names and divisions only", () => {
    const s = orgActivitySentence(
      {
        actor: dana,
        action: "registration.created",
        season,
        registration: reg({ childName: "Leo Ortega", divisionName: "3rd–4th" }),
      },
      ORG,
    );
    expect(s).toBe("Dana Whitfield registered Leo Ortega in 3rd–4th");
    expect(s).not.toMatch(/\d{4}-\d{2}-\d{2}|@|\+1/);
  });
});

describe("child activity, the five registration actions [FR-020, data-model §4, 001 wording style]", () => {
  const reg1 = {
    orgName: "Boerne Youth Chargers",
    seasonName: "Fall 2027",
    divisionName: "3rd–4th" as string | null,
    fromDivisionName: null as string | null,
  };
  const priya = { kind: "adult", name: "Priya Ortega", isMe: true } as const;
  const priyaToSam = { kind: "adult", name: "Priya Ortega", isMe: false } as const;
  const org = { kind: "org", name: "Boerne Youth Chargers" } as const;

  it("registration.created: 'You …' for the registering guardian, the name for the others (the spec's examples)", () => {
    expect(
      activityLines(
        { actor: priya, action: "registration.created", registration: reg1 },
        { childName: "Leo" },
      ),
    ).toEqual(["You registered Leo for Fall 2027 with Boerne Youth Chargers"]);
    expect(
      activityLines(
        { actor: priyaToSam, action: "registration.created", registration: reg1 },
        { childName: "Leo" },
      ),
    ).toEqual(["Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers"]);
  });
  it("registration.withdrawn", () => {
    expect(
      activityLines(
        {
          actor: { kind: "adult", name: "Sam Ortega", isMe: false },
          action: "registration.withdrawn",
          registration: reg1,
        },
        { childName: "Sofia" },
      ),
    ).toEqual(["Sam Ortega withdrew Sofia from Fall 2027 with Boerne Youth Chargers"]);
  });
  it("registration.placed and registration.moved: the actor is the org, never an admin's name", () => {
    expect(
      activityLines(
        { actor: org, action: "registration.placed", registration: reg1 },
        { childName: "Mia" },
      ),
    ).toEqual(["Boerne Youth Chargers placed Mia in 3rd–4th for Fall 2027"]);
    expect(
      activityLines(
        {
          actor: org,
          action: "registration.moved",
          registration: { ...reg1, divisionName: "5th", fromDivisionName: "3rd–4th" },
        },
        { childName: "Leo" },
      ),
    ).toEqual(["Boerne Youth Chargers moved Leo to 5th for Fall 2027"]);
  });
  it("registration.removed uses the possessive, as 001 does (Sofia’s)", () => {
    expect(
      activityLines(
        { actor: org, action: "registration.removed", registration: reg1 },
        { childName: "Sofia" },
      ),
    ).toEqual(["Boerne Youth Chargers removed Sofia’s registration for Fall 2027"]);
    expect(
      activityLines(
        { actor: org, action: "registration.removed", registration: reg1 },
        { childName: "Lucas" },
      ),
    ).toEqual(["Boerne Youth Chargers removed Lucas’ registration for Fall 2027"]);
  });
  it("no new action falls to the default", () => {
    for (const action of [
      "registration.created",
      "registration.withdrawn",
      "registration.placed",
      "registration.moved",
      "registration.removed",
    ])
      for (const actor of [priya, org])
        expect(
          activityLines({ actor, action, registration: reg1 }, { childName: "Leo" }).join(" "),
        ).not.toMatch(/made a change/);
  });
});
