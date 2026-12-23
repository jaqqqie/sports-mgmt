/**
 * T012 [US3] My teams (038: the Teams tab, `@/app/(tabs)/teams/index`).
 * US3-1 (grouped by org, the org name shown only when there are several; then by season with its status "Upcoming" /
 * "In season"; each team row shows the team, the coach's position and the other coaches "Head coach · with Kendra
 * Price"), US3-2 (an admin who coaches sees only the teams they coach: the page reads only the caller's teams), US3-3
 * (a row opens the coach team page), US3-4 (the empty state "You're not on a team right now. An admin of Boerne Youth
 * Chargers can add you to one."; the "You stepped down from 3rd–4th Navy." notice), SC-003, FR-009, navigation contract
 * (focus the heading; focus returns to the team row that was opened, or to the notice when showing),
 * FR-023, SC-008.
 * Ids (plan Appendix A): my-teams-heading (focus), my-teams-org-heading, my-teams-season-heading (text "<season> ·
 * <status>"), my-teams-row (text "<team>, <caption>"), my-teams-empty, my-teams-notice.
 *
 * NEEDS T040 (see staff-page.test.tsx): `me.teams` (`{ count, memberOrgCount }`); `FakeWorld.coach: { teams:
 * MyTeamsResponse; details: Record<teamId, CoachTeamDetail> }` answers GET /v1/teams and GET /v1/teams/{id};
 * `postTeamsNotice(message)` in `@/features/coach/teamsNotice`.
 */
import { describe, expect, it } from "@jest/globals";
import type { MeResponse, MyTeamsResponse } from "@sm/contracts";
import { act, userEvent } from "@testing-library/react-native";
import MyTeams from "@/app/(tabs)/teams/index";
import { postTeamsNotice } from "@/features/coach/teamsNotice";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { chatOn, roomRow } from "../fake-api/chat";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import {
  COACH_DETAIL015,
  COACH_TEAMS015,
  coachMe015,
  expectTapTargets,
  ID,
} from "../schedules-support";

