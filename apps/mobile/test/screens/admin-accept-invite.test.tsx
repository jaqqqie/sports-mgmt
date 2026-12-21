/**
 * T041 [US1/US2] Accept admin invite: `@/app/admin-invite/accept` (modal over the tabs), param `{ t: <token> }`
 * (contracts/links.md). US1-1/US1-2 (operator invite: admin at once, then the Admin tab and MFA setup),
 * US2-2 (025: a co-admin invite is an admin at once too), US2-4 (no longer valid: nothing about the org),
 * edge "already an admin" and own invite, FR-015 (operator shown as "Sports app team" and that a second
 * sign-in step follows), FR-027 (row "Accept admin invite": focus the invitation sentence; close goes to Home).
 * 025: the wrong-address and no-email views, the Joined view (head place taken, team archived), and the staff landing.
 * Ids: admin-accept-sentence (focus), admin-accept-button, admin-decline-button, admin-accept-wrong-address,
 * admin-accept-switch-account, admin-accept-no-email, admin-accept-joined, admin-accept-continue, admin-accept-invalid, admin-accept-already, admin-accept-own, admin-accept-close.
 * 006 (US1, D19, FR-013): admin-accept-role-line, admin-accept-mfa-line, admin-accept-already-on-team; the staff-alerts ask
 * right after Accept (teams-notifications-* for a team role, invite-notifications-* for an org-wide role) for a non-admin role,
 * only when push is available and this adult hasn't answered.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { AdminInviteAcceptResponse } from "@sm/contracts";
import { queryKeys } from "@/api/keys";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { allText, itIsAccessible, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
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
} as const;
const coAdminInvite = {
  ...operatorInvite,
  inviter: { kind: "adult", firstName: "Hal" },
} as const;
/** A team role: no second step. Role words are data (the label and position label come from the lookup). */
const coachInvite = {
  ...coAdminInvite,
  role: { key: "coach", label: "Coach", needsMfa: false, isAdmin: false },
  team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: "Head coach" },
} as const;
/** Manage shows for them (an admin of an org elsewhere), so a landing with no team opens it. */
const FAKE_TEAM = "7e000000-0000-4000-8000-000000000001";
const manageMe = { ...aliceMe, admin: { ...aliceMe.admin, orgCount: 1 } };
const world = (
  lookup: unknown = operatorInvite,
  acceptAnswer?: AdminInviteAcceptResponse,
  me: typeof aliceMe = aliceMe,
) =>
  newApi({
    me,
    admin: {
      orgs: [],
      activity: {},
      lookups: { [ADMIN_TOKEN]: lookup as never },
      ...(acceptAnswer ? { acceptAnswer } : {}),
    },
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

  it("says a second sign-in step follows, and that nobody has to confirm it first (025)", async () => {
    expect(allText(await open())).toMatch(/second sign-in step/i);
    const co = allText(await open(world(coAdminInvite)));
    expect(co).toContain(
      "You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything.",
    );
    expect(co).not.toMatch(/confirm|waiting|approv/i);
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
  it("[025 FR-001] is an admin at once: no waiting view, the Admin tab opens", async () => {
    const a = world(coAdminInvite);
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.me, adminMe(0));
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-joined")).toBeNull();
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
  });
});

describe("[025 FR-004] [FR-006] the address views", () => {
  const wrong = { state: "wrong_address", maskedEmail: "d•••@example.test" };

  it("a lookup of wrong_address shows only the masked address, no org or inviter, and no Accept", async () => {
    const r = await open(world(wrong));
    expect(r.focus.testID()).toBe("admin-accept-wrong-address");
    expect(textOf(r.byTestId("admin-accept-wrong-address"))).toBe(
      "This invite is for a different email address",
    );
    expect(allText(r)).toContain(
      "It was sent to d•••@example.test. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.",
    );
    expect(allText(r)).not.toMatch(/Chargers|HCYFL|Hal/);
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
  });

  it("'Sign out and use another email' keeps the invite (as an admin invite) and signs out locally", async () => {
    const device = createFakeDevice();
    const a = world(wrong);
    const r = await open(a, { device });
    await press(r, "admin-accept-switch-account");
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(JSON.parse(device.secureStore.get("pendingInvite") ?? "null")).toMatchObject({
      kind: "admin",
      token: ADMIN_TOKEN,
    });
  });

  it("Close goes to Home", async () => {
    const r = await open(world(wrong));
    await press(r, "admin-accept-close");
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });

  it("an accept answered invite_wrong_address refetches the lookup and shows the same view", async () => {
    const lookups: Record<string, unknown> = { [ADMIN_TOKEN]: coAdminInvite };
    const a = newApi({
      me: aliceMe,
      admin: { orgs: [], activity: {}, lookups: lookups as never },
    });
    const r = await open(a);
    lookups[ADMIN_TOKEN] = wrong;
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-wrong-address")).not.toBeNull();
  });

  it("an invite made for a phone number: 'This invite can’t be used'", async () => {
    const r = await open(world({ state: "no_email" }));
    expect(r.focus.testID()).toBe("admin-accept-no-email");
    expect(textOf(r.byTestId("admin-accept-no-email"))).toBe("This invite can’t be used");
    expect(allText(r)).toContain(
      "It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.",
    );
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
  });

  it("an accept answered invite_no_email shows the same view", async () => {
    const a = world(coAdminInvite);
    a.fail("POST", "/v1/admin-invites/accept", { status: 410, code: "invite_no_email" });
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-no-email")).not.toBeNull();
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
        admin: { orgs: [], activity: {}, lookups: lookups as never },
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
  it("a team role shows the Teams ask first; 'Not now' records a no under push.staff_notices.v3 and lands on Manage", async () => {
    const r = await open(world(coachInvite));
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(r.focus.testID()).toBe("teams-notifications-heading");
    expect(allText(r)).toContain("Get alerts about your teams?");
    expect(r.router.lastHref()).toBeNull();
    await press(r, "teams-notifications-not-now");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.v3",
    });
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${FAKE_TEAM}`);
  });

  it("'Turn on alerts' registers this phone, records the yes, and marks it answered for the Teams tab", async () => {
    const device = createFakeDevice();
    const r = await open(world(coachInvite), { device });
    await press(r, "admin-accept-button");
    await press(r, "teams-notifications-allow");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.v3",
    });
    expect(device.secureStore.get(answeredKey)).toBe("true");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${FAKE_TEAM}`);
  });

  it("an admin role is not asked (the Admin gate asks for its own notices)", async () => {
    const r = await open(world(coAdminInvite));
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
  });

  it("already answered on this phone (here or on the Teams tab): straight to the landing", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    device.secureStore.set(versionKey, "push.staff_notices.v3");
    const r = await open(world(coachInvite), { device });
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${FAKE_TEAM}`);
  });

  it("push not available on this build: no ask", async () => {
    mockAppVariant = "personal";
    try {
      const r = await open(world(coachInvite));
      await press(r, "admin-accept-button");
      expect(r.queryByTestId("teams-notifications-prompt")).toBeNull();
      expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${FAKE_TEAM}`);
    } finally {
      mockAppVariant = "dev";
    }
  });
});

