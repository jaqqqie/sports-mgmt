/**
 * [US3-AS1, US3-AS2, US3-AS3, US3-AS4, FR-010, FR-012, SC-003, SC-004, SC-007] The coach's Roster card
 * (`@/app/(tabs)/teams/[teamId]`, params `{ teamId }`), reading `CoachTeamDetail.roster` (null when the caller holds no `own_team_rosters.read` on the team).
 * Wording (contracts/api.md "Wording"): heading `Roster · <n>`; row `<First Last>`, `<gradeLine> · Age <n>` ("Grade 3", "Kindergarten"), in the order the API sends them (last name, first name);
 * rows open nothing; empty `No players yet. <org> adds them.`; `roster: null` shows no card (006's placeholder is gone). FR-012: exactly name, grade and age;
 * never the birth date, "Outside range", the registration date, who registered, a guardian, or who has no team.
 * Test ids proposed: coach-roster-card, coach-roster-heading, coach-roster-row, coach-roster-empty.
 * Excluded from jest and tsc until T034 lands the card. (The API's refusals of other rosters are the API lane's rosters-coach tests.)
 */
import { describe, expect, it } from "@jest/globals";
import type { CoachTeamDetail, MeResponse, MyTeamsResponse } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import CoachTeamPage from "@/app/(tabs)/teams/[teamId]";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, textOf } from "../_support";
import { coachPlayer } from "../fake-api/rosters";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const ORG = "0a000000-0000-4000-8000-000000000001";
const TEAM = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const coachRole = { key: "coach", label: "Coach", pluralLabel: "Coaches" };
const head = { key: "head", label: "Head coach" } as const;
const season = {
  id: "5e000000-0000-4000-8000-000000000001",
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-01",
  endDate: "2027-11-12",
} as const;

/** Navy's five (SC-004): sorted by last name then first name, as the API sends them. Ella Brooks is "Outside range" for the admin, never for the coach. */
const NAVY = [
  coachPlayer("Noah", "Adams", "3", 8),
  coachPlayer("Ella", "Brooks", "2", 7),
  coachPlayer("Isla", "Chen", "3", 8),
  coachPlayer("Owen", "Davis", "4", 9),
  coachPlayer("Ava", "Nguyen", "4", 9),
];
const detail = (roster: CoachTeamDetail["roster"] | undefined): CoachTeamDetail =>
  ({
    org: { id: ORG, name: "Boerne Youth Chargers" },
    leagueName: "HCYFL",
    team: { id: TEAM(1), name: "3rd–4th Navy" },
    division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
    season: { ...season, ageAsOf: "2027-09-01" },
    staff: [{ name: "Luis Ortega", role: coachRole, position: head, isMe: true }],
    admins: [{ name: "Dana Whitfield" }],
    me: { assignmentId: "a5000000-0000-4000-8000-000000000001", version: 1 },
    roster: roster === undefined ? { players: NAVY } : roster,
  }) as CoachTeamDetail;
const TEAMS: MyTeamsResponse = {
  orgs: [
    {
      org: { id: ORG, name: "Boerne Youth Chargers" },
      seasons: [
        {
          season,
          teams: [
            {
              teamId: TEAM(1),
              teamName: "3rd–4th Navy",
              role: coachRole,
              position: head,
              others: [],
            },
          ],
        },
      ],
    },
  ],
} as never;
const coachMe: MeResponse = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };
const open = (roster?: CoachTeamDetail["roster"], extra: Record<string, unknown> = {}) =>
  renderApp(<CoachTeamPage />, {
    api: newApi({ me: coachMe, coach: { teams: TEAMS, details: { [TEAM(1)]: detail(roster) } } }),
    params: { teamId: TEAM(1) },
    ...extra,
  });
const rows = (r: RenderedApp) => r.view.queryAllByTestId("coach-roster-row").map((n) => textOf(n));

