/**
 * 025, contracts/api.md §9.2 and §9.3 "Navigation contract" and "Stack tests": where the navigation stack ends after an accept, and
 * that the accept modal is gone, so Back never lands on a stale or removed page. The jest router mock only records calls, so each
 * test feeds them through `applyNav` (expo-router 58: `dismissTo` pops to the nearest route of the same name, else REPLACES THE
 * CURRENT screen, which here is the modal) over the stack the person was on, with the modal on top.
 *
 *   1. guardian accept from a cold link:                         [kids, accept]            -> [kids, kids/<child>]
 *   2. guardian accept while another child's page is open:       [kids, kids/<c2>, accept] -> [kids, kids/<c1>]
 *   3. staff accept with a team the person can open:             [home, accept]            -> [home, admin, admin/teams/<team>]
 *      (Manage's own stack is [admin, admin/teams/<team>]; Back from the team goes to the Manage root)
 *   4. staff accept without a team to open, Manage shown:        [home, accept]            -> [home, admin]
 *   4b. the same when the Manage tab is hidden for them:         [home, accept]            -> [home]
 *   5. admin accept:                                             [home, accept]            -> [home, admin]
 * plus the same from a deep page of the tab the person lands on (the page under the modal must not survive).
 * Needs of the fake API: `world.lookups`, `world.acceptChildId`, `admin.lookups`, `admin.acceptAnswer`.
 */
import { describe, expect, it } from "@jest/globals";
import type { AdminInviteAcceptResponse, MeResponse } from "@sm/contracts";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import AcceptInvite from "@/app/invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import type { RenderedApp } from "../_helpers";
import { newApi, press } from "../_support";
import { ADMIN_TOKEN, AID } from "../admin-fixtures";
import { carlaMe, LEAGUE_TOKEN, leagueApi } from "../fake-api/leagues-fixtures";
import { aliceMe, ID, INVITE_TOKEN } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import { applyNav, type NavCall } from "../stack-sim";

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const TEAM = "7e000000-0000-4000-8000-000000000001";
const KIDS = "/(tabs)/kids";
const child = (id: string) => `/(tabs)/kids/${id}`;
const HOME = "/(tabs)/home";
const ADMIN = "/(tabs)/admin";
const ACCEPT_G = `/invite/accept?t=${INVITE_TOKEN}`;
const ACCEPT_A = `/admin-invite/accept?t=${ADMIN_TOKEN}`;
const modalPresent = (stack: readonly string[]) => stack.some((h) => /accept/.test(h));
const calls = (r: RenderedApp): NavCall[] =>
  r.router.calls.map((c) => ({ method: c.method, href: c.href }));
const back: NavCall = { method: "back", href: null };

/* ---------------------------------------------------------------- guardian */
const validG = {
  state: "valid",
  inviteId: ID.invite1,
  inviterFirstName: "Alice",
  childFirstName: "Sam",
  relationship: "grandparent",
} as const;
async function guardianAccept(): Promise<RenderedApp> {
  const r = await renderApp(<AcceptInvite />, {
    api: newApi({ me: aliceMe, lookups: { [INVITE_TOKEN]: validG }, acceptChildId: ID.c1 }),
    params: { t: INVITE_TOKEN },
  });
  await press(r, "accept-submit");
  return r;
}

describe("[contracts §9.2] guardian accept leaves the Family stack as [Family, the child's page]", () => {
  it("1. from a cold link: the modal is replaced by the child's page; Back goes to the Family list", async () => {
    const r = await guardianAccept();
    const stack = applyNav([KIDS, ACCEPT_G], calls(r));
    expect(stack).toEqual([KIDS, child(ID.c1)]);
    expect(modalPresent(stack)).toBe(false);
    expect(applyNav(stack, [back])).toEqual([KIDS]);
  });

  it("2. while another child's page is open: that page does not survive under the new one", async () => {
    const r = await guardianAccept();
    const stack = applyNav([KIDS, child(ID.c2), ACCEPT_G], calls(r));
    expect(stack).toEqual([KIDS, child(ID.c1)]);
    expect(modalPresent(stack)).toBe(false);
    expect(applyNav(stack, [back])).toEqual([KIDS]);
  });

  it("2b. and when the open page is already this child's, there is still one page of it", async () => {
    const r = await guardianAccept();
    const stack = applyNav([KIDS, child(ID.c1), ACCEPT_G], calls(r));
    expect(stack).toEqual([KIDS, child(ID.c1)]);
  });

  it("accepting leaves the modal by dismissTo only: no push, no navigate that would keep it under the page", async () => {
    const r = await guardianAccept();
    expect(r.router.calls.map((c) => c.method)).toEqual(["dismissTo"]);
  });
});

