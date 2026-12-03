/**
 * T012 [US1-5, US4-3, FR-008, FR-016] noticeSentence for the office-staff notices (`@/features/notices/noticeText`, data-model §5, contracts §3).
 *  - staff_confirmed for an org-wide role: no team, "confirmed you as registrar of Boerne Youth Chargers." and, only when the role needs a
 *    second step (`params.needsMfa`), "You'll set up your second sign-in step next time you open Admin."
 *  - staff_role_removed (new kind): "Dana Whitfield removed you as registrar of Boerne Youth Chargers."
 *  - staff_removed with `roleLabel: null` (Remove from staff over several roles): the 006 line, no role.
 *  - staff_invite_rejected, org-wide: "Your registrar invite for Boerne Youth Chargers wasn't confirmed."
 * Pure function tests: no screen, no fake API. Params and kinds the contracts add in T006 are cast (`as never`) so the file compiles before then.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { noticeSentence } from "@/features/notices/noticeText";
import { notice } from "../fixtures";

const ORG = "Boerne Youth Chargers";
const staff = (kind: string, params: Record<string, unknown>): NoticeItem =>
  notice({
    kind: kind as never,
    audience: "subject",
    childId: null,
    organizationId: "0a000000-0000-4000-8000-000000000001",
    params: { actorName: "Dana Whitfield", orgName: ORG, isAdminRole: false, ...params } as never,
    target: { type: "none" },
  });

describe("[US1-5, FR-008] staff_confirmed for an org-wide role", () => {
  it("names the role and the org, and the second step when the role needs it", () => {
    expect(
      noticeSentence(
        staff("staff_confirmed", {
          roleLabel: "Registrar",
          needsMfa: true,
          scope: "org",
          position: null,
        }),
      ),
    ).toBe(
      "Dana Whitfield confirmed you as registrar of Boerne Youth Chargers. You'll set up your second sign-in step next time you open Admin.",
    );
  });

  it("a treasurer reads the same with its own label", () => {
    expect(
      noticeSentence(
        staff("staff_confirmed", {
          roleLabel: "Treasurer",
          needsMfa: true,
          scope: "org",
          position: null,
        }),
      ),
    ).toBe(
      "Dana Whitfield confirmed you as treasurer of Boerne Youth Chargers. You'll set up your second sign-in step next time you open Admin.",
    );
  });

  it("without needsMfa there is no second-step sentence (the role's data decides, not its name)", () => {
    const s = noticeSentence(
      staff("staff_confirmed", {
        roleLabel: "Registrar",
        needsMfa: false,
        scope: "org",
        position: null,
      }),
    );
    expect(s).toBe("Dana Whitfield confirmed you as registrar of Boerne Youth Chargers.");
    expect(s).not.toMatch(/second sign-in/);
  });

  it("never says 'not on a team yet' and never calls the person an admin", () => {
    const s = noticeSentence(
      staff("staff_confirmed", {
        roleLabel: "Registrar",
        needsMfa: true,
        scope: "org",
        position: null,
      }),
    );
    expect(s).not.toMatch(/team/i);
    expect(s).not.toMatch(/admin of|an admin/i);
  });

  it("a team role is unchanged (006): the team and season, no second-step sentence", () => {
    expect(
      noticeSentence(
        staff("staff_confirmed", {
          roleLabel: "Coach",
          teamName: "3rd–4th White",
          seasonName: "Fall 2027",
          positionLabel: "Head coach",
          position: "head",
        }),
      ),
    ).toBe("Dana Whitfield confirmed you as head coach of 3rd–4th White (Fall 2027).");
  });
});

describe("[US4-3, FR-012] staff_role_removed (Remove as <role>)", () => {
  it("'removed you as registrar of the org'", () => {
    expect(noticeSentence(staff("staff_role_removed", { roleLabel: "Registrar" }))).toBe(
      "Dana Whitfield removed you as registrar of Boerne Youth Chargers.",
    );
  });
  it("a team role names the role the same way", () => {
    expect(noticeSentence(staff("staff_role_removed", { roleLabel: "Coach" }))).toBe(
      "Dana Whitfield removed you as coach of Boerne Youth Chargers.",
    );
  });
  it("falls back without 'undefined' when the actor or role is missing", () => {
    const s = noticeSentence(
      staff("staff_role_removed", { actorName: undefined, roleLabel: undefined }),
    );
    expect(s).not.toMatch(/undefined|null/);
    expect(s).toMatch(/removed you as/);
  });
});

describe("[US4-4, FR-013] staff_removed over several roles", () => {
  it("roleLabel null: 'removed you from the staff of the org' (one notice, whatever the number of roles)", () => {
    expect(noticeSentence(staff("staff_removed", { roleLabel: null }))).toBe(
      "Dana Whitfield removed you from the staff of Boerne Youth Chargers.",
    );
  });
  it("with a role label it is still the 006 line", () => {
    expect(noticeSentence(staff("staff_removed", { roleLabel: "Coach" }))).toBe(
      "Dana Whitfield removed you from the staff of Boerne Youth Chargers.",
    );
  });
});

describe("[US1-7] staff_invite_rejected for an org-wide role", () => {
  it("'Your registrar invite for the org wasn't confirmed.'", () => {
    expect(
      noticeSentence(staff("staff_invite_rejected", { roleLabel: "Registrar", position: null })),
    ).toBe("Your registrar invite for Boerne Youth Chargers wasn't confirmed.");
  });
});

describe("[US1-7] the admins' notices about an office-staff invite use the role's label", () => {
  const admin = (kind: string, params: Record<string, unknown>): NoticeItem =>
    notice({
      kind: kind as never,
      audience: "admin",
      childId: null,
      organizationId: "0a000000-0000-4000-8000-000000000001",
      params: {
        actorName: "Dana Whitfield",
        subjectName: "Jordan Ellis",
        orgName: ORG,
        ...params,
      } as never,
      target: { type: "none" },
    });
  it("sent, accepted and confirmed read 'registrar', not 'admin'", () => {
    const p = { roleLabel: "Registrar", isAdminRole: false };
    expect(noticeSentence(admin("admin_invite_sent", p))).toMatch(
      /invited Jordan Ellis to be a registrar/,
    );
    expect(noticeSentence(admin("admin_acceptance_awaiting_confirmation", p))).toMatch(
      /registrar invite/,
    );
    expect(noticeSentence(admin("admin_acceptance_confirmed", p))).toBe(
      "Jordan Ellis is now a registrar of Boerne Youth Chargers.",
    );
    for (const k of [
      "admin_invite_sent",
      "admin_acceptance_awaiting_confirmation",
      "admin_acceptance_confirmed",
    ]) {
      expect(noticeSentence(admin(k, p))).not.toMatch(/\ban admin\b/);
    }
  });
});

describe("[T061] an org-wide staff_confirmed is told by params.scope, not by needsMfa", () => {
  it("scope org without needsMfa still reads org-wide: no 'not on a team yet'", () => {
    expect(noticeSentence(staff("staff_confirmed", { roleLabel: "Registrar", scope: "org" }))).toBe(
      "Dana Whitfield confirmed you as registrar of Boerne Youth Chargers.",
    );
  });
  it("needsMfa without scope is a team role's 006 text (the param no longer decides)", () => {
    expect(noticeSentence(staff("staff_confirmed", { roleLabel: "Coach", needsMfa: false }))).toBe(
      "Dana Whitfield confirmed you as a coach of Boerne Youth Chargers. You're not on a team yet.",
    );
  });
});

describe("[T059] an admin of another club is not named", () => {
  const mfa = (audience: "subject" | "admin", params: Record<string, unknown>): NoticeItem =>
    notice({
      kind: "admin_mfa_reset" as never,
      audience,
      childId: null,
      organizationId: "0a000000-0000-4000-8000-000000000001",
      params: { orgName: ORG, subjectName: "Tom Becker", ...params } as never,
      target: { type: "none" },
    });
  it("reads 'An admin of another organization' to the person and to the club's admins, with no name", () => {
    const subject = noticeSentence(mfa("subject", { actorElsewhere: true }));
    expect(subject).toMatch(/^An admin of another organization reset your second sign-in step/);
    const admin = noticeSentence(mfa("admin", { actorElsewhere: true }));
    expect(admin).toBe(
      "An admin of another organization reset the second sign-in step for Tom Becker.",
    );
  });
  it("a named actor in the same club still reads by name", () => {
    expect(noticeSentence(mfa("admin", { actorName: "Dana Whitfield" }))).toMatch(
      /^Dana Whitfield reset/,
    );
  });
});
