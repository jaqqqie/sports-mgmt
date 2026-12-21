import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";

const hal = { kind: "adult", name: "Hal Ng", isMe: false } as const;
const me = { kind: "adult", name: "Hal Ng", isMe: true } as const;
const ctx = { orgName: "Chargers" };

describe("org activity rendering [FR-022]", () => {
  it("names the actor, 'You' for the caller, the operator as the team", () => {
    expect(orgActivitySentence({ actor: hal, action: "admin.left" }, ctx)).toBe(
      "Hal Ng stopped being an admin",
    );
    expect(orgActivitySentence({ actor: me, action: "admin.left" }, ctx)).toBe(
      "You stopped being an admin",
    );
    expect(orgActivitySentence({ actor: { kind: "operator" }, action: "org.created" }, ctx)).toBe(
      "The Sports app team created Chargers",
    );
  });
  it("invites and removals use the subject name", () => {
    const subject = { name: "Ida Kim" };
    expect(orgActivitySentence({ actor: hal, action: "admin_invite.created", subject }, ctx)).toBe(
      "Hal Ng invited Ida Kim to be an admin",
    );
    expect(orgActivitySentence({ actor: hal, action: "admin.removed", subject }, ctx)).toBe(
      "Hal Ng removed Ida Kim as an admin",
    );
    expect(orgActivitySentence({ actor: hal, action: "admin_invite.confirmed", subject })).toBe(
      "Ida Kim joined as an admin",
    );
    expect(orgActivitySentence({ actor: hal, action: "admin_invite.confirmed" })).toBe(
      "A new admin joined",
    );
    expect(orgActivitySentence({ actor: hal, action: "admin_invite.accepted" })).toBe(
      "Hal Ng accepted an admin invite",
    );
    expect(orgActivitySentence({ actor: hal, action: "admin.removed" })).toBe(
      "Hal Ng removed an admin",
    );
  });
  it("renames show before and after", () => {
    expect(
      orgActivitySentence({
        actor: { kind: "operator" },
        action: "org.renamed",
        changes: [{ field: "name", before: "Chargers", after: "Bolts" }],
      }),
    ).toBe("The Sports app team renamed the organization from Chargers to Bolts");
    expect(orgActivitySentence({ actor: hal, action: "league.renamed" })).toBe(
      "Hal Ng renamed the league",
    );
  });
  it("MFA events mention the method but never secrets", () => {
    expect(
      orgActivitySentence({ actor: hal, action: "admin.mfa_enrolled", method: "passkey" }),
    ).toBe("Hal Ng set up a second sign-in step with a passkey");
    expect(orgActivitySentence({ actor: hal, action: "admin.mfa_enrolled", method: "totp" })).toBe(
      "Hal Ng set up a second sign-in step with an authenticator app",
    );
    expect(
      orgActivitySentence({
        actor: me,
        action: "admin.mfa_reset",
        subject: { name: "Ida Kim" },
      }),
    ).toBe("You reset the second sign-in step for Ida Kim");
    expect(
      orgActivitySentence({
        actor: { kind: "operator" },
        action: "admin.mfa_reset",
        subject: { name: "Ida Kim" },
        method: "operator",
      }),
    ).toBe("The Sports app team reset the second sign-in step for Ida Kim");
  });
  it("never renders contact values or tokens, even when an item carries them", () => {
    const item = {
      actor: hal,
      action: "admin_invite.created",
      subject: { name: "Ida Kim" },
      contact: { kind: "email", value: "ida@example.invalid" },
      token: "T0KEN",
      changes: [{ field: "email", before: "a@x.co", after: "b@x.co" }],
    };
    const s = orgActivitySentence(item, ctx);
    for (const bad of ["ida@example.invalid", "T0KEN", "a@x.co", "b@x.co", "undefined", "null"]) {
      expect(s).not.toContain(bad);
    }
  });
  it("every audit action renders a sentence without 'undefined'", () => {
    const actions = [
      "league.created",
      "league.renamed",
      "org.created",
      "org.renamed",
      "admin_invite.created",
      "admin_invite.link_reissued",
      "admin_invite.revoked",
      "admin_invite.declined",
      "admin_invite.accepted",
      "admin_invite.accepted_direct",
      "admin_invite.closed_already_admin",
      "admin_invite.confirmed",
      "admin_invite.rejected",
      "admin.removed",
      "admin.left",
      "admin.restored",
      "admin.mfa_enrolled",
      "admin.mfa_reset",
      "admin.mfa_locked_out",
      "season.created",
      "season.updated",
      "season.archived",
      "season.restored",
      "season.deleted",
      "division.added",
      "division.updated",
      "division.removed",
    ];
    for (const action of actions) {
      for (const actor of [hal, { kind: "operator" }, { kind: "system" }] as const) {
        const s = orgActivitySentence({ actor, action });
        expect(s).not.toMatch(/undefined|null|made a change/);
      }
    }
    expect(orgActivitySentence({ actor: hal, action: "weird" })).toBe("Hal Ng made a change");
  });
});

