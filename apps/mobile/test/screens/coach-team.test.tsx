/**
 * T012 [US3] Coach team page, read-only (`@/app/(tabs)/admin/teams/[teamId]`, params `{ teamId }`).
 * US3-3 (team name, division range and weight limit, season name and dates; a Coaches card with each coach's name and
 * position and the caller "(you)"; an Org contacts card with the admins' names only; the dashed Roster placeholder; Step
 * down from this team), US3-4 (confirm, then the assignment ends, back to Teams with "You stepped down from 3rd–4th
 * Navy."), US3-5 and FR-009 (nothing editable, no contact details, no other team), FR-018, FR-022 (409: "Your place on
 * this team changed. Here's what's current."), spec Navigation (a coach removed while the page is open: "You're no longer
 * a coach of 3rd–4th Navy." when their last place in the org ended, else "You're no longer on this team."; then back
 * to the Teams root), FR-023, SC-008.
 * Ids (plan Appendix A): coach-team-heading (focus), coach-team-division, coach-team-season, coach-team-staff-card,
 * coach-team-staff-row (text "<name>[ (you)] · <position>"), coach-team-admins-card, coach-team-admin-row,
 * coach-roster-card (010; was the roster placeholder), coach-team-step-down, coach-team-step-down-dialog / -confirm / -cancel,
 * coach-team-banner, coach-team-error.
 *
 * NEEDS T040 (see staff-page.test.tsx and my-teams.test.tsx): `FakeWorld.coach: { teams, details }`; GET /v1/teams/{id}
 * answers `details[id]` or 404; POST /v1/teams/{id}/step-down answers the new MyTeamsResponse (the team removed), or 409.
 */
import { describe, expect, it } from "@jest/globals";
import type { CoachTeamDetail, MeResponse, MyTeamsResponse } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import CoachTeamPage from "@/app/(tabs)/admin/teams/[teamId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const ORG = "0a000000-0000-4000-8000-000000000001";
const TEAM = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ASSIGN = "a5000000-0000-4000-8000-000000000001";
const TEAMS_HREF = "/(tabs)/admin";
const coachRole = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
const managerRole = { key: "manager", label: "Team manager", pluralLabel: "Team managers" };
const head = { key: "head", label: "Head coach" } as const;
const assistant = { key: "assistant", label: "Assistant" } as const;
const season = {
  id: "5e000000-0000-4000-8000-000000000001",
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-01",
  endDate: "2027-11-12",
} as const;

const DETAIL: CoachTeamDetail = {
  org: { id: ORG, name: "Boerne Youth Chargers" },
  leagueName: "HCYFL",
  team: { id: TEAM(1), name: "3rd–4th Navy" },
  division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  season: { ...season, ageAsOf: "2027-09-01" },
  staff: [
    { name: "Luis Ortega", role: coachRole, position: head, isMe: true },
    { name: "Kendra Price", role: coachRole, position: assistant, isMe: false },
  ],
  admins: [{ name: "Dana Whitfield" }, { name: "Hal Okafor" }],
  me: { assignmentId: ASSIGN, version: 1 },
  roster: {
    players: [
      { firstName: "Noah", lastName: "Adams", grade: "3", ageOnAsOf: 8 },
      { firstName: "Ava", lastName: "Nguyen", grade: "4", ageOnAsOf: 9 },
    ],
  },
};
const ROW = {
  teamId: TEAM(1),
  teamName: "3rd–4th Navy",
  role: coachRole,
  position: head,
  others: [{ name: "Kendra Price" }],
};
const TEAMS: MyTeamsResponse = {
  orgs: [{ org: DETAIL.org, seasons: [{ season, teams: [ROW] }] }],
};
/** Luis also coaches 5th Navy, so losing 3rd-4th Navy leaves him a place in the org. */
const TEAMS_TWO: MyTeamsResponse = {
  orgs: [
    {
      org: DETAIL.org,
      seasons: [
        { season, teams: [ROW, { ...ROW, teamId: TEAM(4), teamName: "5th Navy", others: [] }] },
      ],
    },
  ],
};
const coachMe = (count = 1): MeResponse => ({ ...aliceMe, teams: { count, memberOrgCount: 1 } });
const world = (teams = TEAMS, detail = DETAIL, count = 1) => ({
  me: coachMe(count),
  coach: { teams, details: { [detail.team.id]: detail } },
});
const open = (api = newApi(world()), extra: Record<string, unknown> = {}) =>
  renderApp(<CoachTeamPage />, { api, params: { teamId: TEAM(1) }, ...extra });
