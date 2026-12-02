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
      "Hal Ng confirmed Ida Kim as an admin",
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
