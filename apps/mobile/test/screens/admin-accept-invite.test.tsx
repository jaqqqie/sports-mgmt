/**
 * T041 [US1/US2] Accept admin invite: `@/app/admin-invite/accept` (modal over the tabs), param `{ t: <token> }`
 * (contracts/links.md). US1-1/US1-2 (operator invite: admin at once, then the Admin tab and MFA setup),
 * US2-2 (co-admin invite: "Waiting for an admin to confirm"), US2-4 (no longer valid: nothing about the org),
 * edge "already an admin" and own invite, FR-015 (operator shown as "Sports app team" and that a second
 * sign-in step follows), FR-027 (row "Accept admin invite": focus the invitation sentence; close goes to Home).
 * Ids: admin-accept-sentence (focus), admin-accept-button, admin-decline-button, admin-accept-waiting,
 * admin-accept-invalid, admin-accept-already, admin-accept-own, admin-accept-close.
 * 006 (US1, D19, FR-013): admin-accept-role-line, admin-accept-mfa-line, admin-accept-already-on-team; the staff-alerts ask
 * right after Accept (invite-notifications-*) for a non-admin role, only when push is available and this adult hasn't answered.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { allText, itIsAccessible, itIsAccessibleLargest, newApi, press } from "../_support";
import { ADMIN_TOKEN, AID, adminMe } from "../admin-fixtures";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

let mockAppVariant = "dev";
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { appVariant: mockAppVariant } };
    },
  },
}));

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const answeredKey = `${ADULT_KEYS.staffPushPromptAnswered}.${ALICE}`;
const versionKey = `${ADULT_KEYS.staffPushPromptVersion}.${ALICE}`;

const operatorInvite = {
  state: "valid",
  inviteId: AID.invite1,
  inviter: { kind: "operator" },
  orgName: "Boerne Youth Chargers",
  leagueName: "HCYFL",
  needsConfirmation: false,
} as const;
const coAdminInvite = {
  ...operatorInvite,
  inviter: { kind: "adult", firstName: "Hal" },
  needsConfirmation: true,
} as const;
/** A team role: no second step, an admin confirms first. Role words are data (the label and position label come from the lookup). */
const coachInvite = {
  ...coAdminInvite,
  role: { key: "coach", label: "Coach", needsMfa: false, isAdmin: false },
  team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: "Head coach" },
} as const;
const world = (lookup: unknown = operatorInvite) =>
  newApi({
    me: aliceMe,
    admin: { orgs: [], activity: {}, acceptances: {}, lookups: { [ADMIN_TOKEN]: lookup as never } },
  });
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptAdminInvite />, { api: a, params: { t: ADMIN_TOKEN }, ...extra });

describe("[FR-015] what the invitee sees before accepting", () => {
  it("focuses the sentence: the operator is shown as the Sports app team, with the org and league", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("admin-accept-sentence");
    const s = JSON.stringify(r.byTestId("admin-accept-sentence").children);
    expect(s).toMatch(/Sports app team invited you to be an admin of Boerne Youth Chargers/);
    expect(s).toContain("HCYFL");
  });

  it("a co-admin invite names the inviter's first name", async () => {
    const r = await open(world(coAdminInvite));
    expect(JSON.stringify(r.byTestId("admin-accept-sentence").children)).toMatch(
      /Hal invited you to be an admin/,
    );
  });

  it("says a second sign-in step follows, and that a co-admin invite is confirmed by an admin first", async () => {
    expect(allText(await open())).toMatch(/second sign-in step/i);
    expect(allText(await open(world(coAdminInvite)))).toMatch(/admin .*confirm/i);
  });

  it("looks the token up once, in the body, never in the path; clears the saved token", async () => {
    const a = world();
    const device = createFakeDevice();
    device.secureStore.set(
      "pendingInvite",
      JSON.stringify({ kind: "admin", token: ADMIN_TOKEN, savedAt: 0 }),
    );
    await open(a, { device });
    expect(a.callsTo("POST", "/v1/admin-invites/lookup")[0]?.body).toEqual({ token: ADMIN_TOKEN });
    expect(a.calls.some((c) => c.path.includes(ADMIN_TOKEN))).toBe(false);
    expect(device.secureStore.get("pendingInvite")).toBeNull();
  });
});

