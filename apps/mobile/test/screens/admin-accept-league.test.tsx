/**
 * 008b Accept a league admin invite: `@/app/admin-invite/accept` (the same route as 002's), param `{ t: <token> }`, with the
 * lookup states `valid_league` and `already_league_admin` (contracts/api.md).
 * Spec: US1 scenarios 2, 3, 7, US3 scenario 4, FR-005, FR-006, "Changed after approval" (the second-step line), "Navigation and
 * focus contract" ("accepting a league invite goes where 002's direct acceptance goes (the Admin tab, through the gate);
 * declining goes where 002's decline goes (Kids)"), "Wording (app)".
 * Ids reused from 002/006: admin-accept-sentence (focus), admin-accept-role-line, admin-accept-mfa-line, admin-accept-button,
 * admin-decline-button, admin-accept-close.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { allText, itIsAccessible, itIsAccessibleLargest, press, textOf } from "../_support";
import { AID } from "../admin-fixtures";
import { carlaMe, HCYFL_NAME, LEAGUE_TOKEN, leagueApi } from "../fake-api/leagues-fixtures";
import { renderApp } from "../render";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { appVariant: "dev" } } },
}));

const MFA_LINE =
  "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything.";

const validLeague = (label = "League admin", description = "Runs the league's page.") =>
  ({
    state: "valid_league",
    inviteId: AID.invite1,
    inviter: { kind: "operator" },
    leagueName: HCYFL_NAME,
    role: { label, description, needsMfa: true },
  }) as const;

const world = (lookup: unknown = validLeague()) =>
  leagueApi({ me: carlaMe(0, 0) }, { lookups: { [LEAGUE_TOKEN]: lookup as never } });
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptAdminInvite />, { api: a, params: { t: LEAGUE_TOKEN }, ...extra });

describe("[US1-AS2] [FR-005] what the invitee sees before accepting", () => {
  it("focuses the sentence: the Sports app team invited you to be a league admin of the league", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("admin-accept-sentence");
    expect(textOf(r.byTestId("admin-accept-sentence"))).toBe(
      `The Sports app team invited you to be a league admin of ${HCYFL_NAME}.`,
    );
  });

  it("the role line is the role's label, and the second-step line is the approved wording verbatim", async () => {
    const r = await open();
    expect(textOf(r.byTestId("admin-accept-role-line"))).toBe("League admin");
    expect(textOf(r.byTestId("admin-accept-mfa-line"))).toBe(MFA_LINE);
    // 007's line mentions an admin confirming; an operator invite has no confirmation (Changed after approval)
    expect(allText(r)).not.toMatch(/confirm/i);
  });

  it("the sentence takes the role's label from the data, with the article that fits it (never a key)", async () => {
    const r = await open(world(validLeague("Officer")));
    expect(textOf(r.byTestId("admin-accept-sentence"))).toBe(
      `The Sports app team invited you to be an officer of ${HCYFL_NAME}.`,
    );
    expect(textOf(r.byTestId("admin-accept-role-line"))).toBe("Officer");
  });

  it("offers Accept and Decline, and looks the token up in the body, never in the path", async () => {
    const a = world();
    const r = await open(a);
    expect(r.queryByTestId("admin-accept-button")).not.toBeNull();
    expect(r.queryByTestId("admin-decline-button")).not.toBeNull();
    expect(a.callsTo("POST", "/v1/admin-invites/lookup")[0]?.body).toEqual({ token: LEAGUE_TOKEN });
    expect(a.calls.some((c) => c.path.includes(LEAGUE_TOKEN))).toBe(false);
  });
});

describe("[US1-AS3] accepting makes the caller a league admin at once", () => {
  it("posts the token, fetches me, and opens the Admin tab (the gate then sets up the second step)", async () => {
    const a = world();
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.me, carlaMe(0, 0));
    const meBefore = a.callsTo("GET", "/v1/me").length;
    await press(r, "admin-accept-button");
    expect(a.callsTo("POST", "/v1/admin-invites/accept")[0]?.body).toEqual({ token: LEAGUE_TOKEN });
    expect(a.callsTo("GET", "/v1/me").length).toBeGreaterThan(meBefore);
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
  });

  it("asks nothing else first: no staff-alerts prompt (a league-only admin receives no notices in 008b, FR-014) and no waiting state", async () => {
    const r = await open();
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).toBeNull();
  });

  it("an invite that went invalid meanwhile (410) shows the invalid state, with nothing about the league", async () => {
    const a = world();
    a.fail("POST", "/v1/admin-invites/accept", { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
    expect(allText(r)).not.toContain(HCYFL_NAME);
  });
});

describe("[US1-AS7] declining", () => {
  it("calls decline and goes to Home; she gets no Admin tab from it", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "admin-decline-button");
    expect(a.callsTo("POST", "/v1/admin-invites/decline")).toHaveLength(1);
    expect(a.callsTo("POST", "/v1/admin-invites/accept")).toHaveLength(0);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });
});

describe("[US3-AS4] [FR-006] already a league admin", () => {
  const already = { state: "already_league_admin" } as const;

  it("closes with 'You’re already an admin of this league' and 'Nothing changed. You can find it under Manage.', no Accept", async () => {
    const a = world(already);
    const r = await open(a);
    expect(textOf(r.byTestId("admin-accept-sentence"))).toBe(
      "You’re already an admin of this league",
    );
    expect(allText(r)).toContain("Nothing changed. You can find it under Manage.");
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    expect(r.queryByTestId("admin-decline-button")).toBeNull();
    // as 002's already-an-admin screen: the lookup state closes the invite
    expect(a.callsTo("POST", "/v1/admin-invites/accept")).toHaveLength(1);
  });

  it("the org wording does not leak into it, and a role label from the lookup does not change the league title", async () => {
    const r = await open(world({ ...already, role: { label: "League admin" } }));
    expect(textOf(r.byTestId("admin-accept-sentence"))).toBe(
      "You’re already an admin of this league",
    );
    expect(allText(r)).not.toMatch(/organization/i);
  });

  it("Close goes to Home", async () => {
    const r = await open(world(already));
    await press(r, "admin-accept-close");
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });
});

describe("states", () => {
  it("offline: banner with Retry, then the invitation", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-accept-sentence")).not.toBeNull();
  });
});

itIsAccessibleLargest("[FR-026] [SC-007]", "accept league admin invite", (v) => open(world(), v));
itIsAccessible("[FR-026] [SC-007]", "already a league admin", (v) =>
  open(world({ state: "already_league_admin" }), v),
);
