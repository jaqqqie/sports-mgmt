/**
 * 025 (specs/025-invite-accept-no-approval, contracts/api.md §9.2 and §9.3): the new views of the two accept screens, from the
 * contract and not from the code: "wrong address" (FR-004), "no email" (FR-006), the Joined view of a staff accept whose head place
 * was taken or whose team was archived (FR-010), the second-step line without a confirmation, and "Sign out and use another email".
 * Each view runs `expectAccessible` in light and dark, on the phone and the iPad, and at the largest text size.
 * Needs of the fake API (contracts §4): `world.lookups[token]` and `admin.lookups[token]` take the states `wrong_address` and
 * `no_email`; `admin.acceptAnswer` takes the `staff` answer with `headTaken` / `noTeam`; the accept and decline routes answer
 * 403 invite_wrong_address / 410 invite_no_email for those lookup states.
 * Ids: accept-wrong-address, accept-no-email, accept-switch-account, accept-close, accept-effect, accept-submit, accept-decline;
 * admin-accept-wrong-address, admin-accept-no-email, admin-accept-switch-account, admin-accept-close, admin-accept-joined,
 * admin-accept-continue, admin-accept-mfa-line, admin-accept-button.
 */
import { describe, expect, it } from "@jest/globals";
import type { AdminInviteAcceptResponse } from "@sm/contracts";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import AcceptInvite from "@/app/invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { allText, itIsAccessible, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { ADMIN_TOKEN, AID } from "../admin-fixtures";
import { aliceMe, ID, INVITE_TOKEN } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const FORBIDDEN = /confirm|waiting|approv/i;

/* ---------------------------------------------------------------- guardian screen */
const wrongG = { state: "wrong_address", maskedEmail: "g•••@example.test" } as const;
const noEmailG = { state: "no_email" } as const;
const validG = {
  state: "valid",
  inviteId: ID.invite1,
  inviterFirstName: "Alice",
  childFirstName: "Sam",
  relationship: "grandparent",
} as const;
const guardianWorld = (lookup: unknown) =>
  newApi({
    me: { ...aliceMe, email: "someone.else@example.test" },
    lookups: { [INVITE_TOKEN]: lookup as never },
    acceptChildId: ID.c1,
  });
const openGuardian = (lookup: unknown, extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptInvite />, {
    api: guardianWorld(lookup),
    params: { t: INVITE_TOKEN },
    ...extra,
  });

describe("[FR-004, SC-002, contracts §9.2] guardian accept: the wrong-address view", () => {
  it("focuses its heading and says whose address it was sent to, partly hidden", async () => {
    const r = await openGuardian(wrongG);
    expect(r.focus.testID()).toBe("accept-wrong-address");
    expect(textOf(r.byTestId("accept-wrong-address"))).toBe(
      "This invite is for a different email address",
    );
    expect(allText(r)).toContain(
      "It was sent to g•••@example.test. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.",
    );
  });

  it("shows nothing about the child or the inviter, and offers neither Accept nor Decline", async () => {
    const r = await openGuardian(wrongG);
    expect(allText(r)).not.toMatch(/Alice|Sam|grandparent/);
    expect(r.queryByTestId("accept-submit")).toBeNull();
    expect(r.queryByTestId("accept-decline")).toBeNull();
    expect(allText(r)).not.toMatch(FORBIDDEN);
  });

  it("has 'Sign out and use another email' and 'Close', named as the contract says", async () => {
    const r = await openGuardian(wrongG);
    expect(textOf(r.byTestId("accept-switch-account"))).toBe("Sign out and use another email");
    expect(textOf(r.byTestId("accept-close"))).toBe("Close");
  });

  it("'Sign out and use another email' signs out on this phone only and keeps this invite for after the next sign-in", async () => {
    const device = createFakeDevice();
    const a = guardianWorld(wrongG);
    const r = await renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN }, device });
    await press(r, "accept-switch-account");
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(JSON.parse(device.secureStore.get("pendingInvite") ?? "null")).toMatchObject({
      token: INVITE_TOKEN,
      kind: "guardian",
    });
  });

  it("an accept that the server answers with invite_wrong_address shows this view too, after one more look at the invite", async () => {
    const lookups: Record<string, unknown> = { [INVITE_TOKEN]: validG };
    const a = newApi({ me: aliceMe, lookups: lookups as never, acceptChildId: ID.c1 });
    const r = await renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN } });
    lookups[INVITE_TOKEN] = wrongG;
    a.fail("POST", "/v1/invites/accept", { status: 403, code: "invite_wrong_address" });
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-wrong-address")).not.toBeNull();
    expect(r.router.calls.some((c) => c.method === "dismissTo")).toBe(false);
  });

  it("a decline answered with invite_wrong_address does the same", async () => {
    const lookups: Record<string, unknown> = { [INVITE_TOKEN]: validG };
    const a = newApi({ me: aliceMe, lookups: lookups as never, acceptChildId: ID.c1 });
    const r = await renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN } });
    lookups[INVITE_TOKEN] = wrongG;
    a.fail("POST", "/v1/invites/decline", { status: 403, code: "invite_wrong_address" });
    await press(r, "accept-decline");
    expect(r.queryByTestId("accept-wrong-address")).not.toBeNull();
  });

  it("Close goes to the Family root", async () => {
    const r = await openGuardian(wrongG);
    await press(r, "accept-close");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });
});

