import { describe, expect, it } from "vitest";
import * as domain from "../src/index.js";
import { leagueActivitySentence } from "../src/leagueActivity.js";

// 008b (specs/008b-league-admin T009; data-model §4 "Audit and activity", spec FR-012, US1 AS1/AS3/AS7/AS8, edge cases, and "Changed after
// approval" 2026-12-04 plan gate: an org admin's reset reads "An admin of another organization"). Tests-first: src/leagueActivity.ts does not exist yet.
// The actor of the operator is "The Sports app team" (OPERATOR_NAME), as in every other activity sentence.
const TEAM = "The Sports app team";
const operator = { kind: "operator" } as const;
const carla = { kind: "adult", name: "Carla Mendez", isMe: false } as const;
const carlaMe = { kind: "adult", name: "Carla Mendez", isMe: true } as const;
const luis = { kind: "adult", name: "Luis Ortega", isMe: false } as const;
const role = { label: "League admin" };
const ctx = { leagueName: "Hill Country Youth Football and Cheer" };

describe("[FR-012] leagueActivitySentence is exported from the package", () => {
  it("is available from the package index, beside the org sentence", () => {
    expect(typeof domain.leagueActivitySentence).toBe("function");
    expect(typeof domain.orgActivitySentence).toBe("function");
  });
});

describe("league admin invites [US1-AS1, AS3, AS7, AS8]", () => {
  it("made: The Sports app team invited <invitee> to be <a role label>", () => {
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "league_invite.created",
          subject: { name: "Carla Mendez" },
          role,
        },
        ctx,
      ),
    ).toBe(`${TEAM} invited Carla Mendez to be a league admin`);
  });
  it("accepted: <actor> joined as <a role label>", () => {
    expect(
      leagueActivitySentence({ actor: carla, action: "league_invite.accepted", role }, ctx),
    ).toBe("Carla Mendez joined as a league admin");
    expect(
      leagueActivitySentence({ actor: carlaMe, action: "league_invite.accepted", role }, ctx),
    ).toBe("You joined as a league admin");
  });
  it("declined: <actor> declined <a role label> invite", () => {
    expect(
      leagueActivitySentence({ actor: carla, action: "league_invite.declined", role }, ctx),
    ).toBe("Carla Mendez declined a league admin invite");
  });
  it("cancelled: The Sports app team cancelled the <role label> invite for <invitee>", () => {
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "league_invite.revoked",
          subject: { name: "Glenn Hartley" },
          role,
        },
        ctx,
      ),
    ).toBe(`${TEAM} cancelled the league admin invite for Glenn Hartley`);
  });
  it("the article follows the role label read from data: a vowel gets 'an'; no role key is ever read", () => {
    const auditor = { label: "Auditor" };
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "league_invite.created",
          subject: { name: "Pat Lee" },
          role: auditor,
        },
        ctx,
      ),
    ).toBe(`${TEAM} invited Pat Lee to be an auditor`);
    expect(
      leagueActivitySentence(
        { actor: carla, action: "league_invite.accepted", role: auditor },
        ctx,
      ),
    ).toBe("Carla Mendez joined as an auditor");
    expect(
      leagueActivitySentence(
        { actor: carla, action: "league_invite.declined", role: auditor },
        ctx,
      ),
    ).toBe("Carla Mendez declined an auditor invite");
  });
});

describe("league invites with no role snapshot name no role", () => {
  const pat = { name: "Pat Lee" };
  it("made, accepted, declined, cancelled", () => {
    expect(
      leagueActivitySentence(
        { actor: operator, action: "league_invite.created", subject: pat },
        ctx,
      ),
    ).toBe(`${TEAM} invited Pat Lee`);
    expect(leagueActivitySentence({ actor: operator, action: "league_invite.created" }, ctx)).toBe(
      `${TEAM} sent an invite`,
    );
    expect(leagueActivitySentence({ actor: carla, action: "league_invite.accepted" }, ctx)).toBe(
      "Carla Mendez joined the league’s admins",
    );
    expect(leagueActivitySentence({ actor: carla, action: "league_invite.declined" }, ctx)).toBe(
      "Carla Mendez declined an invite",
    );
    expect(
      leagueActivitySentence({ actor: luis, action: "league_invite.revoked", subject: pat }, ctx),
    ).toBe("Luis Ortega cancelled the invite for Pat Lee");
    expect(leagueActivitySentence({ actor: luis, action: "league_invite.revoked" }, ctx)).toBe(
      "Luis Ortega cancelled an invite",
    );
  });
  it("the shared wording helpers are not part of the package's public API", () => {
    for (const k of ["who", "str", "renamed", "methodPhrase"]) {
      expect(k in domain).toBe(false);
    }
  });
});

