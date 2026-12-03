import { describe, expect, it } from "vitest";
import { officeRowText, personTeamsLine, teamRowSuffix } from "../src/staff.js";

/**
 * 007 (specs/007-office-staff, T028; research R11, contracts/api.md §3, spec US3-2 and US3-3). Names chosen by the tester and pinned here for the CD
 * lane (T031), written into the stage-4 notes:
 *
 *   officeRowText(person, role, roles): string
 *       the subtitle of a person's row in an ORG-WIDE role's card. `person`: { memberships: readonly { roleKey }[] } (active memberships, admin roles
 *       included); `role`: the role of the card (a RoleWords); `roles`: every role definition, in the roles' order.
 *   teamRowSuffix(person, roles): string
 *       what a TEAM-role row appends: "" or " · also registrar" (a leading " · "): the person's ORG-WIDE NON-ADMIN roles, lower case, joined with "and".
 *       Concatenated to personTeamsLine(...), it reads "Assistant, K–2nd Navy · also registrar".
 *
 * `RoleWords` gains `scope?: "org" | "team"` (from role data, never from a key); the tests below pass it on every role.
 * File: a new test file, not staff.test.ts, so 006's staff tests keep compiling and running while these names do not exist (T001).
 */
const admin = {
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  isAdmin: true,
  positions: null,
  scope: "org",
};
const registrar = {
  key: "registrar",
  label: "Registrar",
  pluralLabel: "Registrars",
  isAdmin: false,
  positions: null,
  scope: "org",
};
const treasurer = {
  key: "treasurer",
  label: "Treasurer",
  pluralLabel: "Treasurers",
  isAdmin: false,
  positions: null,
  scope: "org",
};
const coach = {
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  scope: "team",
};
const manager = {
  key: "team_manager",
  label: "Team manager",
  pluralLabel: "Team managers",
  isAdmin: false,
  positions: null,
  scope: "team",
};
// the roles' order: Admin, Registrar, Treasurer, Coach (sort_order 10, 12, 14, 20), then a platform-defined manager
const roles = [admin, registrar, treasurer, coach, manager];
const held = (...keys: string[]) => ({ memberships: keys.map((roleKey) => ({ roleKey })) });

describe("officeRowText [US3-2, R11]", () => {
  it("'Also a coach': the person's other non-admin roles, lower case with an article", () => {
    expect(officeRowText(held("registrar", "coach"), registrar, roles)).toBe("Also a coach");
  });
  it("'Also a coach · also an admin'", () => {
    expect(officeRowText(held("org_admin", "registrar", "coach"), registrar, roles)).toBe(
      "Also a coach · also an admin",
    );
  });
  it("'Also an admin' alone is capitalised", () => {
    expect(officeRowText(held("org_admin", "registrar"), registrar, roles)).toBe("Also an admin");
  });
  it("the role label when there is nothing else to say", () => {
    expect(officeRowText(held("treasurer"), treasurer, roles)).toBe("Treasurer");
    expect(officeRowText(held("registrar"), registrar, roles)).toBe("Registrar");
  });
  it("the card's own role is never listed as 'also'; each card reads the other roles", () => {
    expect(officeRowText(held("registrar", "treasurer"), registrar, roles)).toBe(
      "Also a treasurer",
    );
    expect(officeRowText(held("registrar", "treasurer"), treasurer, roles)).toBe(
      "Also a registrar",
    );
  });
  it("several other roles are joined with 'and', in the roles' order, whatever order the memberships come in", () => {
    expect(officeRowText(held("coach", "treasurer", "registrar"), registrar, roles)).toBe(
      "Also a treasurer and a coach",
    );
    expect(
      officeRowText(held("coach", "registrar", "org_admin", "treasurer"), registrar, roles),
    ).toBe("Also a treasurer and a coach · also an admin");
  });
  it("a role the platform defined later is read from its label, not its key", () => {
    expect(officeRowText(held("registrar", "team_manager"), registrar, roles)).toBe(
      "Also a team manager",
    );
  });
});

describe("teamRowSuffix [US3-3, R11]", () => {
  it("'· also registrar' after the team line: Assistant, K–2nd Navy · also registrar", () => {
    const person = {
      memberships: [{ roleKey: "registrar" }, { roleKey: "coach" }],
      assignments: [{ teamName: "K–2nd Navy", roleKey: "coach", position: "assistant" as const }],
    };
    expect(teamRowSuffix(person, roles)).toBe(" · also registrar");
    expect(`${personTeamsLine(person, roles)}${teamRowSuffix(person, roles)}`).toBe(
      "Assistant, K–2nd Navy · also registrar",
    );
  });
  it("two org-wide roles: 'also registrar and treasurer', in the roles' order", () => {
    expect(teamRowSuffix(held("treasurer", "coach", "registrar"), roles)).toBe(
      " · also registrar and treasurer",
    );
  });
  it("nothing for a coach with no org-wide role, for an admin (006), or for two team roles", () => {
    expect(teamRowSuffix(held("coach"), roles)).toBe("");
    expect(teamRowSuffix(held("org_admin", "coach"), roles)).toBe("");
    expect(teamRowSuffix(held("coach", "team_manager"), roles)).toBe("");
  });
  it("the org-wide test is the role's scope, not its name: a team-scoped role named like an office role is not listed", () => {
    const lookalike = { ...registrar, scope: "team" };
    expect(teamRowSuffix(held("registrar", "coach"), [admin, lookalike, treasurer, coach])).toBe(
      "",
    );
  });
});