describe("[FR-006, contracts §9.2] guardian accept: the no-email view", () => {
  it("says the invite can't be used and what to do, and names nobody", async () => {
    const r = await openGuardian(noEmailG);
    expect(r.focus.testID()).toBe("accept-no-email");
    expect(textOf(r.byTestId("accept-no-email"))).toBe("This invite can’t be used");
    expect(allText(r)).toContain(
      "It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.",
    );
    expect(allText(r)).not.toMatch(/Alice|Sam|grandparent/);
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(r.queryByTestId("accept-submit")).toBeNull();
    expect(textOf(r.byTestId("accept-close"))).toBe("Close");
  });

  it("an accept that the server answers with invite_no_email shows the same view", async () => {
    const a = guardianWorld(validG);
    a.fail("POST", "/v1/invites/accept", { status: 410, code: "invite_no_email" });
    const r = await renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN } });
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-no-email")).not.toBeNull();
  });
});

describe("[FR-001, FR-007, contracts §9.2] guardian accept: the invitation says what accepting does", () => {
  it("one line, no step to wait for", async () => {
    const r = await openGuardian(validG);
    expect(textOf(r.byTestId("accept-effect"))).toBe(
      "When you accept, you’ll see Sam’s profile and updates straight away.",
    );
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(r.queryByTestId("accept-waiting")).toBeNull();
  });
});

itIsAccessible("[FR-004] [SC-007]", "guardian accept, wrong address", (v) =>
  openGuardian(wrongG, v),
);
itIsAccessible("[FR-006] [SC-007]", "guardian accept, no email", (v) => openGuardian(noEmailG, v));
itIsAccessible("[FR-001] [SC-007]", "guardian accept, the invitation", (v) =>
  openGuardian(validG, v),
);
itIsAccessibleLargest("[FR-004] [SC-007]", "guardian accept, wrong address", (v) =>
  openGuardian(wrongG, v),
);
itIsAccessibleLargest("[FR-006] [SC-007]", "guardian accept, no email", (v) =>
  openGuardian(noEmailG, v),
);

/* ---------------------------------------------------------------- org and league screen */
const TEAM = "7e000000-0000-4000-8000-000000000001";
const ALICE = "00000000-0000-4000-8000-0000000000a1";
const wrongA = { state: "wrong_address", maskedEmail: "d•••@example.test" } as const;
const noEmailA = { state: "no_email" } as const;
const coAdmin = {
  state: "valid",
  inviteId: AID.invite1,
  inviter: { kind: "adult", firstName: "Hal" },
  orgName: "Boerne Youth Chargers",
  leagueName: "HCYFL",
} as const;
const coach = {
  ...coAdmin,
  role: { key: "coach", label: "Coach", needsMfa: false, isAdmin: false },
  team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: "Head coach" },
} as const;
const registrar = {
  ...coAdmin,
  role: {
    key: "registrar",
    label: "Registrar",
    description: "Handles sign-ups",
    needsMfa: true,
    isAdmin: false,
    scope: "org",
  },
  team: null,
} as const;
const leagueInvite = {
  state: "valid_league",
  inviteId: AID.invite2,
  inviter: { kind: "operator" },
  leagueName: "HCYFL",
  role: { label: "League admin", description: "Runs the league", needsMfa: true },
} as const;

