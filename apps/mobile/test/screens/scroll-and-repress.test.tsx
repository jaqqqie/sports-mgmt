/**
 * 006 review fix 7. Navigation contract: "Restores its scroll" on Back for the Staff page, the team page and the Teams
 * root; "Teams: tapping it returns to its root at the top, and tapping it again scrolls to the top".
 *
 * Scroll restore (a jest test can't scroll a real list, so it pins what keeps the offset): coming back to the screen
 *  - keeps the same ScrollView (nothing remounts it or its contents),
 *  - never calls `scrollTo` on it, and
 *  - moves focus to the control that opened the view above, not to the page heading (focusing the heading makes
 *    VoiceOver scroll there and loses the restored position).
 * Re-press: `useScrollToTop` on the Teams root scrolls its ScrollView to y 0 (the mock's `harness.tabRepress` stands for the
 * focused tab's second press); the tab bar gives the Teams tab no `tabPress` listener of its own, so react-navigation's
 * default applies (the first press pops the Teams stack to its root, `initialRouteName: "index"`). The pop itself is the
 * library's and is covered by Maestro, not here.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { MeResponse, SeasonDetail, StaffPerson, TeamStaffEntry } from "@sm/contracts";
import { act, fireEvent, userEvent } from "@testing-library/react-native";
import TabsLayout from "@/app/(tabs)/_layout";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import StaffPage from "@/app/(tabs)/admin/[orgId]/staff/index";
import Manage from "@/app/(tabs)/admin/index";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import type { RenderedApp } from "../_helpers";
import { newApi, press } from "../_support";
import { harness } from "../fake-api/harness";
import { captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import {
  coltsSeason,
  fall26,
  fall27,
  G,
  ORG1,
  SID,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";
import { role, staffPerson, teamStaffEntry } from "../staff-support";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));

const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  permissions: ["own_teams.read"],
});
const luis = (): TeamStaffEntry =>
  teamStaffEntry({
    kind: "member",
    assignmentId: "a5000000-0000-4000-8000-000000000001",
    adultId: "00000000-0000-4000-8000-000000000010",
    firstName: "Luis",
    lastName: "Ortega",
    roleKey: "coach",
    position: "head",
    version: 1,
    updatedAt: "2027-08-01T15:04:05.000Z",
    updatedBy: null,
    isMe: false,
  });
const people = (): StaffPerson[] => [
  staffPerson({
    adultId: "00000000-0000-4000-8000-000000000010",
    firstName: "Luis",
    lastName: "Ortega",
    memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c1", roleKey: "coach" }],
    assignments: [
      {
        assignmentId: "a5000000-0000-4000-8000-000000000001",
        teamId: TID(1),
        teamName: "3rd–4th Navy",
        divisionId: G.g34,
        roleKey: "coach",
        position: "head",
        version: 1,
      },
    ],
  }),
];
const world = () => {
  const w = seasonsWorld({
    org1: [
      fall27({
        k2: [team({ id: TID(7), name: "K–2nd Navy", divisionId: G.k2, staff: [] })],
        g34: [team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34, staff: [luis()] })],
      } as never) as SeasonDetail,
      fall26(),
    ],
    org2: [coltsSeason()],
    chargersOver: {
      permissions: [
        "season_setup.read",
        "season_setup.manage",
        "staff.read",
        "staff.manage",
      ] as never,
    },
  });
  return {
    ...w,
    roles: [COACH],
    admin: {
      ...(w.admin as NonNullable<typeof w.admin>),
      staff: { [ORG1]: { people: people(), invites: [] } },
    },
  };
};

/** The page's scroll view (the host node under the screen root) and its first heading-like node, by identity. */
// The screen's outer view: `screen` by default; the Manage root names its own (020: `manage-root`, `manage-root-one`).
const scrollNode = (r: RenderedApp) =>
  r.view.getByTestId(/^(screen|manage-root(-one|-loading)?)$/).children[0];

/** Scroll the page down, open something, come back; report whether the same nodes are still there. */
async function scrollOpenAndReturn(r: RenderedApp, marker: string, openIt: () => Promise<void>) {
  const list = scrollNode(r);
  const node = r.view.getByTestId(marker);
  fireEvent.scroll(list as never, {
    nativeEvent: {
      contentOffset: { y: 420 },
      contentSize: { height: 2000, width: 390 },
      layoutMeasurement: { height: 844, width: 390 },
    },
  });
  await openIt();
  await r.nav.refocus();
  return { sameList: scrollNode(r) === list, sameContent: r.view.getByTestId(marker) === node };
}