describe("[US1-2] accepting an operator invite", () => {
  it("makes the caller an admin at once: invalidates me and opens the Admin tab (the gate then sets up the second step)", async () => {
    const a = world();
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.me, adminMe(0));
    const meBefore = a.callsTo("GET", "/v1/me").length;
    await press(r, "admin-accept-button");
    expect(a.callsTo("POST", "/v1/admin-invites/accept")[0]?.body).toEqual({ token: ADMIN_TOKEN });
    // fetched now (an invalidation alone refetches nothing when no screen watches `me`)
    expect(a.callsTo("GET", "/v1/me").length).toBeGreaterThan(meBefore);
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
  });
});

describe("[US2-2] accepting a co-admin invite", () => {
  it("shows 'Waiting for an admin to confirm' and closes to Home", async () => {
    const a = world(coAdminInvite);
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(JSON.stringify(r.byTestId("admin-accept-waiting").children)).toMatch(
      /Waiting for an admin to confirm/,
    );
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    await press(r, "admin-accept-close");
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });
});

describe("decline, close and the closed states", () => {
  it("Decline calls decline and goes to Home", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "admin-decline-button");
    expect(a.callsTo("POST", "/v1/admin-invites/decline").length).toBe(1);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });

  it("an invalid token shows only 'no longer valid' and nothing about any organization", async () => {
    const r = await open(world({ state: "invalid" }));
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
    expect(allText(r)).not.toMatch(/Chargers|HCYFL/);
  });

  it("a missing token is the invalid state", async () => {
    const r = await renderApp(<AcceptAdminInvite />, { api: world(), params: {} });
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
  });

  it("an invite that went invalid meanwhile (410) shows the invalid state", async () => {
    const a = world();
    a.fail("POST", "/v1/admin-invites/accept", { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
  });

  it("already an admin: says so and offers no Accept (the invite closes)", async () => {
    const a = world({ state: "already_admin" });
    const r = await open(a);
    expect(JSON.stringify(r.byTestId("admin-accept-sentence").children)).toMatch(
      /already an admin/,
    );
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    expect(a.callsTo("POST", "/v1/admin-invites/accept").length).toBe(1);
  });

  it("your own invite: says so", async () => {
    const r = await open(world({ state: "own_invite" }));
    expect(r.queryByTestId("admin-accept-own")).not.toBeNull();
  });

  it("offline: banner with Retry", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-accept-sentence")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "accept admin invite", (v) => open(world(), v));
itIsAccessible("[FR-026] [SC-007]", "accept admin invite, co-admin", (v) =>
  open(world(coAdminInvite), v),
);

describe("[US1-6] a team-role invite", () => {
  it("names the role, position, team and season, and says no second sign-in step is needed", async () => {
    const r = await open(world(coachInvite));
    expect(JSON.stringify(r.byTestId("admin-accept-sentence").children)).toMatch(
      /Hal invited you to join Boerne Youth Chargers/,
    );
    expect(JSON.stringify(r.byTestId("admin-accept-role-line").children)).toContain(
      "Coach: head coach of 3rd–4th White (Fall 2027)",
    );
    expect(JSON.stringify(r.byTestId("admin-accept-mfa-line").children)).toContain(
      "No second sign-in step is needed.",
    );
    expect(allText(r)).not.toMatch(/Face ID/);
  });

  it("a role with no position reads 'a team manager on …'", async () => {
    const r = await open(
      world({
        ...coachInvite,
        role: { key: "team_manager", label: "Team manager", needsMfa: false, isAdmin: false },
        team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: null },
      }),
    );
    expect(JSON.stringify(r.byTestId("admin-accept-role-line").children)).toContain(
      "Team manager: a team manager on 3rd–4th White (Fall 2027)",
    );
  });

  it("an admin invite has no role line and keeps 002's second-step line", async () => {
    const r = await open(world(coAdminInvite));
    expect(r.queryByTestId("admin-accept-role-line")).toBeNull();
    expect(JSON.stringify(r.byTestId("admin-accept-mfa-line").children)).toMatch(
      /second sign-in step/,
    );
  });

  it("already on the team (lookup): says so, nothing changed, no Accept", async () => {
    const r = await open(world({ state: "already_on_team" }));
    expect(JSON.stringify(r.byTestId("admin-accept-already-on-team").children)).toContain(
      "You're already on this team",
    );
    expect(allText(r)).toContain("Nothing changed. You can find it under Manage.");
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
  });

  it("already on the team (answer to Accept): names the team", async () => {
    // Added to the team by another admin between the lookup and the tap: Accept answers already_on_team.
    const lookups: Record<string, unknown> = { [ADMIN_TOKEN]: coachInvite };
    const r = await open(
      newApi({
        me: aliceMe,
        admin: { orgs: [], activity: {}, acceptances: {}, lookups: lookups as never },
      }),
    );
    lookups[ADMIN_TOKEN] = { state: "already_on_team" };
    await press(r, "admin-accept-button");
    expect(JSON.stringify(r.byTestId("admin-accept-already-on-team").children)).toContain(
      "You're already on 3rd–4th White",
    );
  });
});

describe("[D19] the staff-alerts ask right after Accept", () => {
  it("shows the invite prompt before the waiting state; 'Not now' records a no (invite wording) and shows the wait", async () => {
    const r = await open(world(coachInvite));
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).not.toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).toBeNull();
    expect(r.focus.testID()).toBe("invite-notifications-heading");
    expect(allText(r)).toContain("Want a heads-up when an admin confirms you?");
    await press(r, "invite-notifications-not-now");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("'Turn on alerts' registers this phone, records the yes, and marks it answered for the Teams tab", async () => {
    const device = createFakeDevice();
    const r = await open(world(coachInvite), { device });
    await press(r, "admin-accept-button");
    await press(r, "invite-notifications-allow");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
    expect(device.secureStore.get(answeredKey)).toBe("true");
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("an admin role is not asked (the Admin gate asks for its own notices)", async () => {
    const r = await open(world(coAdminInvite));
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("already answered on this phone (here or on the Teams tab): straight to the wait", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    device.secureStore.set(versionKey, "push.staff_notices.v2");
    const r = await open(world(coachInvite), { device });
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("push not available on this build: no ask", async () => {
    mockAppVariant = "personal";
    try {
      const r = await open(world(coachInvite));
      await press(r, "admin-accept-button");
      expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
      expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
    } finally {
      mockAppVariant = "dev";
    }
  });
});

itIsAccessible("[FR-026] [SC-007]", "accept a coach invite", (v) => open(world(coachInvite), v));
itIsAccessible("[FR-026] [SC-007]", "the staff-alerts ask after Accept", async (v) => {
  const r = await open(world(coachInvite), v);
  await press(r, "admin-accept-button");
  return r;
});

describe("[006 fix 2] the wording follows the invite's role (isAdmin, needsMfa, label)", () => {
  /** Answer the alerts ask (if shown) so the waiting state appears. */
  const acceptAndWait = async (r: Awaited<ReturnType<typeof open>>) => {
    await press(r, "admin-accept-button");
    if (r.queryByTestId("invite-notifications-not-now"))
      await press(r, "invite-notifications-not-now");
  };

  it("a coach waits as 'not a coach yet' with no second sign-in step promised", async () => {
    const r = await open(world(coachInvite));
    await acceptAndWait(r);
    const text = allText(r);
    expect(text).toContain("Waiting for an admin to confirm");
    expect(text).toContain(
      "You’re not a coach yet. You’ll get a notice in Activity once an admin of the organization confirms it’s you.",
    );
    expect(text).not.toMatch(/admin yet|second sign-in/i);
  });

  it("a role that needs a second step (not an admin) says so and still doesn't call them an admin", async () => {
    const r = await open(
      world({
        ...coachInvite,
        role: { key: "scorer", label: "Scorekeeper", needsMfa: true, isAdmin: false },
      }),
    );
    await acceptAndWait(r);
    expect(allText(r)).toContain(
      "You’re not a scorekeeper yet. You’ll get a notice in Activity once an admin of the organization confirms it’s you, and then you’ll set up your second sign-in step.",
    );
  });

  it("an admin keeps 002's words exactly", async () => {
    const r = await open(world(coAdminInvite));
    await acceptAndWait(r);
    expect(allText(r)).toContain(
      "You’re not an admin yet. You’ll get a notice in Activity once an admin of the organization confirms it’s you, and then you’ll set up your second sign-in step.",
    );
  });

  it("the header title: 'Admin invitation' for an admin invite, 'Invitation' for any other role", async () => {
    await open(world(coAdminInvite));
    expect(harness.title).toBe("Admin invitation");
    await open(world(coachInvite));
    expect(harness.title).toBe("Invitation");
  });
});

itIsAccessibleLargest("[FR-026] [SC-007]", "accept a coach invite", (v) =>
  open(world(coachInvite), v),
);
itIsAccessibleLargest("[FR-026] [SC-007]", "accept an admin invite, co-admin", (v) =>
  open(world(coAdminInvite), v),
);
itIsAccessibleLargest("[FR-026] [SC-007]", "a coach waiting for an admin to confirm", async (v) => {
  const r = await open(world(coachInvite), { ...v });
  await press(r, "admin-accept-button");
  await press(r, "invite-notifications-not-now");
  return r;
});