const orgWorld = (lookup: unknown, acceptAnswer?: AdminInviteAcceptResponse) =>
  newApi({
    me: aliceMe,
    admin: {
      orgs: [],
      activity: {},
      lookups: { [ADMIN_TOKEN]: lookup as never },
      ...(acceptAnswer ? { acceptAnswer } : {}),
    },
  });
/** The staff-alerts ask has been answered on this phone, so the Joined view is the first thing after Accept. */
const answeredDevice = () => {
  const device = createFakeDevice();
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptAnswered}.${ALICE}`, "true");
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptVersion}.${ALICE}`, "push.staff_notices.v3");
  return device;
};
const openOrg = (
  lookup: unknown,
  extra: Record<string, unknown> = {},
  answer?: AdminInviteAcceptResponse,
) =>
  renderApp(<AcceptAdminInvite />, {
    api: orgWorld(lookup, answer),
    params: { t: ADMIN_TOKEN },
    ...extra,
  });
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
const headTaken = staff({ position: "assistant", positionLabel: "Assistant", headTaken: true });
const noTeam = staff({ teamId: null, position: null, positionLabel: null, noTeam: true });
/** Accept as a coach and stop on the Joined view. */
const joined = async (answer: AdminInviteAcceptResponse, extra: Record<string, unknown> = {}) => {
  const r = await openOrg(coach, { device: answeredDevice(), ...extra }, answer);
  await press(r, "admin-accept-button");
  return r;
};

describe("[FR-004, SC-002, contracts §9.3] org and league accept: the wrong-address view", () => {
  it("heading, masked address, and nothing about the org, league, team or inviter (any kind of invite looks the same to the wrong address)", async () => {
    const r = await openOrg(wrongA);
    expect(r.focus.testID()).toBe("admin-accept-wrong-address");
    expect(textOf(r.byTestId("admin-accept-wrong-address"))).toBe(
      "This invite is for a different email address",
    );
    expect(allText(r)).toContain(
      "It was sent to d•••@example.test. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.",
    );
    expect(allText(r)).not.toMatch(/Chargers|HCYFL|Hal|White|Coach|League admin/);
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    expect(r.queryByTestId("admin-decline-button")).toBeNull();
  });

  it("names its two buttons as the contract says; 'Sign out' keeps the invite as an admin invite", async () => {
    const device = createFakeDevice();
    const a = orgWorld(wrongA);
    const r = await renderApp(<AcceptAdminInvite />, {
      api: a,
      params: { t: ADMIN_TOKEN },
      device,
    });
    expect(textOf(r.byTestId("admin-accept-switch-account"))).toBe(
      "Sign out and use another email",
    );
    expect(textOf(r.byTestId("admin-accept-close"))).toBe("Close");
    await press(r, "admin-accept-switch-account");
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(JSON.parse(device.secureStore.get("pendingInvite") ?? "null")).toMatchObject({
      token: ADMIN_TOKEN,
      kind: "admin",
    });
  });

  it("an accept answered invite_wrong_address shows the view after a fresh lookup", async () => {
    const lookups: Record<string, unknown> = { [ADMIN_TOKEN]: coAdmin };
    const a = newApi({ me: aliceMe, admin: { orgs: [], activity: {}, lookups: lookups as never } });
    const r = await renderApp(<AcceptAdminInvite />, { api: a, params: { t: ADMIN_TOKEN } });
    lookups[ADMIN_TOKEN] = wrongA;
    a.fail("POST", "/v1/admin-invites/accept", { status: 403, code: "invite_wrong_address" });
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-wrong-address")).not.toBeNull();
    expect(r.router.calls).toEqual([]);
  });
});

describe("[FR-006, contracts §9.3] org and league accept: the no-email view", () => {
  it("says the invite can't be used and names nobody", async () => {
    const r = await openOrg(noEmailA);
    expect(r.focus.testID()).toBe("admin-accept-no-email");
    expect(textOf(r.byTestId("admin-accept-no-email"))).toBe("This invite can’t be used");
    expect(allText(r)).toContain(
      "It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.",
    );
    expect(allText(r)).not.toMatch(/Chargers|HCYFL|Hal/);
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
  });

  it("an accept answered invite_no_email shows the same view", async () => {
    const a = orgWorld(coAdmin);
    a.fail("POST", "/v1/admin-invites/accept", { status: 410, code: "invite_no_email" });
    const r = await renderApp(<AcceptAdminInvite />, { api: a, params: { t: ADMIN_TOKEN } });
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-no-email")).not.toBeNull();
  });
});

