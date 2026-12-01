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