describe("[US3-AS1, SC-004] what the coach sees", () => {
  it("replaces 006's dashed placeholder; heading 'Roster · 5'", async () => {
    const r = await open();
    expect(r.queryByTestId("coach-team-roster-placeholder")).toBeNull();
    expect(textOf(r.byTestId("coach-roster-heading"))).toBe("Roster · 5");
  });
  it("each player: first and last name, then 'Grade 3 · Age 8', in the API's order", async () => {
    const r = await open();
    const t = rows(r);
    expect(t).toHaveLength(5);
    expect(t.map((x) => x.match(/^[A-Za-z]+ [A-Za-z]+/)?.[0])).toEqual([
      "Noah Adams",
      "Ella Brooks",
      "Isla Chen",
      "Owen Davis",
      "Ava Nguyen",
    ]);
    expect(t[0]).toContain("Grade 3 · Age 8");
    expect(t[4]).toContain("Grade 4 · Age 9");
  });
  it("kindergarten reads 'Kindergarten · Age 6'", async () => {
    const r = await open({ players: [coachPlayer("Kai", "Park", "k", 6)] });
    expect(rows(r)[0]).toContain("Kindergarten · Age 6");
  });
  it("[SC-004] Ella Brooks is not marked 'Outside range' for the coach, and nothing else of the admin's view appears", async () => {
    const r = await open();
    expect(rows(r).find((x) => x.startsWith("Ella Brooks"))).toContain("Grade 2 · Age 7");
    expect(allText(r)).not.toMatch(
      /Outside range|have no team|Registered|Born|\d{4}-\d{2}-\d{2}|Guardian|@|\(415\)/,
    );
  });
  it("an empty roster says 'No players yet. Boerne Youth Chargers adds them.'", async () => {
    const r = await open({ players: [] });
    expect(textOf(r.byTestId("coach-roster-heading"))).toBe("Roster · 0");
    expect(textOf(r.byTestId("coach-roster-empty"))).toBe(
      "No players yet. Boerne Youth Chargers adds them.",
    );
    expect(rows(r)).toEqual([]);
  });
  it("[FR-010] roster: null (no own_team_rosters.read on this team): no Roster card and no placeholder; the rest of the page is unchanged", async () => {
    const r = await open(null);
    expect(r.queryByTestId("coach-roster-card")).toBeNull();
    expect(r.queryByTestId("coach-roster-heading")).toBeNull();
    expect(r.queryByTestId("coach-team-roster-placeholder")).toBeNull();
    expect(textOf(r.byTestId("coach-team-heading"))).toBe("3rd–4th Navy");
    expect(r.queryByTestId("coach-team-staff-card")).not.toBeNull();
  });
  it("[FR-012] a field the API should never send is not rendered even if it is there (defence in depth: birth date, guardian)", async () => {
    const leaky = {
      ...coachPlayer("Zed", "Leak", "3", 8),
      dateOfBirth: "2018-03-14",
      guardians: ["Priya Ortega"],
      outsideRange: true,
    };
    const r = await open({ players: [leaky] } as never);
    expect(allText(r)).not.toMatch(/2018|Priya|Outside range/);
  });
});

describe("[US3-AS1] rows open nothing", () => {
  it("pressing a row navigates nowhere and opens no sheet", async () => {
    const r = await open();
    const before = r.router.calls.length;
    await userEvent.press(r.view.getAllByTestId("coach-roster-row")[1] as never);
    await r.settle();
    expect(r.router.calls.length).toBe(before);
    expect(r.view.queryAllByRole("alert")).toHaveLength(0);
  });
  it("rows are plain text, not buttons or links", async () => {
    const r = await open();
    for (const n of r.view.getAllByTestId("coach-roster-row")) {
      const role = n.props.accessibilityRole ?? n.props.role;
      expect(["button", "link", "checkbox", "radio", "tab"]).not.toContain(role);
      expect(typeof n.props.onPress).not.toBe("function");
      expect(typeof n.props.onClick).not.toBe("function");
    }
  });
});

describe("[Navigation] focus is still 006's", () => {
  it("opening the page focuses the team name heading, not the roster", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("coach-team-heading");
  });
});

describe("[SC-007] accessibility", () => {
  it("the Roster heading is a header", async () => {
    const r = await open();
    const h = r.byTestId("coach-roster-heading");
    expect(["header", "heading"]).toContain(h.props.accessibilityRole ?? h.props.role);
  });
  itIsAccessibleLargest("[SC-007]", "the coach team page with a roster", (o) => open(undefined, o));
});