describe("the second sign-in step [edge cases, FR-012, FR-013]", () => {
  it("set up, with the method when known", () => {
    expect(leagueActivitySentence({ actor: carla, action: "admin.mfa_enrolled" }, ctx)).toBe(
      "Carla Mendez set up a second sign-in step",
    );
    expect(
      leagueActivitySentence(
        { actor: carla, action: "admin.mfa_enrolled", method: "passkey" },
        ctx,
      ),
    ).toBe("Carla Mendez set up a second sign-in step with a passkey");
    expect(
      leagueActivitySentence({ actor: carlaMe, action: "admin.mfa_enrolled", method: "totp" }, ctx),
    ).toBe("You set up a second sign-in step with an authenticator app");
  });
  it("locked out: <name> was locked out of Admin for a few minutes after too many wrong tries", () => {
    expect(leagueActivitySentence({ actor: carla, action: "admin.mfa_locked_out" }, ctx)).toBe(
      "Carla Mendez was locked out of Admin for a few minutes after too many wrong tries",
    );
  });
  it("reset by the operator: The Sports app team reset the second sign-in step for <subject>", () => {
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "admin.mfa_reset",
          subject: { name: "Carla Mendez" },
          method: "operator",
        },
        ctx,
      ),
    ).toBe(`${TEAM} reset the second sign-in step for Carla Mendez`);
  });
  it("reset by an adult with a membership here: their name, or You for the caller", () => {
    const subject = { name: "Carla Mendez" };
    expect(leagueActivitySentence({ actor: luis, action: "admin.mfa_reset", subject }, ctx)).toBe(
      "Luis Ortega reset the second sign-in step for Carla Mendez",
    );
    expect(
      leagueActivitySentence(
        {
          actor: { kind: "adult", name: "Luis Ortega", isMe: true },
          action: "admin.mfa_reset",
          subject,
        },
        ctx,
      ),
    ).toBe("You reset the second sign-in step for Carla Mendez");
  });
  it("reset by an admin of another organization: that wording, never a name (spec, changed after approval 2026-12-04)", () => {
    const s = leagueActivitySentence(
      {
        actor: { kind: "elsewhere" },
        action: "admin.mfa_reset",
        subject: { name: "Dana Whitfield" },
        method: "co_admin",
      },
      ctx,
    );
    expect(s).toBe(
      "An admin of another organization reset the second sign-in step for Dana Whitfield",
    );
  });
});

describe("the league and its members [FR-012, edge cases]", () => {
  it("created and renamed", () => {
    expect(leagueActivitySentence({ actor: operator, action: "league.created" }, ctx)).toBe(
      `${TEAM} created the league`,
    );
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "league.renamed",
          changes: [
            { field: "name", before: "HCYFL", after: "Hill Country Youth Football and Cheer" },
          ],
        },
        ctx,
      ),
    ).toBe(`${TEAM} renamed the league from HCYFL to Hill Country Youth Football and Cheer`);
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "league.renamed",
          changes: [{ field: "name", after: "New Name" }],
        },
        ctx,
      ),
    ).toBe(`${TEAM} renamed the league to New Name`);
  });
  it("an org created into the league: <actor> added <org> to <league>", () => {
    expect(
      leagueActivitySentence(
        {
          actor: operator,
          action: "org.created",
          org: { name: "Kerrville Youth Football" },
          changes: [
            { field: "league", before: null, after: "Hill Country Youth Football and Cheer" },
          ],
        },
        ctx,
      ),
    ).toBe(`${TEAM} added Kerrville Youth Football to Hill Country Youth Football and Cheer`);
  });
  it("an org added, taken out, moved (both leagues named, as in the spec's edge case)", () => {
    const org = { name: "Kerrville Youth Football" };
    const HC = "Hill Country Youth Football and Cheer";
    const CT = "Central Texas Youth Football League";
    const change = (before: string | null, after: string | null) =>
      leagueActivitySentence(
        {
          actor: operator,
          action: "org.league_changed",
          org,
          changes: [{ field: "league", before, after }],
        },
        ctx,
      );
    expect(change(null, HC)).toBe(`${TEAM} added Kerrville Youth Football to ${HC}`);
    expect(change(HC, null)).toBe(`${TEAM} took Kerrville Youth Football out of ${HC}`);
    expect(change(HC, CT)).toBe(`${TEAM} moved Kerrville Youth Football from ${HC} to ${CT}`);
  });
  it("the org's name comes from the item, not from the league context", () => {
    const s = leagueActivitySentence(
      {
        actor: operator,
        action: "org.league_changed",
        org: { name: "Wimberley Youth Football" },
        changes: [
          { field: "league", before: null, after: "Hill Country Youth Football and Cheer" },
        ],
      },
      { leagueName: "Something Else" },
    );
    expect(s).toContain("Wimberley Youth Football");
  });
});

describe("[FR-015] no contact, token or id is ever rendered", () => {
  it("only the actor, subject, role label, org name, league names and method are read, even if an item carries extra fields", () => {
    const careless = {
      actor: operator,
      action: "league_invite.created",
      subject: { name: "Carla Mendez" },
      role,
      contact: "carla@example.test",
      token: "secret-token",
      organizationIds: ["x"],
    };
    const s = leagueActivitySentence(careless, ctx);
    expect(s).toBe(`${TEAM} invited Carla Mendez to be a league admin`);
    expect(s).not.toMatch(/example\.test|secret|\bx\b/);
  });
});