describe("[025 FR-010] the landing and the Joined view of a staff Accept", () => {
  const TEAM = "7e000000-0000-4000-8000-000000000001";
  const answered = () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    device.secureStore.set(versionKey, "push.staff_notices.v3");
    return device;
  };
  const staff = (over: Partial<Extract<AdminInviteAcceptResponse, { state: "staff" }>> = {}) =>
    ({
      state: "staff",
      teamId: TEAM,
      position: "head",
      positionLabel: "Head coach",
      headTaken: false,
      noTeam: false,
      ...over,
    }) as const;
  const navCalls = (r: Awaited<ReturnType<typeof open>>) =>
    r.router.calls.map((c) => [c.method, c.href]);

  it("a team the person can open: Manage, then the team page on top of it", async () => {
    const r = await open(world(coachInvite, staff()), { device: answered() });
    await press(r, "admin-accept-button");
    expect(navCalls(r)).toEqual([
      ["dismissTo", "/(tabs)/admin"],
      ["push", `/(tabs)/admin/teams/${TEAM}`],
    ]);
  });

  it("no team to open (teamId null): Manage only", async () => {
    const r = await open(world(coachInvite, staff({ teamId: null }), manageMe), {
      device: answered(),
    });
    await press(r, "admin-accept-button");
    expect(navCalls(r)).toEqual([["dismissTo", "/(tabs)/admin"]]);
  });

  it("no team to open and no Manage tab for them: Home, not the hidden tab", async () => {
    const r = await open(world(coachInvite, staff({ teamId: null })), { device: answered() });
    await press(r, "admin-accept-button");
    expect(navCalls(r)).toEqual([["dismissTo", "/(tabs)/home"]]);
  });

  it("the head place was taken: the Joined view names the team and the assistant place, then Continue lands", async () => {
    const r = await open(
      world(
        coachInvite,
        staff({ position: "assistant", positionLabel: "Assistant", headTaken: true }),
      ),
      { device: answered() },
    );
    await press(r, "admin-accept-button");
    expect(r.focus.testID()).toBe("admin-accept-joined");
    expect(textOf(r.byTestId("admin-accept-joined"))).toBe(
      "You’ve joined 3rd–4th White as an assistant",
    );
    expect(allText(r)).toContain(
      "Head coach was already taken, so you joined as an assistant. Your admins have been told.",
    );
    expect(r.router.calls).toEqual([]);
    await press(r, "admin-accept-continue");
    expect(navCalls(r)).toEqual([
      ["dismissTo", "/(tabs)/admin"],
      ["push", `/(tabs)/admin/teams/${TEAM}`],
    ]);
  });

  it("the team was archived: 'You’ve joined {org}', on staff with no team, then Manage", async () => {
    const r = await open(
      world(
        coachInvite,
        staff({ teamId: null, position: null, positionLabel: null, noTeam: true }),
        manageMe,
      ),
      { device: answered() },
    );
    await press(r, "admin-accept-button");
    expect(textOf(r.byTestId("admin-accept-joined"))).toBe("You’ve joined Boerne Youth Chargers");
    expect(allText(r)).toContain(
      "The team you were invited to was archived, so you’re on staff with no team for now. An admin can add you to a team.",
    );
    await press(r, "admin-accept-continue");
    expect(navCalls(r)).toEqual([["dismissTo", "/(tabs)/admin"]]);
  });

  it("the Joined view comes after the alerts ask", async () => {
    const r = await open(
      world(
        coachInvite,
        staff({ position: "assistant", positionLabel: "Assistant", headTaken: true }),
      ),
    );
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("teams-notifications-prompt")).not.toBeNull();
    expect(r.queryByTestId("admin-accept-joined")).toBeNull();
    await press(r, "teams-notifications-not-now");
    expect(r.queryByTestId("admin-accept-joined")).not.toBeNull();
  });

  it("accepting refreshes me, the notices and my teams", async () => {
    const r = await open(world(coachInvite, staff()), { device: answered() });
    const seen: unknown[] = [];
    const spy = jest.spyOn(r.queryClient, "invalidateQueries").mockImplementation((f) => {
      seen.push((f as { queryKey?: unknown } | undefined)?.queryKey);
      return Promise.resolve();
    });
    await press(r, "admin-accept-button");
    spy.mockRestore();
    expect(seen).toEqual(
      expect.arrayContaining([queryKeys.me, queryKeys.notices, queryKeys.myTeams]),
    );
  });
});