const ORG_A = "0a000000-0000-4000-8000-000000000001";
const ORG_B = "0a000000-0000-4000-8000-000000000002";
const TEAM = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SEASON = (n: number) => `5e000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const coachMe = (count: number, memberOrgCount = 1): MeResponse => ({
  ...aliceMe,
  teams: { count, memberOrgCount },
});
const head = { key: "head", label: "Head coach" } as const;
const assistant = { key: "assistant", label: "Assistant" } as const;
const coachRole = { key: "coach", label: "Coach" };
const fall27 = {
  id: SEASON(1),
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-01",
  endDate: "2027-11-12",
} as const;

/** One org: Luis head of 3rd-4th Navy with Kendra; the caller also coaches 5th Navy alone. */
const ONE_ORG: MyTeamsResponse = {
  orgs: [
    {
      org: { id: ORG_A, name: "Boerne Youth Chargers" },
      seasons: [
        {
          season: fall27,
          teams: [
            {
              teamId: TEAM(1),
              teamName: "3rd–4th Navy",
              role: coachRole,
              position: head,
              others: [{ name: "Kendra Price" }],
            },
            { teamId: TEAM(4), teamName: "5th Navy", role: coachRole, position: head, others: [] },
          ],
        },
      ],
    },
  ],
};
/** Two orgs: the Colts' season is upcoming, and the caller is an assistant with two co-coaches. */
const TWO_ORGS: MyTeamsResponse = {
  orgs: [
    ONE_ORG.orgs[0] as MyTeamsResponse["orgs"][number],
    {
      org: { id: ORG_B, name: "Comfort Colts" },
      seasons: [
        {
          season: {
            id: SEASON(2),
            name: "Fall 2028",
            status: "upcoming",
            startDate: "2028-08-01",
            endDate: "2028-11-12",
          },
          teams: [
            {
              teamId: TEAM(60),
              teamName: "Colts Navy",
              role: coachRole,
              position: assistant,
              others: [{ name: "Luis Ortega" }, { name: "Ray Dawson" }],
            },
          ],
        },
        {
          season: {
            id: SEASON(3),
            name: "Spring 2027",
            status: "ended",
            startDate: "2027-02-01",
            endDate: "2027-05-15",
          },
          teams: [
            {
              teamId: TEAM(61),
              teamName: "Colts Gold",
              role: coachRole,
              position: head,
              others: [],
            },
          ],
        },
      ],
    },
  ],
};
const NO_TEAMS: MyTeamsResponse = {
  orgs: [{ org: { id: ORG_A, name: "Boerne Youth Chargers" }, seasons: [] }],
};
const NO_TEAMS_MANY: MyTeamsResponse = {
  orgs: [
    { org: { id: ORG_A, name: "Boerne Youth Chargers" }, seasons: [] },
    { org: { id: ORG_B, name: "Comfort Colts" }, seasons: [] },
  ],
};

const world = (teams: MyTeamsResponse, count = 2) => ({
  me: coachMe(count),
  coach: { teams, details: {} },
});
const open = (teams: MyTeamsResponse = ONE_ORG, extra: Record<string, unknown> = {}) =>
  renderApp(<MyTeams />, { api: newApi(world(teams)), ...extra });
const texts = (r: RenderedApp, id: string) =>
  r.view.queryAllByTestId(id).map((n) => textOf(n).trim());

describe("[US3-1] the Teams root", () => {
  it("[FR-023] [020] focuses the page's heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("my-teams-heading");
    expect(r.focus.history()).toEqual(["my-teams-heading"]);
  });

  it("[US3-1] with one org there is no org heading; the season shows its status; rows show position and co-coaches", async () => {
    const r = await open();
    expect(r.queryByTestId("my-teams-org-heading")).toBeNull();
    expect(texts(r, "my-teams-season-heading")).toEqual(["Fall 2027 · In season"]);
    const rows = texts(r, "my-teams-row");
    expect(rows).toHaveLength(2);
    expect(rows.find((t) => t.includes("3rd–4th Navy"))).toContain(
      "Head coach · with Kendra Price",
    );
    // Alone on the team: just the position, no "with".
    const alone = rows.find((t) => t.includes("5th Navy")) ?? "";
    expect(alone).toContain("Head coach");
    expect(alone).not.toContain("with");
  });

  it("[US3-1] with several orgs each is a heading; Upcoming and Ended seasons; an assistant lists both co-coaches", async () => {
    const r = await open(TWO_ORGS);
    expect(texts(r, "my-teams-org-heading")).toEqual(["Boerne Youth Chargers", "Comfort Colts"]);
    expect(texts(r, "my-teams-season-heading")).toEqual([
      "Fall 2027 · In season",
      "Fall 2028 · Upcoming",
      "Spring 2027 · Ended",
    ]);
    const colts = texts(r, "my-teams-row").find((t) => t.includes("Colts Navy")) ?? "";
    expect(colts).toContain("Assistant · with Luis Ortega and Ray Dawson");
  });

  it("[US3-2] [FR-009] shows only the teams the service returned for the caller (an admin who coaches sees no other team)", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("3rd–4th Gold");
    expect(allText(r)).not.toContain("Colts");
    expect(r.api.callsTo("GET", "/v1/teams")).toHaveLength(1);
  });

  it("[038 A1] an admin who also coaches gets their teams here and no way into admin mode (that is on Home)", async () => {
    const me = { ...coachMe(2), admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true } };
    const r = await renderApp(<MyTeams />, { api: newApi({ ...world(ONE_ORG), me }) });
    expect(r.view.queryAllByTestId("my-teams-row")).not.toHaveLength(0);
    expect(r.queryByTestId("admin-club")).toBeNull();
    expect(r.queryByTestId("admin-link-seasons")).toBeNull();
    expect(r.api.callsTo("GET", /^\/v1\/admin\//)).toEqual([]);
  });

  it("[SC-003] a row opens that team's coach page (Teams tab, team row: two taps)", async () => {
    const r = await open();
    const row = r.view.getAllByTestId("my-teams-row").find((n) => /3rd–4th Navy/.test(textOf(n)));
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${TEAM(1)}`);
  });
});

