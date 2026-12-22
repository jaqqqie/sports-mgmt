/**
 * T012 [US1] [US2] Team page, admin (K1)
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`, params
 * `{ orgId, seasonId, divisionId, teamId }`).
 * FR-016 (details, a Coaches card: head first, then assistants by name, then pending invites; Add a coach with FR-011's
 * limit), US2-1 (Add a coach opens the picker), US2-3 (a coach row opens the
 * sheet; a pending invite row opens 002's invite sheet), US1-5 (pending rows read "invite pending"), SC-005 (a card per
 * team-scoped role, labelled from the role definition), SI-14 (an archived team or season is read-only), navigation
 * contract (heading focus; focus returns to the Coaches heading; "Added Ray
 * Dawson as head coach." shown on the page; team removed while open -> "This team was removed."), FR-023, SC-008.
 * Ids (plan Appendix A): team-page-heading (focus), team-page-division, team-page-season, team-page-notice,
 * team-staff-card, team-staff-heading, team-staff-row, team-staff-empty, team-staff-add, team-staff-limit,
 * team-status(-title/-add/-invite) (040), team-page-error, staff-sheet, org-invite-sheet. The settings: team-settings.test.tsx.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(), teamStaffEntry(); `FakeWorld.roles`;
 * `teamCan()` gives `addStaff: true` for an open team (staff.manage assumed); `postTeamNotice(teamId, message)` in
 * `@/features/staff/teamNotice`.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, TeamStaffEntry } from "@sm/contracts";
import { act, userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import { postTeamNotice } from "@/features/staff/teamNotice";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  archivedTeam,
  coltsSeason,
  controls,
  fall26,
  fall27,
  G,
  ORG1,
  rowText,
  SID,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";
import { role, teamStaffEntry } from "../staff-support";

const AT = "2027-08-01T15:04:05.000Z";
const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const DIV_HREF = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${G.g34}`;

const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description: "Sees only the teams they coach.",
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  retired: false,
  permissions: ["own_teams.read"],
});
const TEAM_MANAGER = role({
  key: "team_manager",
  label: "Team manager",
  pluralLabel: "Team managers",
  description: "Keeps the team running.",
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: null,
  sortOrder: 30,
  retired: false,
  permissions: ["own_teams.read"],
});

const member = (
  n: number,
  first: string,
  last: string,
  position: "head" | "assistant" | null,
  roleKey = "coach",
): TeamStaffEntry =>
  teamStaffEntry({
    kind: "member",
    assignmentId: ASSIGN(n),
    adultId: AD(n),
    firstName: first,
    lastName: last,
    roleKey,
    position,
    version: 1,
    updatedAt: AT,
    updatedBy: null,
    isMe: false,
  });
const invite = (name: string, position: "head" | "assistant"): TeamStaffEntry =>
  teamStaffEntry({
    kind: "invite",
    inviteId: "ad000000-0000-4000-8000-0000000000a5",
    inviteeName: name,
    roleKey: "coach",
    position,
    status: "pending",
    expiresAt: "2027-08-17T10:00:00.000Z",
  });

/** Head first, assistants by name (Zed given before Kendra on purpose), then the pending invite last. */
const NAVY: TeamStaffEntry[] = [
  member(1, "Luis", "Ortega", "head"),
  member(3, "Zed", "Zimmer", "assistant"),
  member(2, "Kendra", "Price", "assistant"),
  invite("Ashley Moore", "assistant"),
];
const sixCoaches = (): TeamStaffEntry[] => [
  member(20, "Pat", "One", "head"),
  ...[21, 22, 23].map((n) => member(n, "Sam", `Assist${n}`, "assistant")),
  member(24, "Sam", "Assist24", "assistant"),
  invite("Ashley Moore", "assistant"), // pending invites count toward the 6
];

const season = (
  over: Partial<Record<"g34" | "g5" | "g6", ReturnType<typeof team>[]>> = {},
): SeasonDetail =>
  fall27({
    g34: over.g34 ?? [
      team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34, staff: NAVY }),
      team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34, staff: [] }),
      team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34, staff: sixCoaches() }),
    ],
    g5: over.g5 ?? [],
    g6: over.g6 ?? [],
  });
const world = (s: SeasonDetail = season(), roles = [COACH]) => ({
  ...seasonsWorld({
    org1: [s, fall26()],
    org2: [coltsSeason()],
    chargersOver: {
      permissions: [
        "season_setup.read",
        "season_setup.manage",
        "staff.read",
        "staff.manage",
      ] as never,
    },
  }),
  roles,
});
const open = (
  teamId = TID(1),
  api = newApi(world()),
  extra: Record<string, unknown> = {},
  over: { seasonId?: string; divisionId?: string } = {},
) =>
  renderApp(<TeamPage />, {
    api,
    params: {
      orgId: ORG1,
      seasonId: over.seasonId ?? SID.fall27,
      divisionId: over.divisionId ?? G.g34,
      teamId,
    },
    ...extra,
  });
