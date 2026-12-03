import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";

const ctx = { orgName: "Chargers" };

// ===================================================================================================================
// 007 (specs/007-office-staff, T036; data-model §5, FR-015). Shapes chosen by the tester and pinned here for the CD lane (T039):
//   item.staff.roles  : readonly { key; label; scope: "org" | "team" }[]   the roles the entry ended, in role order (staff.removed written by Remove from staff)
//   item.staff.teams  : readonly { name; roleKey? }[]                        roleKey says which role a team belongs to; absent (006 entries) = the single role
// A 006 entry (staff.removed with one `role`, no `roles`) renders exactly as before.
// ===================================================================================================================
describe("007 office staff sentences [FR-015, data-model §5]", () => {
  const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
  const danaMe = { kind: "adult", name: "Dana Whitfield", isMe: true } as const;
  const s = (i: Parameters<typeof orgActivitySentence>[0]) => orgActivitySentence(i, ctx);
  const registrar = { key: "registrar", label: "Registrar", scope: "org" as const };
  const treasurer = { key: "treasurer", label: "Treasurer", scope: "org" as const };
  const coachRole = { key: "coach", label: "Coach", scope: "team" as const };
  const staff = (over: Record<string, unknown> = {}) => ({
    role: { key: "registrar", label: "Registrar" },
    position: null,
    swappedWith: null,
    teams: [],
    noTeam: false,
    isAdminRole: false,
    hasPositions: false,
    scope: "org" as "org" | "team",
    ...over,
  });
  const priya = { name: "Priya Natarajan" };
  const k2 = { name: "K–2nd Navy", roleKey: "coach" };

  describe("staff.role_removed: Remove as <role>", () => {
    it("an org-wide role names no team", () => {
      expect(s({ actor: dana, subject: priya, action: "staff.role_removed", staff: staff() })).toBe(
        "Dana Whitfield removed Priya Natarajan as registrar",
      );
      expect(
        s({
          actor: danaMe,
          subject: { name: "Tom Becker" },
          action: "staff.role_removed",
          staff: staff({ role: { key: "treasurer", label: "Treasurer" } }),
        }),
      ).toBe("You removed Tom Becker as treasurer");
    });
    it("a team role names the teams it ended: (was coach of K–2nd Navy)", () => {
      expect(
        s({
          actor: dana,
          subject: priya,
          action: "staff.role_removed",
          staff: staff({
            role: { key: "coach", label: "Coach" },
            hasPositions: true,
            scope: "team",
            teams: [{ name: "K–2nd Navy" }],
          }),
        }),
      ).toBe("Dana Whitfield removed Priya Natarajan as coach (was coach of K–2nd Navy)");
    });
    it("two teams are joined with 'and'; a team role with no team has no parenthesis", () => {
      const coach = { role: { key: "coach", label: "Coach" }, hasPositions: true, scope: "team" };
      expect(
        s({
          actor: dana,
          subject: priya,
          action: "staff.role_removed",
          staff: staff({ ...coach, teams: [{ name: "3rd–4th Gold" }, { name: "5th Navy" }] }),
        }),
      ).toBe(
        "Dana Whitfield removed Priya Natarajan as coach (was coach of 3rd–4th Gold and 5th Navy)",
      );
      expect(
        s({ actor: dana, subject: priya, action: "staff.role_removed", staff: staff(coach) }),
      ).toBe("Dana Whitfield removed Priya Natarajan as coach");
    });
    it("without a subject: someone", () => {
      expect(s({ actor: dana, action: "staff.role_removed", staff: staff() })).toBe(
        "Dana Whitfield removed someone as registrar",
      );
    });
    it("renders without 'undefined' or 'null' for every actor kind", () => {
      for (const actor of [dana, { kind: "operator" }, { kind: "system" }] as const) {
        expect(
          s({ actor, subject: priya, action: "staff.role_removed", staff: staff() }),
        ).not.toMatch(/undefined|null|made a change/);
      }
    });
  });

  describe("staff.removed with roles[]: Remove from staff", () => {
    const removed = (roles: unknown[], teams: unknown[] = []) =>
      s({
        actor: dana,
        subject: priya,
        action: "staff.removed",
        staff: staff({ roles, teams }),
      });
    it("one org-wide role is the 006 line: (was registrar)", () => {
      expect(removed([registrar])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was registrar)",
      );
      expect(removed([treasurer])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was treasurer)",
      );
    });
    it("one team role is the 006 line: (was coach of A and B)", () => {
      expect(
        removed(
          [coachRole],
          [
            { name: "3rd–4th Gold", roleKey: "coach" },
            { name: "5th Navy", roleKey: "coach" },
          ],
        ),
      ).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was coach of 3rd–4th Gold and 5th Navy)",
      );
      expect(removed([coachRole])).toBe("Dana Whitfield removed Priya Natarajan from staff");
    });
    it("two roles read '(was registrar, and coach of K–2nd Navy)'", () => {
      expect(removed([registrar, coachRole], [k2])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was registrar, and coach of K–2nd Navy)",
      );
    });
    it("three roles read 'A, B, and C'", () => {
      expect(removed([registrar, treasurer, coachRole], [k2])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was registrar, treasurer, and coach of K–2nd Navy)",
      );
    });
    it("a team role with no teams is bare in the list; an org-wide pair has no 'of'", () => {
      expect(removed([registrar, coachRole])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was registrar, and coach)",
      );
      expect(removed([registrar, treasurer])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was registrar, and treasurer)",
      );
    });
    it("each team is joined to ITS role: two team roles with their own teams", () => {
      const manager = { key: "team_manager", label: "Team manager", scope: "team" as const };
      expect(
        removed(
          [coachRole, manager],
          [
            { name: "K–2nd Navy", roleKey: "coach" },
            { name: "5th Navy", roleKey: "team_manager" },
            { name: "6th Navy", roleKey: "coach" },
          ],
        ),
      ).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was coach of K–2nd Navy and 6th Navy, and team manager of 5th Navy)",
      );
    });
    it("roles are rendered in the order given (the database writes them in role order)", () => {
      expect(removed([treasurer, registrar])).toBe(
        "Dana Whitfield removed Priya Natarajan from staff (was treasurer, and registrar)",
      );
    });
  });

  describe("006 entries are unchanged", () => {
    it("staff.removed with a single `role` and no `roles` reads as in 006", () => {
      expect(
        s({
          actor: dana,
          subject: { name: "Ray Dawson" },
          action: "staff.removed",
          staff: staff({
            role: { key: "coach", label: "Coach" },
            hasPositions: true,
            scope: "team",
            teams: [{ name: "3rd–4th Gold" }, { name: "5th Navy" }],
          }),
        }),
      ).toBe(
        "Dana Whitfield removed Ray Dawson from staff (was coach of 3rd–4th Gold and 5th Navy)",
      );
      expect(
        s({ actor: dana, subject: { name: "Pat Lee" }, action: "staff.removed", staff: staff() }),
      ).toBe("Dana Whitfield removed Pat Lee from staff (was registrar)");
      expect(
        s({
          actor: dana,
          subject: { name: "Cody Webb" },
          action: "staff.removed",
          staff: staff({ role: { key: "coach", label: "Coach" }, scope: "team", teams: [] }),
        }),
      ).toBe("Dana Whitfield removed Cody Webb from staff");
    });
    it("the org-wide invite and join lines read with the role's label", () => {
      expect(
        s({
          actor: dana,
          subject: { name: "Jordan Ellis" },
          action: "admin_invite.created",
          staff: staff(),
        }),
      ).toBe("Dana Whitfield invited Jordan Ellis to be registrar");
      expect(
        s({
          actor: dana,
          subject: { name: "Jordan Ellis" },
          action: "admin_invite.confirmed",
          staff: staff(),
        }),
      ).toBe("Jordan Ellis joined as registrar");
      expect(
        s({
          actor: dana,
          subject: { name: "Jordan Ellis" },
          action: "admin_invite.revoked",
          staff: staff(),
        }),
      ).toBe("Dana Whitfield cancelled the registrar invite for Jordan Ellis");
    });
  });

  describe("[US1-7] closed as already held", () => {
    it("a registrar who opens a registrar invite 'was already a registrar', never 'an admin'", () => {
      const line = s({
        actor: { kind: "adult", name: "Priya Natarajan", isMe: false },
        action: "admin_invite.closed_already_admin",
        staff: staff(),
      });
      expect(line).toMatch(/already a registrar/);
      expect(line).not.toMatch(/admin/);
      expect(line).toMatch(/^Priya Natarajan /);
    });
    it("an admin invite still reads 002's sentence", () => {
      expect(s({ actor: dana, action: "admin_invite.closed_already_admin" })).toBe(
        "Dana Whitfield opened an admin invite and was already an admin",
      );
    });
  });
});

describe("007 cross-org MFA masking (T059)", () => {
  it("an actor from another organization reads as 'An admin of another organization'", () => {
    expect(
      orgActivitySentence(
        {
          actor: { kind: "elsewhere" },
          action: "admin.mfa_reset",
          subject: { name: "Tom Becker" },
          method: "co_admin",
        },
        { orgName: "Chargers" },
      ),
    ).toBe("An admin of another organization reset the second sign-in step for Tom Becker");
  });
});