describe("season and division activity [004 FR-013]", () => {
  const season = { name: "Fall 2027" };
  const s = (item: Parameters<typeof orgActivitySentence>[0]) => orgActivitySentence(item);

  it("season.created, plain and copied", () => {
    expect(s({ actor: hal, action: "season.created", season: { name: "Fall 2027" } })).toBe(
      "Hal Ng created Fall 2027",
    );
    expect(
      s({
        actor: hal,
        action: "season.created",
        season: { name: "Fall 2028" },
        copied: { fromName: "Fall 2027", divisionCount: 4 },
      }),
    ).toBe("Hal Ng created Fall 2028 (copied 4 divisions from Fall 2027)");
    expect(
      s({
        actor: me,
        action: "season.created",
        season: { name: "Fall 2028" },
        copied: { fromName: "Fall 2027", divisionCount: 1 },
      }),
    ).toBe("You created Fall 2028 (copied 1 division from Fall 2027)");
  });

  it("season.updated, one change", () => {
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season: { name: "Fall 2027 Tackle" },
        changes: [{ field: "name", before: "Fall 2027", after: "Fall 2027 Tackle" }],
      }),
    ).toBe("Hal Ng renamed Fall 2027 to Fall 2027 Tackle");
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season,
        changes: [{ field: "endDate", before: "2027-11-14", after: "2027-11-21" }],
      }),
    ).toBe("Hal Ng changed Fall 2027's end date from Nov 14, 2027 to Nov 21, 2027");
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season,
        changes: [{ field: "startDate", before: "2027-08-03", after: "2027-08-10" }],
      }),
    ).toBe("Hal Ng changed Fall 2027's start date from Aug 3, 2027 to Aug 10, 2027");
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season,
        changes: [{ field: "ageAsOf", before: "2027-09-01", after: "2027-08-01" }],
      }),
    ).toBe("Hal Ng changed Fall 2027's “as of” date from Sep 1, 2027 to Aug 1, 2027");
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season,
        changes: [{ field: "sport", before: "tackle_football", after: "flag_football" }],
      }),
    ).toBe("Hal Ng changed Fall 2027's sport from Tackle football to Flag football");
  });

  it("season.updated, several changes", () => {
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season,
        changes: [
          { field: "startDate", before: "2027-08-03", after: "2027-08-10" },
          { field: "endDate", before: "2027-11-14", after: "2027-11-21" },
        ],
      }),
    ).toBe("Hal Ng changed Fall 2027's start date and end date");
    expect(
      s({
        actor: hal,
        action: "season.updated",
        season: { name: "Fall 2027 Flag" },
        changes: [
          { field: "name", before: "Fall 2027", after: "Fall 2027 Flag" },
          { field: "sport", before: "tackle_football", after: "flag_football" },
          { field: "endDate", before: "2027-11-14", after: "2027-11-21" },
        ],
      }),
    ).toBe("Hal Ng changed Fall 2027 Flag's name, sport and end date");
  });

  it("archived, restored, deleted", () => {
    expect(s({ actor: hal, action: "season.archived", season: { name: "Fall 2026" } })).toBe(
      "Hal Ng archived Fall 2026",
    );
    expect(s({ actor: hal, action: "season.restored", season: { name: "Fall 2026" } })).toBe(
      "Hal Ng restored Fall 2026",
    );
    expect(s({ actor: me, action: "season.deleted", season: { name: "Spring 2027 Flag" } })).toBe(
      "You deleted Spring 2027 Flag",
    );
  });

  it("division.added and removed", () => {
    expect(s({ actor: hal, action: "division.added", season, division: { name: "3rd–4th" } })).toBe(
      "Hal Ng added 3rd–4th to Fall 2027",
    );
    expect(s({ actor: hal, action: "division.removed", season, division: { name: "5th" } })).toBe(
      "Hal Ng removed 5th from Fall 2027",
    );
  });

  it("division.updated, one change", () => {
    const base = {
      actor: { kind: "adult", name: "Marcus Lee", isMe: false },
      action: "division.updated",
      season: { name: "Fall 2028" },
    } as const;
    expect(
      s({
        ...base,
        division: { name: "5th" },
        changes: [{ field: "weightLimitLb", before: 120, after: 125 }],
      }),
    ).toBe("Marcus Lee changed 5th's weight limit from 120 to 125 lb (Fall 2028)");
    expect(
      s({
        ...base,
        division: { name: "5th" },
        changes: [{ field: "weightLimitLb", before: null, after: 125 }],
      }),
    ).toBe("Marcus Lee changed 5th's weight limit from no limit to 125 lb (Fall 2028)");
    expect(
      s({
        ...base,
        division: { name: "5th" },
        changes: [{ field: "weightLimitLb", before: 120, after: null }],
      }),
    ).toBe("Marcus Lee changed 5th's weight limit from 120 lb to no limit (Fall 2028)");
    expect(
      s({
        ...base,
        division: { name: "3rd–4th" },
        changes: [
          {
            field: "range",
            before: { basis: "grade", from: 3, to: 4 },
            after: { basis: "grade", from: 3, to: 5 },
          },
        ],
      }),
    ).toBe("Marcus Lee changed 3rd–4th's grades from Grades 3–4 to Grades 3–5 (Fall 2028)");
    expect(
      s({
        ...base,
        division: { name: "8U" },
        changes: [
          {
            field: "range",
            before: { basis: "age", from: 7, to: 8 },
            after: { basis: "age", from: 7, to: 9 },
          },
        ],
      }),
    ).toBe("Marcus Lee changed 8U's ages from Ages 7–8 to Ages 7–9 (Fall 2028)");
    expect(
      s({
        ...base,
        division: { name: "5th Grade" },
        changes: [{ field: "name", before: "5th", after: "5th Grade" }],
      }),
    ).toBe("Marcus Lee renamed 5th to 5th Grade (Fall 2028)");
  });

  it("division.updated, several changes", () => {
    expect(
      s({
        actor: { kind: "adult", name: "Marcus Lee", isMe: false },
        action: "division.updated",
        season: { name: "Fall 2028" },
        division: { name: "5th" },
        changes: [
          { field: "name", before: "5th Grade", after: "5th" },
          { field: "weightLimitLb", before: 120, after: 125 },
        ],
      }),
    ).toBe("Marcus Lee changed 5th's name and weight limit (Fall 2028)");
  });

  it("falls back to plain words when names are missing", () => {
    expect(s({ actor: hal, action: "season.created" })).toBe("Hal Ng created a season");
    expect(s({ actor: hal, action: "division.added" })).toBe("Hal Ng added a division to a season");
    expect(s({ actor: hal, action: "division.removed" })).toBe(
      "Hal Ng removed a division from a season",
    );
  });
});