describe("[US3-4] the empty state and the notice", () => {
  it("one org: 'You're not on a team right now. An admin of Boerne Youth Chargers can add you to one.'", async () => {
    const r = await open(NO_TEAMS);
    expect(textOf(r.byTestId("my-teams-empty"))).toBe(
      "You're not on a team right now. An admin of Boerne Youth Chargers can add you to one.",
    );
    expect(r.queryByTestId("my-teams-row")).toBeNull();
  });

  it("several orgs, none with a team: 'An admin of your club can add you to one.'", async () => {
    const r = await open(NO_TEAMS_MANY);
    expect(textOf(r.byTestId("my-teams-empty"))).toBe(
      "You're not on a team right now. An admin of your club can add you to one.",
    );
  });

  it("shows 'You stepped down from 3rd–4th Navy.' as a polite live region once Step down posted it", async () => {
    const r = await open();
    await act(async () => {
      postTeamsNotice("You stepped down from 3rd–4th Navy.");
    });
    expect(textOf(r.byTestId("my-teams-notice"))).toBe("You stepped down from 3rd–4th Navy.");
    expect(r.byTestId("my-teams-notice").props.accessibilityLiveRegion).toBe("polite");
  });
});

describe("[nav] return focus and refresh", () => {
  it("back from a team focuses the row that opened it", async () => {
    const r = await open();
    const row = r.view.getAllByTestId("my-teams-row").find((n) => /5th Navy/.test(textOf(n)));
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("my-teams-row");
  });

  it("back to a screen that is showing the notice focuses the notice", async () => {
    const r = await open();
    await act(async () => {
      postTeamsNotice("You stepped down from 3rd–4th Navy.");
    });
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("my-teams-notice");
  });

  it("refreshes when the tab regains focus", async () => {
    const r = await open();
    const before = r.api.callsTo("GET", "/v1/teams").length;
    await r.nav.refocus();
    await r.settle();
    expect(r.api.callsTo("GET", "/v1/teams").length).toBeGreaterThan(before);
  });

  it("a failed load shows 001's banner instead of an empty list", async () => {
    const api = newApi(world(ONE_ORG));
    api.setOffline(true);
    const r = await renderApp(<MyTeams />, { api });
    expect(r.queryByTestId("banner")).not.toBeNull();
    // 048: the saved emergency details need no signal, so the way in stays.
    await press(r, "my-teams-emergency");
    expect(r.router.lastHref()).toBe("/emergency");
  });
});

describe("[020 US1 AS-2] a card's quick actions", () => {
  const coach = () =>
    newApi({
      me: coachMe015(aliceMe),
      coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } },
    });
  it("Roster opens the team page at its Roster card, Schedule the coach schedule; Back focuses each", async () => {
    const r = await renderApp(<MyTeams />, { api: coach() });
    expectTapTargets(r, "my-teams-row", `manage-team-roster-${ID.navy}`);
    await press(r, `manage-team-roster-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${ID.navy}?section=roster`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-team-roster-${ID.navy}`);
    await press(r, `manage-team-schedule-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${ID.navy}/schedule`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`manage-team-schedule-${ID.navy}`);
    expect(r.queryByTestId(`manage-team-chat-${ID.navy}`)).toBeNull();
  });
  it("Chat only when the coach is in the team's room; nothing of admin mode is asked for", async () => {
    const api = chatOn(coach(), { list: { active: [roomRow({ teamId: ID.navy })], archived: [] } });
    const r = await renderApp(<MyTeams />, { api });
    await press(r, `manage-team-chat-${ID.navy}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/teams/${ID.navy}/chat`);
    expect(api.callsTo("GET", /^\/v1\/admin\//)).toEqual([]);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "Teams root, one org", (v) => open(ONE_ORG, v));
itIsAccessibleLargest("[FR-023] [SC-008]", "Teams root, two orgs", (v) => open(TWO_ORGS, v));
itIsAccessibleLargest("[FR-023] [SC-008]", "Teams root, empty", (v) => open(NO_TEAMS, v));