itIsAccessible("[FR-026] [SC-007]", "accept a coach invite", (v) => open(world(coachInvite), v));
itIsAccessible("[FR-026] [SC-007]", "accept admin invite, wrong address", (v) =>
  open(world({ state: "wrong_address", maskedEmail: "d•••@example.test" }), v),
);
itIsAccessible("[FR-026] [SC-007]", "accept admin invite, no email", (v) =>
  open(world({ state: "no_email" }), v),
);
itIsAccessible("[FR-026] [SC-007]", "the staff-alerts ask after Accept", async (v) => {
  const r = await open(world(coachInvite), v);
  await press(r, "admin-accept-button");
  return r;
});

describe("[006 fix 2] the wording follows the invite's role (isAdmin, needsMfa, label)", () => {
  it("a role that needs a second step (not an admin, a team role) says so on the invitation", async () => {
    const r = await open(
      world({
        ...coachInvite,
        role: { key: "scorer", label: "Scorekeeper", needsMfa: true, isAdmin: false },
      }),
    );
    expect(allText(r)).toContain(
      "You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything.",
    );
  });

  it("an org-wide role that needs one says it is set up on this phone right after Accept", async () => {
    const r = await open(
      world({
        ...coachInvite,
        role: {
          key: "registrar",
          label: "Registrar",
          description: "Handles sign-ups",
          needsMfa: true,
          isAdmin: false,
          scope: "org",
        },
        team: null,
      }),
    );
    expect(textOf(r.byTestId("admin-accept-mfa-line"))).toBe(
      "This role needs a second sign-in step. You’ll set it up on this phone right after you accept.",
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
itIsAccessibleLargest("[FR-026] [SC-007]", "the Joined view (head place taken)", async (v) => {
  const device = createFakeDevice();
  device.secureStore.set(answeredKey, "true");
  device.secureStore.set(versionKey, "push.staff_notices.v3");
  const r = await open(
    world(coachInvite, {
      state: "staff",
      teamId: null,
      position: "assistant",
      positionLabel: "Assistant",
      headTaken: true,
      noTeam: false,
    }),
    { ...v, device },
  );
  await press(r, "admin-accept-button");
  return r;
});
itIsAccessible("[FR-026] [SC-007]", "the Joined view (team archived)", async (v) => {
  const device = createFakeDevice();
  device.secureStore.set(answeredKey, "true");
  device.secureStore.set(versionKey, "push.staff_notices.v3");
  const r = await open(
    world(coachInvite, {
      state: "staff",
      teamId: null,
      position: null,
      positionLabel: null,
      headTaken: false,
      noTeam: true,
    }),
    { ...v, device },
  );
  await press(r, "admin-accept-button");
  return r;
});