const dismissTos = (r: RenderedApp) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);
const texts = (r: RenderedApp, id: string) =>
  r.view.queryAllByTestId(id).map((n) => textOf(n).trim());
const stepDownPath = `/v1/teams/${TEAM(1)}/step-down`;

describe("[US3-3] what the coach sees", () => {
  it("[FR-023] focuses the team name heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("coach-team-heading");
    expect(textOf(r.byTestId("coach-team-heading"))).toBe("3rd–4th Navy");
  });

  it("shows the division with its range and weight limit, and the season with its dates and status", async () => {
    const r = await open();
    const division = textOf(r.byTestId("coach-team-division"));
    expect(division).toContain("3rd–4th");
    expect(division).toContain("Max 100 lb");
    expect(textOf(r.byTestId("coach-team-season"))).toBe(
      "Fall 2027 · Aug 1 – Nov 12, 2027 · In season",
    );
  });

  it("the Coaches card lists each coach with their position and marks the caller '(you)'", async () => {
    const r = await open();
    expect(texts(r, "coach-team-staff-row")).toEqual([
      "Luis Ortega (you) · Head coach",
      "Kendra Price · Assistant",
    ]);
  });

  it("groups the staff by role, titled with each role's plural label, in order of first entry", async () => {
    const detail: CoachTeamDetail = {
      ...DETAIL,
      staff: [
        ...DETAIL.staff,
        { name: "Ray Dawson", role: managerRole, position: null, isMe: false },
      ],
    };
    const r = await open(newApi(world(TEAMS, detail)));
    const cards = r.view.getAllByTestId("coach-team-staff-card").map((c) => textOf(c));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatch(/^Coaches/);
    expect(cards[0]).toContain("Kendra Price");
    expect(cards[1]).toMatch(/^Team managers/);
    expect(cards[1]).toContain("Ray Dawson");
  });

  it("a team with only coaches shows one Coaches card", async () => {
    const r = await open();
    expect(r.view.getAllByTestId("coach-team-staff-card")).toHaveLength(1);
    expect(textOf(r.byTestId("coach-team-staff-card"))).toMatch(/^Coaches/);
  });

  it("the Org contacts card shows the admins' names only: no phone, no email", async () => {
    const r = await open();
    expect(texts(r, "coach-team-admin-row")).toEqual(["Dana Whitfield", "Hal Okafor"]);
    expect(allText(r)).not.toMatch(/@|\d{3}[-.\s)]?\d{3}[-.\s]?\d{4}/);
    expect(textOf(r.byTestId("coach-team-admins-card"))).toContain("Admins");
  });

  it("shows the Roster card in place of 006's placeholder (010: details in coach-roster.test.tsx)", async () => {
    const r = await open();
    expect(r.queryByTestId("coach-team-roster-placeholder")).toBeNull();
    expect(textOf(r.byTestId("coach-roster-heading"))).toBe("Roster · 2");
  });

  it("[US3-5] nothing is editable: no Add, no Edit, no invite, no sheet; the only action is Step down", async () => {
    const r = await open();
    for (const id of [
      "team-staff-add",
      "team-page-edit",
      "staff-invite",
      "staff-sheet",
      "team-staff-row",
      "staff-picker-title",
    ]) {
      expect(r.queryByTestId(id)).toBeNull();
    }
    expect(textOf(r.byTestId("coach-team-step-down"))).toContain("Step down from this team");
    const hrefsBefore = r.router.hrefs().length;
    await userEvent.press(r.view.getAllByTestId("coach-team-staff-row")[1] as never); // a co-coach's row opens nothing
    await r.settle();
    expect(r.router.hrefs().length).toBe(hrefsBefore);
    expect(r.queryByTestId("staff-sheet")).toBeNull();
  });
});