describe("team activity [005 FR-011]", () => {
  const s = (item: Parameters<typeof orgActivitySentence>[0]) => orgActivitySentence(item);
  const base = {
    actor: { kind: "adult", name: "Dana Whitfield", isMe: false },
    season: { name: "Fall 2027" },
  } as const;
  const move = { field: "division", before: "3rd–4th", after: "5th" };
  const rename = { field: "name", before: "3rd–4th White", after: "5th White" };

  it("added, archived, restored, deleted", () => {
    expect(
      s({
        ...base,
        action: "team.added",
        team: { name: "3rd–4th Silver" },
        division: { name: "3rd–4th" },
      }),
    ).toBe("Dana Whitfield added 3rd–4th Silver to 3rd–4th (Fall 2027)");
    expect(s({ ...base, action: "team.archived", team: { name: "5th Gold" } })).toBe(
      "Dana Whitfield archived 5th Gold (Fall 2027)",
    );
    expect(s({ ...base, action: "team.restored", team: { name: "5th Gold" } })).toBe(
      "Dana Whitfield restored 5th Gold (Fall 2027)",
    );
    expect(s({ ...base, action: "team.deleted", team: { name: "5th White" } })).toBe(
      "Dana Whitfield deleted 5th White (Fall 2027)",
    );
  });

  it("updated: name, division, both", () => {
    const team = { name: "5th White" };
    expect(s({ ...base, action: "team.updated", team, changes: [rename] })).toBe(
      "Dana Whitfield renamed 3rd–4th White to 5th White (Fall 2027)",
    );
    expect(
      s({ ...base, action: "team.updated", team: { name: "3rd–4th White" }, changes: [move] }),
    ).toBe("Dana Whitfield moved 3rd–4th White from 3rd–4th to 5th (Fall 2027)");
    expect(s({ ...base, action: "team.updated", team, changes: [rename, move] })).toBe(
      "Dana Whitfield renamed 3rd–4th White to 5th White and moved it from 3rd–4th to 5th (Fall 2027)",
    );
  });

  it("'You' for the caller", () => {
    expect(
      s({
        ...base,
        actor: { kind: "adult", name: "Dana Whitfield", isMe: true },
        action: "team.archived",
        team: { name: "5th Gold" },
      }),
    ).toBe("You archived 5th Gold (Fall 2027)");
  });

  it("fallbacks drop the parenthesis and name the thing plainly", () => {
    const a = { actor: hal } as const;
    expect(s({ ...a, action: "team.added" })).toBe("Hal Ng added a team to a division");
    expect(s({ ...a, action: "team.archived" })).toBe("Hal Ng archived a team");
    expect(s({ ...a, action: "team.restored" })).toBe("Hal Ng restored a team");
    expect(s({ ...a, action: "team.deleted" })).toBe("Hal Ng deleted a team");
    expect(s({ ...a, action: "team.updated" })).toBe("Hal Ng changed a team");
  });

  it("copied with teams; teamCount 0 or missing keeps the 004 sentence", () => {
    const c = { actor: hal, action: "season.created", season: { name: "Fall 2028" } } as const;
    expect(s({ ...c, copied: { fromName: "Fall 2027", divisionCount: 4, teamCount: 8 } })).toBe(
      "Hal Ng created Fall 2028 (copied 4 divisions and 8 teams from Fall 2027)",
    );
    expect(s({ ...c, copied: { fromName: "Fall 2027", divisionCount: 1, teamCount: 1 } })).toBe(
      "Hal Ng created Fall 2028 (copied 1 division and 1 team from Fall 2027)",
    );
    expect(s({ ...c, copied: { fromName: "Fall 2027", divisionCount: 4, teamCount: 0 } })).toBe(
      "Hal Ng created Fall 2028 (copied 4 divisions from Fall 2027)",
    );
    expect(s({ ...c, copied: { fromName: "Fall 2027", divisionCount: 4 } })).toBe(
      "Hal Ng created Fall 2028 (copied 4 divisions from Fall 2027)",
    );
  });
});