const staffRows = (r: RenderedApp) =>
  // 014: "invite pending" is a status label now; the row's spoken label (what the flows match) keeps the whole line.
  r.view.queryAllByTestId("team-staff-row").map((n) => String(n.props.accessibilityLabel).trim());

describe("[FR-016] what the team page shows", () => {
  it("[FR-023] focuses the team name heading, which reads the name", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("team-page-heading");
    expect(textOf(r.byTestId("team-page-heading"))).toBe("3rd–4th Navy");
  });

  it("shows the division's range and weight limit and the season", async () => {
    const r = await open();
    expect(textOf(r.byTestId("team-page-division"))).toContain("Grades 3–4 · Max 100 lb");
    expect(textOf(r.byTestId("team-page-season"))).toContain("Fall 2027");
  });

  it("[FR-016] Coaches card: head first, then assistants by name, then pending invites marked 'invite pending'", async () => {
    const r = await open();
    expect(textOf(r.byTestId("team-staff-heading"))).toContain("Coaches");
    expect(staffRows(r)).toEqual([
      "Luis Ortega · Head coach",
      "Kendra Price · Assistant",
      "Zed Zimmer · Assistant",
      "Ashley Moore · Assistant · invite pending",
    ]);
  });

  it("with no coach the card says 'No coach yet'", async () => {
    const r = await open(TID(2));
    expect(textOf(r.byTestId("team-staff-empty"))).toBe("No coach yet");
    expect(staffRows(r)).toEqual([]);
  });

  it("[SC-005] shows a card per team-scoped role, labelled by its definition (a role that is only data)", async () => {
    const s = season({
      g34: [
        team({
          id: TID(1),
          name: "3rd–4th Navy",
          divisionId: G.g34,
          staff: [
            member(1, "Luis", "Ortega", "head"),
            member(9, "Tina", "Lopez", null, "team_manager"),
          ],
        }),
      ],
    });
    const r = await open(TID(1), newApi(world(s, [COACH, TEAM_MANAGER])));
    expect(r.view.queryAllByTestId("team-staff-card")).toHaveLength(2);
    const headings = r.view.queryAllByTestId("team-staff-heading").map((n) => textOf(n));
    expect(headings[0]).toContain("Coaches");
    expect(headings[1]).toContain("Team managers");
    expect(staffRows(r)).toContain("Tina Lopez · Team manager");
  });

  it("[SC-004] a team of another org is gone: nothing of the Colts shows", async () => {
    const r = await open("e1000000-0000-4000-8000-000000000050");
    expect(allText(r)).not.toContain("Colts");
    expect(r.announcements).toContain("This team was removed.");
  });
});

describe("[US2-1] Add a coach and the limit", () => {
  it("Add a coach opens the picker for the coach role", async () => {
    const r = await open();
    await press(r, "team-staff-add");
    expect(r.router.lastHref()).toMatch(/\/teams\/[^/?]+\/add-staff\?.*roleKey=coach/);
    expect(textOf(r.byTestId("team-staff-add"))).toContain("Add a coach");
  });

  it("[FR-011] at 6 coaches (invites included) Add is hidden and the limit is said", async () => {
    const r = await open(TID(3));
    expect(r.queryByTestId("team-staff-add")).toBeNull();
    expect(textOf(r.byTestId("team-staff-limit"))).toBe(
      "A team can have up to 6 coaches, pending invites included.",
    );
  });

  it("a retired role with nobody on this team has no card and no Add", async () => {
    const r = await open(TID(2), newApi(world(season(), [{ ...COACH, retired: true }])));
    expect(r.queryByTestId("team-staff-add")).toBeNull();
  });
});

describe("[040 A1] what the team still needs", () => {
  const withStaff = (staff: TeamStaffEntry[] | null, over: Partial<SeasonDetail> = {}) => {
    const s = season({
      g34: [team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34, staff } as never)],
    });
    return open(TID(1), newApi(world({ ...s, ...over })));
  };
  const title = (r: RenderedApp) => textOf(r.byTestId("team-status-title"));

  it("no coach: says so, and its button opens the picker", async () => {
    const r = await withStaff([]);
    expect(title(r)).toMatch(/no coach/i);
    await press(r, "team-status-add");
    expect(r.router.lastHref()).toMatch(/\/add-staff\?.*roleKey=coach/);
  });

  it("only an assistant: no head coach", async () => {
    const r = await withStaff([member(2, "Kendra", "Price", "assistant")]);
    expect(title(r)).toMatch(/no head coach/i);
    expect(r.queryByTestId("team-status-add")).not.toBeNull();
  });

  it("a head coach who hasn't answered: names them and opens their invite", async () => {
    const r = await withStaff([
      member(2, "Kendra", "Price", "assistant"),
      invite("Ashley Moore", "head"),
    ]);
    expect(title(r)).toContain("Ashley Moore");
    expect(r.queryByTestId("team-status-add")).toBeNull();
    await press(r, "team-status-invite");
    expect(r.queryByTestId("org-invite-sheet")).not.toBeNull();
  });

  it("an accepted head coach: nothing to sort out, no button", async () => {
    const r = await withStaff([member(1, "Luis", "Ortega", "head")]);
    expect(title(r)).toMatch(/nothing/i);
    expect(r.queryByTestId("team-status-add")).toBeNull();
    expect(r.queryByTestId("team-status-invite")).toBeNull();
  });

  it("a season that has ended, or staff this adult can't read: no claim about coaches", async () => {
    const ended = await withStaff([], { startDate: "2027-03-01", endDate: "2027-06-01" });
    expect(ended.queryByTestId("team-page-heading")).not.toBeNull();
    expect(ended.queryByTestId("team-status")).toBeNull();
    const unread = await withStaff(null);
    expect(unread.queryByTestId("team-status")).toBeNull();
  });
});

