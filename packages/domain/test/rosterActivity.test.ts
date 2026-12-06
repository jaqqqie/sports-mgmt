import { describe, expect, it } from "vitest";
import { activityLines } from "../src/activity.js";
import { orgActivitySentence } from "../src/orgActivity.js";

// 010 (specs/010-rosters T004; FR-015, data-model §4 "Audit and activity", contracts/api.md "Wording"). The input key `registration`
// mirrors the contract's `ActivityItem.registration` and `OrgActivityItem.registration` with the two new nullable fields `teamName` and
// `fromTeamName`; the domain package is structurally typed. Names come from the payload snapshot. Both functions keep their `default`
// ("made a change"): none of the three new actions may reach it.

const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
const you = { kind: "adult", name: "Dana Whitfield", isMe: true } as const;
const ORG = { orgName: "Boerne Youth Chargers" };
const season = { name: "Fall 2027" };
const orgReg = (over: Record<string, string | null> = {}) => ({
  childName: null,
  divisionName: null,
  fromDivisionName: null,
  closeDate: null,
  teamName: null,
  fromTeamName: null,
  ...over,
});
const org = { kind: "org", name: "Boerne Youth Chargers" } as const;
const childReg = (over: Record<string, string | null> = {}) => ({
  orgName: "Boerne Youth Chargers",
  seasonName: "Fall 2027",
  divisionName: null,
  fromDivisionName: null,
  teamName: null,
  fromTeamName: null,
  ...over,
});

describe("org activity, the three team actions [FR-015, spec US1-AS3/4/5]", () => {
  it("registration.team_put_on", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.team_put_on",
          season,
          registration: orgReg({ childName: "Zoe Martinez", teamName: "3rd–4th Navy" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield put Zoe Martinez on 3rd–4th Navy");
  });
  it("registration.team_moved names both teams", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.team_moved",
          season,
          registration: orgReg({
            childName: "Leo Ortega",
            fromTeamName: "3rd–4th Gold",
            teamName: "3rd–4th Navy",
          }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield moved Leo Ortega from 3rd–4th Gold to 3rd–4th Navy");
  });
  it("registration.team_taken_off names the team left", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.team_taken_off",
          season,
          registration: orgReg({ childName: "Ava Nguyen", teamName: "3rd–4th Navy" }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield took Ava Nguyen off 3rd–4th Navy");
  });
  it("the reader's own action reads 'You …' (FR-015)", () => {
    const base = { actor: you, season } as const;
    expect(
      orgActivitySentence(
        {
          ...base,
          action: "registration.team_put_on",
          registration: orgReg({ childName: "Zoe Martinez", teamName: "3rd–4th Navy" }),
        },
        ORG,
      ),
    ).toBe("You put Zoe Martinez on 3rd–4th Navy");
    expect(
      orgActivitySentence(
        {
          ...base,
          action: "registration.team_moved",
          registration: orgReg({
            childName: "Leo Ortega",
            fromTeamName: "3rd–4th Gold",
            teamName: "3rd–4th Navy",
          }),
        },
        ORG,
      ),
    ).toBe("You moved Leo Ortega from 3rd–4th Gold to 3rd–4th Navy");
    expect(
      orgActivitySentence(
        {
          ...base,
          action: "registration.team_taken_off",
          registration: orgReg({ childName: "Ava Nguyen", teamName: "3rd–4th Navy" }),
        },
        ORG,
      ),
    ).toBe("You took Ava Nguyen off 3rd–4th Navy");
  });
  it("none of the three falls to the default, even with every name missing", () => {
    for (const action of [
      "registration.team_put_on",
      "registration.team_moved",
      "registration.team_taken_off",
    ]) {
      expect(
        orgActivitySentence({ actor: dana, action, season, registration: orgReg() }, ORG),
      ).not.toMatch(/made a change/);
      expect(
        orgActivitySentence(
          {
            actor: dana,
            action,
            season,
            registration: orgReg({ childName: "A B", teamName: "T", fromTeamName: "U" }),
          },
          ORG,
        ),
      ).not.toMatch(/made a change/);
    }
  });
});

describe("child activity, the three team actions [FR-015: the notice sentences without the final period]", () => {
  const ctx = { childName: "Zoe" };
  it("registration.team_put_on", () => {
    expect(
      activityLines(
        {
          actor: org,
          action: "registration.team_put_on",
          registration: childReg({ teamName: "3rd–4th Navy" }),
        },
        ctx,
      ),
    ).toEqual(["Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027"]);
  });
  it("registration.team_moved", () => {
    expect(
      activityLines(
        {
          actor: org,
          action: "registration.team_moved",
          registration: childReg({ fromTeamName: "3rd–4th Gold", teamName: "3rd–4th Navy" }),
        },
        { childName: "Leo" },
      ),
    ).toEqual(["Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027"]);
  });
  it("registration.team_taken_off", () => {
    expect(
      activityLines(
        {
          actor: org,
          action: "registration.team_taken_off",
          registration: childReg({ teamName: "3rd–4th Navy" }),
        },
        { childName: "Ava" },
      ),
    ).toEqual(["Boerne Youth Chargers took Ava off 3rd–4th Navy for Fall 2027"]);
  });
  it("none of the three falls to the default", () => {
    for (const action of [
      "registration.team_put_on",
      "registration.team_moved",
      "registration.team_taken_off",
    ])
      for (const registration of [childReg(), childReg({ teamName: "T", fromTeamName: "U" }), null])
        expect(
          activityLines({ actor: org, action, registration }, ctx).join(" "),
          action,
        ).not.toMatch(/made a change/);
  });
});

describe("registration.moved with a team left [FR-007, US5-AS2]", () => {
  it("without fromTeamName both lines are 009's, unchanged", () => {
    expect(
      orgActivitySentence(
        {
          actor: dana,
          action: "registration.moved",
          season,
          registration: orgReg({
            childName: "Ella Brooks",
            fromDivisionName: "3rd–4th",
            divisionName: "K–2nd",
          }),
        },
        ORG,
      ),
    ).toBe("Dana Whitfield moved Ella Brooks from 3rd–4th to K–2nd");
    expect(
      activityLines(
        {
          actor: org,
          action: "registration.moved",
          registration: childReg({ divisionName: "K–2nd", fromDivisionName: "3rd–4th" }),
        },
        { childName: "Ella" },
      ),
    ).toEqual(["Boerne Youth Chargers moved Ella to K–2nd for Fall 2027"]);
  });
  it("with fromTeamName the child's line starts with 009's and says Ella is no longer on that team (the note)", () => {
    const lines = activityLines(
      {
        actor: org,
        action: "registration.moved",
        registration: childReg({
          divisionName: "K–2nd",
          fromDivisionName: "3rd–4th",
          fromTeamName: "3rd–4th Navy",
        }),
      },
      { childName: "Ella" },
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Boerne Youth Chargers moved Ella to K–2nd for Fall 2027");
    expect(lines[0]).toContain("Ella is no longer on 3rd–4th Navy");
    expect(lines[0]).not.toMatch(/made a change/);
  });
});