describe("[FR-010, contracts §9.3] org accept: the Joined view", () => {
  it("head place taken: 'You’ve joined {team} as an assistant', who was told, and Continue", async () => {
    const r = await joined(headTaken);
    expect(r.focus.testID()).toBe("admin-accept-joined");
    expect(textOf(r.byTestId("admin-accept-joined"))).toBe(
      "You’ve joined 3rd–4th White as an assistant",
    );
    expect(allText(r)).toContain(
      "Head coach was already taken, so you joined as an assistant. Your admins have been told.",
    );
    expect(textOf(r.byTestId("admin-accept-continue"))).toBe("Continue");
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(r.router.calls).toEqual([]);
  });

  it("team archived: 'You’ve joined {org}', on staff with no team", async () => {
    const r = await joined(noTeam);
    expect(r.focus.testID()).toBe("admin-accept-joined");
    expect(textOf(r.byTestId("admin-accept-joined"))).toBe("You’ve joined Boerne Youth Chargers");
    expect(allText(r)).toContain(
      "The team you were invited to was archived, so you’re on staff with no team for now. An admin can add you to a team.",
    );
    expect(allText(r)).not.toMatch(FORBIDDEN);
  });

  it("an ordinary staff accept goes straight to its landing, with no Joined view", async () => {
    const r = await joined(staff());
    expect(r.queryByTestId("admin-accept-joined")).toBeNull();
    expect(r.router.calls.length).toBeGreaterThan(0);
  });
});

describe("[contracts §9.3] the second-step line no longer mentions a confirmation", () => {
  it("an admin role that needs the step says it is set up next, before anything shows", async () => {
    const r = await openOrg({
      ...coAdmin,
      role: {
        key: "org_admin",
        label: "Admin",
        description: "",
        needsMfa: true,
        isAdmin: true,
        scope: "org",
      },
    });
    expect(textOf(r.byTestId("admin-accept-mfa-line"))).toBe(
      "You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything.",
    );
  });

  it("an org-wide role that needs it says it is set up on this phone right after Accept", async () => {
    const r = await openOrg(registrar);
    expect(textOf(r.byTestId("admin-accept-mfa-line"))).toBe(
      "This role needs a second sign-in step. You’ll set it up on this phone right after you accept.",
    );
  });

  it("a role that needs none says so", async () => {
    const r = await openOrg(coach);
    expect(textOf(r.byTestId("admin-accept-mfa-line"))).toBe("No second sign-in step is needed.");
  });

  it("no invitation view says confirm, waiting or approve, and none offers a waiting state", async () => {
    for (const lookup of [coAdmin, coach, registrar, leagueInvite]) {
      const r = await openOrg(lookup);
      expect(allText(r)).not.toMatch(FORBIDDEN);
    }
  });
});

itIsAccessible("[FR-004] [SC-007]", "org accept, wrong address", (v) => openOrg(wrongA, v));
itIsAccessible("[FR-006] [SC-007]", "org accept, no email", (v) => openOrg(noEmailA, v));
itIsAccessible("[FR-010] [SC-007]", "org accept, the Joined view (head place taken)", (v) =>
  joined(headTaken, v),
);
itIsAccessible("[FR-010] [SC-007]", "org accept, the Joined view (team archived)", (v) =>
  joined(noTeam, v),
);
itIsAccessible("[FR-003] [SC-007]", "league accept, the invitation", (v) =>
  openOrg(leagueInvite, v),
);
itIsAccessibleLargest("[FR-004] [SC-007]", "org accept, wrong address", (v) => openOrg(wrongA, v));
itIsAccessibleLargest("[FR-006] [SC-007]", "org accept, no email", (v) => openOrg(noEmailA, v));
itIsAccessibleLargest("[FR-010] [SC-007]", "org accept, the Joined view (head place taken)", (v) =>
  joined(headTaken, v),
);
itIsAccessibleLargest("[FR-010] [SC-007]", "org accept, the Joined view (team archived)", (v) =>
  joined(noTeam, v),
);
