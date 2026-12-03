import { describe, expect, it } from "vitest";
import {
  myTeamCaption,
  personRolesLine,
  personTeamsLine,
  pickStaffSeason,
  positionPhrase,
  removeFromStaffMessage,
  STAFF_LIMITS,
  staffRowText,
  teamsWithout,
  withArticle,
} from "../src/staff.js";

const admin = {
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  isAdmin: true,
  positions: null,
};
const coach = {
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
};
const manager = {
  key: "team_manager",
  label: "Team manager",
  pluralLabel: "Team managers",
  isAdmin: false,
  positions: null,
};
const roles = [admin, coach, manager];

describe("STAFF_LIMITS [FR-011, FR-012]", () => {
  it("pins the two limits", () => {
    expect(STAFF_LIMITS).toEqual({ maxPerTeam: 6, maxStaffAndInvites: 100 });
  });
});

describe("pickStaffSeason [FR-015]", () => {
  const spring = { id: "spring", startDate: "2027-03-01", endDate: "2027-05-31" };
  const fall = { id: "fall", startDate: "2027-08-15", endDate: "2027-11-30" };
  const winter = { id: "winter", startDate: "2028-01-10", endDate: "2028-02-28" };
  const all = [spring, fall, winter];
  it("takes the season whose dates include today (ends inclusive)", () => {
    expect(pickStaffSeason(all, "2027-09-01")?.id).toBe("fall");
    expect(pickStaffSeason(all, "2027-08-15")?.id).toBe("fall");
    expect(pickStaffSeason(all, "2027-11-30")?.id).toBe("fall");
  });
  it("between seasons takes the soonest upcoming", () => {
    expect(pickStaffSeason(all, "2027-06-15")?.id).toBe("fall");
    expect(pickStaffSeason(all, "2027-12-15")?.id).toBe("winter");
  });
  it("before every season takes the soonest; after every season the most recently ended", () => {
    expect(pickStaffSeason(all, "2026-01-01")?.id).toBe("spring");
    expect(pickStaffSeason(all, "2028-06-01")?.id).toBe("winter");
  });
  it("leaves archived seasons out; none gives null", () => {
    expect(pickStaffSeason([{ ...fall, archived: { at: "x" } }, spring], "2027-09-01")?.id).toBe(
      "spring",
    );
    expect(pickStaffSeason([{ ...fall, archived: true }], "2027-09-01")).toBeNull();
    expect(pickStaffSeason([], "2027-09-01")).toBeNull();
  });
});

describe("withArticle / positionPhrase", () => {
  it("a or an by first letter", () => {
    expect(withArticle("coach")).toBe("a coach");
    expect(withArticle("assistant")).toBe("an assistant");
    expect(withArticle("umpire")).toBe("an umpire");
  });
  it("the position's label, or the role's when it has no positions", () => {
    expect(positionPhrase(coach, "head")).toBe("head coach");
    expect(positionPhrase(coach, "assistant")).toBe("assistant");
    expect(positionPhrase(manager, null)).toBe("team manager");
  });
});

describe("staffRowText [FR-015]", () => {
  const base = { seasonId: "s", roleKey: "coach", count: 5, teamsWithout: 3 };
  it("the five forms", () => {
    expect(staffRowText(base, roles)).toBe("Staff · 5 coaches, 3 teams without a coach");
    expect(staffRowText({ ...base, teamsWithout: 0 }, roles)).toBe(
      "Staff · 5 coaches, every team has one",
    );
    expect(staffRowText({ ...base, count: 1, teamsWithout: 1 }, roles)).toBe(
      "Staff · 1 coach, 1 team without a coach",
    );
    expect(staffRowText({ ...base, count: 0 }, roles)).toBe("Staff · No coaches yet");
    expect(staffRowText({ ...base, seasonId: null }, roles)).toBe("Staff · No seasons yet");
  });
  it("uses another role's words (data, not code)", () => {
    expect(
      staffRowText({ ...base, roleKey: "team_manager", count: 2, teamsWithout: 1 }, roles),
    ).toBe("Staff · 2 team managers, 1 team without a team manager");
  });
});

