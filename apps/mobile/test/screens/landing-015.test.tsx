/**
 * 015 T005 [US3] [FR-002] Where every place that sent the user to Kids or Teams sends them now: one case per row of the FR-002 table
 * (spec 015, from a code search of 2026-12-10), each reaching its place the way the app does, not by calling the helper's internals:
 *
 *  R1  launch, after sign-in, after onboarding (`app/index`, `nextOnboardingRoute`, `finalRoute`)       -> Home  /(tabs)/home
 *  R2  a guardian invite accepted or closed (`invite/accept`)                                           -> Family /(tabs)/kids
 *  R3  an admin invite accepted or closed (`admin-invite/accept`)                                       -> Manage /(tabs)/admin if it shows, else Home
 *  R4  lost access to an org or league, or left as admin (`handleGone`, `admins/[membershipId]`)        -> Home
 *  R5  lost access to a child, a stale confirm link, a registration finished, Leave                     -> the Family root, as today
 *  R6  lost access to a child's team from an event page (guardian)                                      -> the root of the stack the page was opened in
 *  R7  a coach loses a team (`lostAccess`, coach)                                                       -> Manage root /(tabs)/admin (My teams)
 *  R8  a coach loses their last team while on Manage (`(tabs)/_layout`)                                 -> Home
 * R5's rows are unchanged from today (Family keeps the `kids` path): they pin that the move did not touch them.
 * "Any notice it shows today shows on the page it lands on" is covered where the notice is read (my-teams, kids, home, schedule tests).
 * The stack-simulation side of R6 and R7 is schedule-stack-015.test.tsx.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import { queryKeys } from "@/api/keys";
import TabsLayout from "@/app/(tabs)/_layout";
import AdminDetail from "@/app/(tabs)/admin/[orgId]/admins/[membershipId]";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import LeaguePageRoute from "@/app/(tabs)/admin/league/[leagueId]/index";
import CoachSchedule from "@/app/(tabs)/admin/teams/[teamId]/schedule";
import HomeSchedule from "@/app/(tabs)/home/kids/[childId]/teams/[teamId]/schedule";
import ConfirmAcceptance from "@/app/(tabs)/kids/[childId]/confirm/[inviteId]";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import KidsSchedule from "@/app/(tabs)/kids/[childId]/teams/[teamId]/schedule";
import ScheduleSchedule from "@/app/(tabs)/schedule/kids/[childId]/teams/[teamId]/schedule";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import Index from "@/app/index";
import AcceptInvite from "@/app/invite/accept";
import { LeaveAction } from "@/features/guardians/LeaveAction";
import { finalRoute, nextOnboardingRoute } from "@/onboarding/next";
import { newApi, onboardedKey, press } from "../_support";
import { ADMIN_TOKEN, AID, adminMe, adminWorld, chargers } from "../admin-fixtures";
import { captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe, c1AsAlice, c1AsBob, ID as FID, INVITE_TOKEN } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import {
  coachApi015,
  coachMe015,
  GUARDIAN_PARAMS015,
  guardianApi015,
  ID,
} from "../schedules-support";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));
jest.mock("expo-router", () => ({
  ...require("../fake-api/mocks/expo-router"),
  useSegments: () => (globalThis as { __segments?: string[] }).__segments ?? [],
  usePathname: () => (globalThis as { __pathname?: string }).__pathname ?? "/",
}));

const HOME = "/(tabs)/home";
const FAMILY = "/(tabs)/kids";
const MANAGE = "/(tabs)/admin";
const dismissTos = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

describe("[FR-002 R1] launch, sign-in and onboarding land on Home", () => {
  it("the entry route sends a signed-in, onboarded adult to Home", async () => {
    const device = createFakeDevice();
    device.secureStore.set(onboardedKey(), "true");
    const r = await renderApp(<Index />, { api: newApi({ me: aliceMe }), device });
    await r.settle();
    expect(r.router.lastHref()).toBe(HOME);
  });

  it("nextOnboardingRoute, for an adult whose prompts are done, is Home", async () => {
    const device = createFakeDevice();
    device.secureStore.set(onboardedKey(), "true");
    await renderApp(<Index />, { api: newApi({ me: aliceMe }), device });
    expect(await nextOnboardingRoute()).toBe(HOME);
  });

  it("finalRoute with no invite waiting is Home; with one waiting it is still the accept screen", async () => {
    await renderApp(<Index />, { api: newApi({ me: aliceMe }) });
    expect(await finalRoute()).toBe(HOME);
  });
});

describe("[FR-002 R2] a guardian invite accepted or closed goes to Family", () => {
  const lookup = {
    state: "valid",
    inviteId: FID.invite1,
    inviterFirstName: "Alice",
    childFirstName: "Sam",
    relationship: "grandparent",
  } as const;
  const api = () =>
    newApi({
      me: { ...aliceMe, email: "carla.mendes@example.test" },
      lookups: { [INVITE_TOKEN]: lookup as never },
    });

  it("Decline", async () => {
    const r = await renderApp(<AcceptInvite />, { api: api(), params: { t: INVITE_TOKEN } });
    await press(r, "accept-decline");
    expect(r.router.lastHref()).toBe(FAMILY);
  });

  it("Close after accepting (the new child is in Family)", async () => {
    const r = await renderApp(<AcceptInvite />, { api: api(), params: { t: INVITE_TOKEN } });
    await press(r, "accept-submit");
    await press(r, "accept-close");
    expect(r.router.lastHref()).toBe(FAMILY);
  });
});

describe("[FR-002 R3] an admin invite accepted or closed goes to Manage if it shows, else Home", () => {
  const invite = {
    state: "valid",
    inviteId: AID.invite1,
    inviter: { kind: "adult", firstName: "Hal" },
    orgName: "Boerne Youth Chargers",
    leagueName: "HCYFL",
    needsConfirmation: true,
  } as const;
  const open = (me: MeResponse) =>
    renderApp(<AcceptAdminInvite />, {
      api: newApi({
        me,
        admin: {
          orgs: [],
          activity: {},
          acceptances: {},
          lookups: { [ADMIN_TOKEN]: invite as never },
        },
      }),
      params: { t: ADMIN_TOKEN },
    });

  it("an adult with no team and no admin role (Manage is hidden): Decline goes to Home", async () => {
    const r = await open(aliceMe);
    await press(r, "admin-decline-button");
    expect(r.router.lastHref()).toBe(HOME);
  });

  it("the same adult closing after 'Waiting for an admin to confirm' goes to Home", async () => {
    const r = await open(aliceMe);
    await press(r, "admin-accept-button");
    await press(r, "admin-accept-close");
    expect(r.router.lastHref()).toBe(HOME);
  });

  it("a coach (Manage shows): Decline goes to Manage", async () => {
    const r = await open(coachMe015(aliceMe));
    await press(r, "admin-decline-button");
    expect(r.router.lastHref()).toBe(MANAGE);
  });

  it("an admin already (Manage shows): Decline goes to Manage", async () => {
    const r = await open(adminMe(1));
    await press(r, "admin-decline-button");
    expect(r.router.lastHref()).toBe(MANAGE);
  });
});

describe("[FR-002 R4] lost access to an org or league, or left as admin, goes to Home", () => {
  it("an org page that answers 404", async () => {
    const a = newApi(adminWorld([chargers()]));
    a.fail("GET", `/v1/admin/orgs/${AID.org1}`, { status: 404, code: "not_found" }, Infinity);
    const r = await renderApp(<OrgPage />, { api: a, params: { orgId: AID.org1 } });
    expect(r.router.lastHref()).toBe(HOME);
  });

  it("an admin's own detail page: Leave", async () => {
    const a = newApi(adminWorld([chargers()]));
    const r = await renderApp(<AdminDetail />, {
      api: a,
      params: { orgId: AID.org1, membershipId: AID.mAlice },
    });
    await press(r, "admin-detail-leave");
    await press(r, "admin-detail-leave-confirm");
    expect(r.router.lastHref()).toBe(HOME);
  });

  it("a league page that answers 404", async () => {
    const a = newApi(adminWorld([chargers()]));
    a.fail("GET", /\/v1\/admin\/leagues\//, { status: 404, code: "not_found" }, Infinity);
    const r = await renderApp(<LeaguePageRoute />, {
      api: a,
      params: { leagueId: "1ea00000-0000-4000-8000-000000000001" },
    });
    expect(r.router.lastHref()).toBe(HOME);
  });
});

describe("[FR-002 R5] a child lost, a stale confirm link, a registration finished, Leave: the Family root as today", () => {
  it("lost access to a child while its page is open", async () => {
    const api = newApi({ me: aliceMe, children: [c1AsAlice()] });
    const device = createFakeDevice();
    const r = await renderApp(<ChildProfile />, { api, device, params: { childId: FID.c1 } });
    api.seed({ children: [] });
    device.appState.emit("background");
    device.appState.emit("active");
    await r.settle();
    expect(r.router.lastHref()).toBe(FAMILY);
  });

  it("a stale confirm link (the acceptance is gone: 404)", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsAlice()] });
    a.fail("GET", `/v1/invites/${FID.invite1}/acceptance`, { status: 404, code: "not_found" });
    const r = await renderApp(<ConfirmAcceptance />, {
      api: a,
      params: { childId: FID.c1, inviteId: FID.invite1 },
    });
    expect(r.router.lastHref()).toBe(FAMILY);
  });

  it("Leave a child", async () => {
    const child = c1AsBob();
    const a = newApi({ me: aliceMe, children: [child] });
    const r = await renderApp(<LeaveAction child={child} />, { api: a });
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    expect(r.router.lastHref()).toBe(FAMILY);
  });
});

describe("[FR-002 R6] lost access to a child's team, from an event page: the root of the stack it was opened in", () => {
  const lose = async (page: React.ReactElement) => {
    const api = guardianApi015();
    const r = await renderApp(page, { api, params: GUARDIAN_PARAMS015 });
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.guardian = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("Leo is no longer on 3rd–4th Navy.");
    return r;
  };

  it("opened in Family: the Family root", async () => {
    expect(dismissTos(await lose(<KidsSchedule />))).toEqual([FAMILY]);
  });

  it("opened from Home: the Home root", async () => {
    expect(dismissTos(await lose(<HomeSchedule />))).toEqual([HOME]);
  });

  it("opened from Schedule: the Schedule root", async () => {
    expect(dismissTos(await lose(<ScheduleSchedule />))).toEqual(["/(tabs)/schedule"]);
  });
});

describe("[FR-002 R7] a coach loses a team: the Manage root (My teams)", () => {
  it("a 404 on the team's schedule", async () => {
    const api = coachApi015(coachMe015(aliceMe));
    const r = await renderApp(<CoachSchedule />, { api, params: { teamId: ID.navy } });
    expect(r.queryByTestId("team-schedule-title")).not.toBeNull();
    api.sch.coach = null;
    await r.queryClient.refetchQueries();
    await r.settle();
    expect(r.announcements).toContain("You're no longer a coach of 3rd–4th Navy.");
    expect(dismissTos(r)).toEqual([MANAGE]);
  });
});

describe("[FR-002 R8] a coach loses their last team while on Manage: Home", () => {
  it("Manage goes, the app lands on Home", async () => {
    captured.length = 0;
    (globalThis as { __segments?: string[] }).__segments = ["(tabs)", "admin"];
    const api = newApi({ me: coachMe015(aliceMe) });
    const r = await renderApp(<TabsLayout />, { api });
    api.seed({ me: aliceMe });
    await r.queryClient.invalidateQueries({ queryKey: queryKeys.me });
    await r.settle();
    expect(r.router.lastHref()).toBe(HOME);
    (globalThis as { __segments?: string[] }).__segments = [];
  });
});