describe("[US3-4] Step down", () => {
  it("asks 'Step down from 3rd–4th Navy?' and says they stay on staff; sends nothing until confirmed", async () => {
    const r = await open();
    await press(r, "coach-team-step-down");
    expect(r.queryByTestId("coach-team-step-down-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Step down from 3rd–4th Navy?");
    expect(allText(r)).toContain(
      "You stay on staff at Boerne Youth Chargers. An admin can add you back.",
    );
    expect(r.api.callsTo("POST", stepDownPath)).toHaveLength(0);
  });

  it("Cancel sends nothing and keeps the page", async () => {
    const r = await open();
    await press(r, "coach-team-step-down");
    await press(r, "coach-team-step-down-cancel");
    expect(r.queryByTestId("coach-team-step-down-dialog")).toBeNull();
    expect(r.api.callsTo("POST", stepDownPath)).toHaveLength(0);
  });

  it("confirming sends the assignment and its version, then dismissTo Teams with 'You stepped down from 3rd–4th Navy.'", async () => {
    const r = await open();
    await press(r, "coach-team-step-down");
    await press(r, "coach-team-step-down-confirm");
    expect(r.api.callsTo("POST", stepDownPath)[0]?.body).toEqual({
      assignmentId: ASSIGN,
      expectedVersion: 1,
    });
    expect(dismissTos(r)).toEqual([TEAMS_HREF]);
    expect(r.announcements).toContain("You stepped down from 3rd–4th Navy.");
  });

  it("puts the answer in the Teams cache and does not refetch me (the tab goes on its next load)", async () => {
    const r = await open();
    const meBefore = r.api.callsTo("GET", "/v1/me").length;
    await press(r, "coach-team-step-down");
    await press(r, "coach-team-step-down-confirm");
    expect(r.api.callsTo("GET", "/v1/me").length).toBe(meBefore);
    const cached = r.queryClient.getQueryData(["teams"]) as MyTeamsResponse | undefined;
    expect(cached?.orgs[0]?.seasons).toEqual([]);
  });

  it("[FR-022] 409: shows 'Your place on this team changed. Here's what's current.' and stays", async () => {
    const api = newApi(world());
    const r = await open(api);
    api.fail("POST", stepDownPath, { status: 409, code: "edit_conflict" });
    await press(r, "coach-team-step-down");
    await press(r, "coach-team-step-down-confirm");
    expect(textOf(r.byTestId("coach-team-banner"))).toBe(
      "Your place on this team changed. Here's what's current.",
    );
    expect(dismissTos(r)).toEqual([]);
    expect(api.callsTo("GET", `/v1/teams/${TEAM(1)}`).length).toBeGreaterThan(1); // refetched
  });

  it("any other failure shows coach-team-error and stays", async () => {
    const api = newApi(world());
    const r = await open(api);
    api.fail("POST", stepDownPath, { status: 500, code: "internal" });
    await press(r, "coach-team-step-down");
    await press(r, "coach-team-step-down-confirm");
    expect(r.queryByTestId("coach-team-error")).not.toBeNull();
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[Navigation] removed while the page is open", () => {
  async function loseTeam(r: RenderedApp, api: ReturnType<typeof newApi>, left: MyTeamsResponse) {
    // The admin removed the coach: the team answers 404 and the Teams list is what is left.
    api.seed({ coach: { teams: left, details: {} } });
    await r.queryClient.refetchQueries({ queryKey: ["teams", TEAM(1)] });
    await r.settle();
  }

  it('last place in the org: "You\'re no longer a coach of 3rd–4th Navy.", then Teams', async () => {
    const api = newApi(world());
    const r = await open(api);
    await loseTeam(r, api, { orgs: [{ org: DETAIL.org, seasons: [] }] });
    expect(r.announcements).toContain("You're no longer a coach of 3rd–4th Navy.");
    expect(dismissTos(r)).toEqual([TEAMS_HREF]);
  });

  it('another team left in the org: "You\'re no longer on this team.", then Teams', async () => {
    const api = newApi(world(TEAMS_TWO));
    const r = await open(api);
    await loseTeam(r, api, {
      orgs: [
        {
          org: DETAIL.org,
          seasons: [
            { season, teams: [{ ...ROW, teamId: TEAM(4), teamName: "5th Navy", others: [] }] },
          ],
        },
      ],
    });
    expect(r.announcements).toContain("You're no longer on this team.");
    expect(dismissTos(r)).toEqual([TEAMS_HREF]);
  });

  it("[FR-009] a team that is not the caller's answers 404: nothing of it is shown", async () => {
    const r = await renderApp(<CoachTeamPage />, {
      api: newApi(world()),
      params: { teamId: TEAM(99) },
    });
    expect(r.queryByTestId("coach-team-heading")).toBeNull();
    expect(allText(r)).not.toContain("3rd–4th Navy");
    expect(dismissTos(r)).toEqual([TEAMS_HREF]);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "coach team page", (v) => open(newApi(world()), v));
itIsAccessibleLargest(
  "[FR-023] [SC-008]",
  "coach team page with the Step down dialog",
  async (v) => {
    const r = await open(newApi(world()), v);
    await press(r, "coach-team-step-down");
    return r;
  },
);