describe("[006 fix 7] scroll is restored on Back", () => {
  it("Staff page: the same list, never scrolled by the page, focus on the row that opened the view", async () => {
    const r = await renderApp(<StaffPage />, { api: newApi(world()), params: { orgId: ORG1 } });
    const out = await scrollOpenAndReturn(r, "staff-heading", async () => {
      const row = r.view.getAllByTestId("staff-person-row")[0];
      if (!row) throw new Error("no person row");
      await userEvent.press(row);
    });
    expect(out).toEqual({ sameList: true, sameContent: true });
    expect(r.focus.testID()).toBe("staff-person-row");
    expect(r.focus.history().filter((id) => id === "staff-heading")).toHaveLength(1);
  });

  it("team page: the same list, never scrolled, focus on the Coaches card (or Edit team when that opened the view)", async () => {
    const params = { orgId: ORG1, seasonId: SID.fall27, divisionId: G.k2, teamId: TID(7) };
    const r = await renderApp(<TeamPage />, { api: newApi(world()), params });
    const out = await scrollOpenAndReturn(r, "team-page-heading", () => press(r, "team-staff-add"));
    expect(out).toEqual({ sameList: true, sameContent: true });
    expect(r.focus.testID()).toBe("team-staff-heading");
    expect(r.focus.history().filter((id) => id === "team-page-heading")).toHaveLength(1);

    const edit = await scrollOpenAndReturn(r, "team-page-heading", () =>
      press(r, "team-page-edit"),
    );
    expect(edit).toEqual({ sameList: true, sameContent: true });
    expect(r.focus.testID()).toBe("team-page-edit");
  });

  it("Teams root: the same list, never scrolled, focus on the team row that opened the view", async () => {
    const coach = {
      me: { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } } as MeResponse,
      coach: {
        teams: {
          orgs: [
            {
              org: { id: ORG1, name: "Boerne Youth Chargers" },
              seasons: [
                {
                  season: {
                    id: SID.fall27,
                    name: "Fall 2027",
                    status: "current",
                    startDate: "2027-08-01",
                    endDate: "2027-11-12",
                  },
                  teams: [
                    {
                      teamId: TID(1),
                      teamName: "3rd–4th Navy",
                      role: { key: "coach", label: "Coach" },
                      position: { key: "head", label: "Head coach" },
                      others: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
        details: {},
      },
    } as never;
    const r = await renderApp(<Manage />, { api: newApi(coach) });
    const scrollTo = jest.fn();
    for (const ref of harness.scrollRefs)
      (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
    const out = await scrollOpenAndReturn(r, "manage-title", async () => {
      const row = r.view.getAllByTestId("my-teams-row")[0];
      if (!row) throw new Error("no team row");
      await userEvent.press(row);
    });
    expect(out).toEqual({ sameList: true, sameContent: true });
    expect(scrollTo).not.toHaveBeenCalled(); // Back leaves the offset alone
    expect(r.focus.testID()).toBe("my-teams-row");
    expect(r.focus.history().filter((id) => id === "manage-title")).toHaveLength(1);
  });
});

describe("[006 fix 7] re-tapping the Manage tab (015: Teams is My teams in Manage)", () => {
  it("the tab bar gives Manage only the leave-via-tab listener (no press handling of its own), so the first press is react-navigation's pop to the root", async () => {
    captured.length = 0;
    const me = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } } as MeResponse;
    const r = await renderApp(<TabsLayout />, { api: newApi({ me }) });
    await r.settle();
    const teams = captured.filter((c) => c.name === "admin").at(-1);
    expect(teams).toBeDefined();
    // Only `markLeavingViaTab` (an open form is discarded without asking): it does not touch the pop to the root.
    expect(teams?.listeners).toEqual({ tabPress: markLeavingViaTab });
    expect(teams?.options).toMatchObject({ tabBarButtonTestID: "tab-manage" });
  });

  it("the second press scrolls the Teams root to the top", async () => {
    await renderApp(<Manage />, { api: newApi({ me: aliceMe }) });
    const scrollTo = jest.fn();
    expect(harness.scrollRefs.size).toBe(1);
    for (const ref of harness.scrollRefs)
      (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
    expect(harness.tabRepress.size).toBe(1);
    await act(async () => {
      for (const onRepress of harness.tabRepress) onRepress();
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });
});