/* ---------------------------------------------------------------- org, team and league */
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
/** An adult for whom the Manage tab shows (an admin of an org). */
const showsManageMe: MeResponse = { ...aliceMe, admin: { ...aliceMe.admin, orgCount: 1 } };
/** The staff-alerts ask has been answered here, so Accept goes straight to the landing. */
const answeredDevice = () => {
  const device = createFakeDevice();
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptAnswered}.${ALICE}`, "true");
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptVersion}.${ALICE}`, "push.staff_notices.v3");
  return device;
};
async function orgAccept(
  lookup: unknown,
  answer: AdminInviteAcceptResponse,
  button = "admin-accept-button",
  me: MeResponse = aliceMe,
): Promise<RenderedApp> {
  const r = await renderApp(<AcceptAdminInvite />, {
    api: newApi({
      me,
      admin: {
        orgs: [],
        activity: {},
        lookups: { [ADMIN_TOKEN]: lookup as never },
        acceptAnswer: answer,
      },
    }),
    params: { t: ADMIN_TOKEN },
    device: answeredDevice(),
  });
  await press(r, button);
  return r;
}

describe("[contracts §9.3] org and league accept land in Manage", () => {
  it("3. staff accept with a team: Manage's stack is [Manage, the team's page]; the modal is gone; Back goes to the Manage root", async () => {
    const r = await orgAccept(coach, staff());
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack.slice(-2)).toEqual([ADMIN, `${ADMIN}/teams/${TEAM}`]);
    expect(modalPresent(stack)).toBe(false);
    expect(applyNav(stack, [back]).at(-1)).toBe(ADMIN);
  });

  it("3b. the same from a deep Manage page: the page under the modal does not survive", async () => {
    const r = await orgAccept(coach, staff());
    const deep = [ADMIN, `${ADMIN}/${AID.org1}/staff`, ACCEPT_A];
    const stack = applyNav(deep, calls(r));
    expect(stack).toEqual([ADMIN, `${ADMIN}/teams/${TEAM}`]);
    expect(applyNav(stack, [back])).toEqual([ADMIN]);
  });

  it("4. staff accept without a team to open, with the Manage tab shown (an admin role elsewhere): Manage root, nothing on top of it", async () => {
    const r = await orgAccept(coach, staff({ teamId: null }), "admin-accept-button", showsManageMe);
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack.at(-1)).toBe(ADMIN);
    expect(stack.filter((h) => h.startsWith(`${ADMIN}/`))).toEqual([]);
    expect(modalPresent(stack)).toBe(false);
  });

  it("4b. staff accept without a team when the Manage tab is hidden for them: Home, never the hidden tab", async () => {
    const r = await orgAccept(coach, staff({ teamId: null }), "admin-accept-button", aliceMe);
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack).toEqual([HOME]);
    expect(modalPresent(stack)).toBe(false);
    expect(calls(r).some((c) => c.href === ADMIN)).toBe(false);
  });

  it("5. admin accept: Manage root; the modal is gone", async () => {
    const r = await orgAccept(coAdmin, { state: "admin" });
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack.at(-1)).toBe(ADMIN);
    expect(modalPresent(stack)).toBe(false);
  });

  it("5b. admin accept from a deep Manage page: only the Manage root is left", async () => {
    const r = await orgAccept(coAdmin, { state: "admin" });
    expect(applyNav([ADMIN, `${ADMIN}/${AID.org1}/staff`, ACCEPT_A], calls(r))).toEqual([ADMIN]);
  });

  it("5c. league admin accept: Manage root; the modal is gone", async () => {
    const league = {
      state: "valid_league",
      inviteId: AID.invite2,
      inviter: { kind: "operator" },
      leagueName: "HCYFL",
      role: { label: "League admin", description: "Runs the league", needsMfa: true },
    };
    const r = await renderApp(<AcceptAdminInvite />, {
      api: leagueApi({ me: carlaMe(0, 0) }, { lookups: { [LEAGUE_TOKEN]: league as never } }),
      params: { t: LEAGUE_TOKEN },
    });
    await press(r, "admin-accept-button");
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack.at(-1)).toBe(ADMIN);
    expect(modalPresent(stack)).toBe(false);
  });

  it("the Joined view's Continue lands in the same place as an ordinary accept would (the modal has no Back target)", async () => {
    const r = await orgAccept(
      coach,
      staff({ position: "assistant", positionLabel: "Assistant", headTaken: true }),
    );
    expect(r.router.calls).toEqual([]);
    await press(r, "admin-accept-continue");
    const stack = applyNav([HOME, ACCEPT_A], calls(r));
    expect(stack.slice(-2)).toEqual([ADMIN, `${ADMIN}/teams/${TEAM}`]);
    expect(modalPresent(stack)).toBe(false);
  });

  it("Close on the wrong-address view leaves nothing of the modal behind", async () => {
    const r = await renderApp(<AcceptAdminInvite />, {
      api: newApi({
        me: aliceMe,
        admin: {
          orgs: [],
          activity: {},
          lookups: {
            [ADMIN_TOKEN]: { state: "wrong_address", maskedEmail: "d•••@example.test" } as never,
          },
        },
      }),
      params: { t: ADMIN_TOKEN },
    });
    await press(r, "admin-accept-close");
    expect(modalPresent(applyNav([HOME, ACCEPT_A], calls(r)))).toBe(false);
  });
});