describe("personRolesLine", () => {
  it("lists labels in the roles' order", () => {
    expect(personRolesLine([{ roleKey: "coach" }], roles)).toBe("Coach");
    expect(personRolesLine([{ roleKey: "coach" }, { roleKey: "org_admin" }], roles)).toBe(
      "Admin · Coach",
    );
  });
});

describe("personTeamsLine", () => {
  const a = (teamName: string, roleKey: string, position: "head" | "assistant" | null) => ({
    teamName,
    roleKey,
    position,
  });
  it("one position, two positions", () => {
    expect(
      personTeamsLine(
        {
          memberships: [{ roleKey: "coach" }],
          assignments: [a("3rd–4th Gold", "coach", "head"), a("5th Navy", "coach", "head")],
        },
        roles,
      ),
    ).toBe("Head coach, 3rd–4th Gold and 5th Navy");
    expect(
      personTeamsLine(
        {
          memberships: [{ roleKey: "coach" }],
          assignments: [a("3rd–4th Gold", "coach", "head"), a("5th Navy", "coach", "assistant")],
        },
        roles,
      ),
    ).toBe("Head coach, 3rd–4th Gold · Assistant, 5th Navy");
  });
  it("a role without positions uses its label", () => {
    expect(
      personTeamsLine(
        {
          memberships: [{ roleKey: "team_manager" }],
          assignments: [a("5th Navy", "team_manager", null)],
        },
        roles,
      ),
    ).toBe("Team manager, 5th Navy");
  });
  it("no team, and admin only", () => {
    expect(personTeamsLine({ memberships: [{ roleKey: "coach" }], assignments: [] }, roles)).toBe(
      "Coach · no team this season",
    );
    expect(
      personTeamsLine(
        { memberships: [{ roleKey: "org_admin" }, { roleKey: "coach" }], assignments: [] },
        roles,
      ),
    ).toBe("Coach · no team this season");
    expect(
      personTeamsLine({ memberships: [{ roleKey: "org_admin" }], assignments: [] }, roles),
    ).toBe("Admin");
  });
});

describe("teamsWithout [SI-17]", () => {
  const team = (id: string, staff: { roleKey: string }[] | null, archived: unknown = null) => ({
    id,
    name: id,
    archived,
    staff,
  });
  it("active teams with no member or invite in the role", () => {
    const season = {
      divisions: [
        { teams: [team("A", []), team("B", [{ roleKey: "coach" }])] },
        {
          teams: [
            team("C", [{ roleKey: "team_manager" }]),
            team("D", [], { at: "x" }),
            team("E", null),
          ],
        },
      ],
    };
    expect(teamsWithout(season, "coach").map((t) => t.id)).toEqual(["A", "C"]);
    expect(teamsWithout(season, "team_manager").map((t) => t.id)).toEqual(["A", "B"]);
  });
});

describe("myTeamCaption", () => {
  const row = (others: string[]) => ({
    role: { label: "Coach" },
    position: { label: "Head coach" },
    others: others.map((name) => ({ name })),
  });
  it("0, 1 and 2 others", () => {
    expect(myTeamCaption(row([]))).toBe("Head coach");
    expect(myTeamCaption(row(["Kendra Price"]))).toBe("Head coach · with Kendra Price");
    expect(
      myTeamCaption({
        ...row(["Luis Ortega", "Ray Dawson"]),
        position: { label: "Assistant" },
      }),
    ).toBe("Assistant · with Luis Ortega and Ray Dawson");
  });
  it("a role without positions shows the role label", () => {
    expect(myTeamCaption({ role: { label: "Team manager" }, position: null, others: [] })).toBe(
      "Team manager",
    );
  });
});

describe("removeFromStaffMessage [SI-20]", () => {
  it("0, 1 and 2 teams", () => {
    expect(removeFromStaffMessage("Ray Dawson", [])).toBe("Ray Dawson isn't on a team right now.");
    expect(removeFromStaffMessage("Ray Dawson", ["5th Navy"])).toBe(
      "Ray Dawson comes off 5th Navy.",
    );
    expect(removeFromStaffMessage("Ray Dawson", ["3rd–4th Gold", "5th Navy"])).toBe(
      "Ray Dawson comes off 3rd–4th Gold and 5th Navy.",
    );
  });
});