describe("[US2-3] rows", () => {
  it("a coach row opens the coach-on-team sheet", async () => {
    const r = await open();
    const row = r.view.getAllByTestId("team-staff-row").find((n) => /Kendra Price/.test(textOf(n)));
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    expect(r.queryByTestId("staff-sheet")).not.toBeNull();
  });

  it("a pending invite row opens 002's invite actions (Share again, Revoke), not the coach sheet", async () => {
    const r = await open();
    const row = r.view
      .getAllByTestId("team-staff-row")
      .find((n) => /invite pending/i.test(textOf(n)));
    if (!row) throw new Error("no row");
    await userEvent.press(row);
    await r.settle();
    expect(r.queryByTestId("org-invite-sheet")).not.toBeNull();
    expect(r.queryByTestId("staff-sheet")).toBeNull();
  });
});

describe("read-only states", () => {
  it("[040 A7] an archived team in an open season: its date and Restore, no coach warning, no Add, no settings", async () => {
    const s = season({
      g34: [archivedTeam({ id: TID(4), name: "3rd–4th Old", divisionId: G.g34, staff: [] })],
    });
    const r = await open(TID(4), newApi(world(s)));
    expect(r.queryByTestId("team-restore")).not.toBeNull();
    for (const id of ["team-staff-add", "team-status-add", "team-settings"])
      expect(r.queryByTestId(id)).toBeNull();
  });

  it("[SI-14] a team of an archived season is read-only: coaches listed, no Add, no Edit, rows open no sheet", async () => {
    const archivedTeam = team({
      id: TID(30),
      name: "Fall26 Navy",
      divisionId: G.arch,
      staff: [member(40, "Old", "Coach", "head")],
    });
    const s = fall26();
    const d = s.divisions[0];
    if (!d) throw new Error("fixture");
    const api = newApi({
      ...seasonsWorld({
        org1: [
          season(),
          { ...s, divisions: [{ ...d, teams: [archivedTeam, ...d.teams.slice(1)] }] },
        ],
        org2: [coltsSeason()],
      }),
      roles: [COACH], // the card and its position words come from the role definition
    });
    const r = await open(TID(30), api, {}, { seasonId: SID.fall26, divisionId: G.arch });
    expect(staffRows(r)).toEqual(["Old Coach · Head coach"]);
    expect(r.queryByTestId("team-staff-add")).toBeNull();
    expect(r.queryByTestId("team-settings")).toBeNull();
    expect(r.queryByTestId("team-status")).toBeNull(); // nothing to sort out in a season that is put away
    await press(r, "team-staff-row");
    expect(r.queryByTestId("staff-sheet")).toBeNull();
  });
});

describe("[nav] notice, focus return and gone", () => {
  it("shows what the picker or sheet posted ('Added Ray Dawson as head coach.')", async () => {
    const r = await open();
    await act(async () => {
      postTeamNotice(TID(1), "Added Ray Dawson as head coach.");
    });
    expect(textOf(r.byTestId("team-page-notice"))).toBe("Added Ray Dawson as head coach.");
  });

  it("opening the page focuses the heading and nothing else", async () => {
    const r = await open();
    expect(r.focus.history()).toEqual(["team-page-heading"]);
  });

  it("back from the picker returns focus to the Coaches card heading", async () => {
    const r = await open();
    await press(r, "team-staff-add");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("team-staff-heading");
  });

  it("a team deleted by someone else while open: 'This team was removed.' and back to the division page", async () => {
    const api = newApi(world());
    const r = await open(TID(2), api);
    controls(api).removeAsOtherAdmin(TID(2));
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.announcements).toContain("This team was removed.");
    expect(r.router.wentBack() || r.router.hrefs().includes(DIV_HREF)).toBe(true);
  });

  it("[FR-022] a failed load shows team-page-error with Retry", async () => {
    const api = newApi(world());
    api.setOffline(true);
    const r = await open(TID(1), api);
    expect(r.queryByTestId("team-page-error")).not.toBeNull();
  });

  it("row text carries the row's own label for a screen reader", async () => {
    const r = await open();
    const first = r.view.getAllByTestId("team-staff-row")[0];
    expect(rowText(first as never)).toContain("Luis Ortega");
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "team page with coaches", (v) =>
  open(TID(1), newApi(world()), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "team page with no coach", (v) =>
  open(TID(2), newApi(world()), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "team page at the coach limit", (v) =>
  open(TID(3), newApi(world()), v),
);