describe("staff sentences [006 contracts: Org activity]", () => {
  const dana = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
  const luisMe = { kind: "adult", name: "Luis Ortega", isMe: true } as const;
  const s = (i: Parameters<typeof orgActivitySentence>[0]) => orgActivitySentence(i, ctx);
  const coach = { key: "coach", label: "Coach" };
  const head = { key: "head", label: "Head coach" } as const;
  const assistant = { key: "assistant", label: "Assistant" } as const;
  const staff = (over: Record<string, unknown> = {}) => ({
    role: coach,
    position: head,
    swappedWith: null,
    teams: [],
    noTeam: false,
    isAdminRole: false,
    hasPositions: true,
    scope: "team" as "org" | "team",
    ...over,
  });
  const base = {
    actor: dana,
    subject: { name: "Ashley Moore" },
    team: { name: "3rd–4th White" },
    season: { name: "Fall 2027" },
  } as const;

  it("invites to a team role name the position, team and season", () => {
    expect(s({ ...base, action: "admin_invite.created", staff: staff() })).toBe(
      "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027)",
    );
    expect(
      s({
        ...base,
        actor: { kind: "adult", name: "Ashley Moore", isMe: false },
        action: "admin_invite.accepted",
        staff: staff(),
      }),
    ).toBe("Ashley Moore accepted the invite to be head coach of 3rd–4th White (Fall 2027)");
    expect(s({ ...base, action: "admin_invite.confirmed", staff: staff() })).toBe(
      "Ashley Moore joined as head coach of 3rd–4th White (Fall 2027)",
    );
    expect(
      s({
        ...base,
        team: null,
        season: null,
        action: "admin_invite.confirmed",
        staff: staff({ position: null, noTeam: true }),
      }),
    ).toBe("Ashley Moore joined as a coach");
    expect(s({ ...base, action: "admin_invite.rejected", staff: staff() })).toBe(
      "Dana Whitfield declined to add Ashley Moore as head coach of 3rd–4th White (Fall 2027)",
    );
  });
  it("002 invite sentences are unchanged when staff is null, or an admin role", () => {
    for (const st of [
      null,
      undefined,
      staff({ role: { key: "org_admin", label: "Admin" }, position: null, isAdminRole: true }),
    ]) {
      expect(
        s({
          actor: dana,
          action: "admin_invite.created",
          subject: { name: "Mia Moore" },
          staff: st,
        }),
      ).toBe("Dana Whitfield invited Mia Moore to be an admin");
      expect(
        s({
          actor: dana,
          action: "admin_invite.revoked",
          subject: { name: "Mia Moore" },
          staff: st,
        }),
      ).toBe("Dana Whitfield cancelled the admin invite for Mia Moore");
      expect(
        s({
          actor: dana,
          action: "admin_invite.confirmed",
          subject: { name: "Mia Moore" },
          staff: st,
        }),
      ).toBe("Mia Moore joined as an admin");
    }
  });
  it("revoked, declined and re-shared use the role noun", () => {
    expect(s({ ...base, action: "admin_invite.revoked", staff: staff() })).toBe(
      "Dana Whitfield cancelled the coach invite for Ashley Moore",
    );
    expect(s({ actor: dana, action: "admin_invite.declined", staff: staff() })).toBe(
      "Dana Whitfield declined a coach invite",
    );
    expect(s({ actor: dana, action: "admin_invite.link_reissued", staff: staff() })).toBe(
      "Dana Whitfield shared a coach invite link again",
    );
  });
  it("already on the team", () => {
    expect(
      s({
        ...base,
        actor: { kind: "adult", name: "Ashley Moore", isMe: false },
        action: "admin_invite.closed_already_on_team",
        staff: staff(),
      }),
    ).toBe("Ashley Moore opened a coach invite for 3rd–4th White and was already on the team");
  });
  it("assigned", () => {
    const t = { team: { name: "5th Navy" }, season: { name: "Fall 2027" } };
    expect(
      s({
        actor: dana,
        subject: { name: "Ray Dawson" },
        ...t,
        action: "staff.assigned",
        staff: staff(),
      }),
    ).toBe("Dana Whitfield added Ray Dawson as head coach of 5th Navy (Fall 2027)");
    expect(
      s({
        actor: dana,
        subject: { name: "Kendra Price" },
        team: { name: "3rd–4th Navy" },
        season: { name: "Fall 2027" },
        action: "staff.assigned",
        staff: staff({ position: assistant }),
      }),
    ).toBe("Dana Whitfield added Kendra Price as assistant of 3rd–4th Navy (Fall 2027)");
  });
  it("position changed, with and without a swap", () => {
    const t = { team: { name: "3rd–4th Navy" }, season: { name: "Fall 2027" } };
    expect(
      s({
        actor: dana,
        subject: { name: "Kendra Price" },
        ...t,
        action: "staff.position_changed",
        staff: staff({ swappedWith: { name: "Luis Ortega", position: assistant } }),
      }),
    ).toBe(
      "Dana Whitfield made Kendra Price head coach of 3rd–4th Navy (Fall 2027); Luis Ortega is now an assistant",
    );
    expect(
      s({
        actor: dana,
        subject: { name: "Luis Ortega" },
        ...t,
        action: "staff.position_changed",
        staff: staff({ position: assistant }),
      }),
    ).toBe("Dana Whitfield made Luis Ortega assistant of 3rd–4th Navy (Fall 2027)");
  });
  it("unassigned and stepped down", () => {
    const t = { team: { name: "3rd–4th Navy" }, season: { name: "Fall 2027" } };
    expect(
      s({
        actor: dana,
        subject: { name: "Kendra Price" },
        ...t,
        action: "staff.unassigned",
        staff: staff(),
      }),
    ).toBe("Dana Whitfield removed Kendra Price from 3rd–4th Navy (Fall 2027)");
    expect(
      s({
        actor: luisMe,
        subject: { name: "Luis Ortega" },
        ...t,
        action: "staff.stepped_down",
        staff: staff(),
      }),
    ).toBe("You stepped down from 3rd–4th Navy (Fall 2027)");
    expect(
      s({
        actor: { kind: "adult", name: "Luis Ortega", isMe: false },
        ...t,
        action: "staff.stepped_down",
        staff: staff(),
      }),
    ).toBe("Luis Ortega stepped down from 3rd–4th Navy (Fall 2027)");
  });
  it("removed from staff, with and without teams", () => {
    const subject = { name: "Ray Dawson" };
    expect(
      s({
        actor: dana,
        subject,
        action: "staff.removed",
        staff: staff({ position: null, teams: [{ name: "3rd–4th Gold" }, { name: "5th Navy" }] }),
      }),
    ).toBe("Dana Whitfield removed Ray Dawson from staff (was coach of 3rd–4th Gold and 5th Navy)");
    expect(
      s({
        actor: dana,
        subject,
        action: "staff.removed",
        staff: staff({
          role: { key: "team_manager", label: "Team manager" },
          hasPositions: false,
          position: null,
          teams: [{ name: "5th Navy" }],
        }),
      }),
    ).toBe("Dana Whitfield removed Ray Dawson from staff (was team manager of 5th Navy)");
    expect(
      s({ actor: dana, subject, action: "staff.removed", staff: staff({ position: null }) }),
    ).toBe("Dana Whitfield removed Ray Dawson from staff");
  });
  it("an org-scoped role names no team (scope from role data, not the key)", () => {
    const registrar = {
      role: { key: "registrar", label: "Registrar" },
      position: null,
      hasPositions: false,
      scope: "org",
    };
    const subject = { name: "Pat Lee" };
    const org = (action: string) => s({ actor: dana, subject, action, staff: staff(registrar) });
    expect(org("admin_invite.created")).toBe("Dana Whitfield invited Pat Lee to be registrar");
    expect(org("admin_invite.accepted")).toBe("Dana Whitfield accepted the invite to be registrar");
    expect(org("admin_invite.confirmed")).toBe("Pat Lee joined as registrar");
    expect(org("admin_invite.rejected")).toBe(
      "Dana Whitfield declined to add Pat Lee as registrar",
    );
    expect(org("staff.removed")).toBe("Dana Whitfield removed Pat Lee from staff (was registrar)");
  });
  it("a positional role reads with its own words, not 'coached'", () => {
    expect(
      s({
        actor: dana,
        subject: { name: "Ray Dawson" },
        action: "staff.removed",
        staff: staff({
          role: { key: "manager", label: "Team manager" },
          position: null,
          teams: [{ name: "5th Navy" }, { name: "6th Red" }],
        }),
      }),
    ).toBe(
      "Dana Whitfield removed Ray Dawson from staff (was team manager of 5th Navy and 6th Red)",
    );
  });
  it("fallbacks: someone, a team, no season parenthesis", () => {
    expect(s({ actor: dana, action: "staff.assigned", staff: staff() })).toBe(
      "Dana Whitfield added someone as head coach of a team",
    );
    expect(s({ actor: dana, action: "admin_invite.created", staff: staff() })).toBe(
      "Dana Whitfield invited someone to be head coach of a team",
    );
    expect(
      s({
        actor: dana,
        subject: { name: "Ray Dawson" },
        action: "staff.unassigned",
        staff: staff(),
      }),
    ).toBe("Dana Whitfield removed Ray Dawson from a team");
  });
});
