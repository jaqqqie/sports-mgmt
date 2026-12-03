/**
 * T012 [US2] Coach-on-team sheet (a modal opened from a coach row of the admin team page, so these tests render
 * `@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index`).
 * US2-3 (Make head coach / Make assistant, Remove from this team, See all of Ray's teams), US2-4 (swap question
 * "Luis Ortega is head coach. Make Kendra Price head coach and Luis an assistant?", one change), FR-017, FR-022
 * (`expectedVersion`, `expectedHeadAssignmentId`; 409 edit_conflict shows the banner and re-renders; 410 closes),
 * FR-003 (a role without positions has no head or assistant action), navigation contract (focus the sheet title
 * "Kendra Price, 3rd–4th Navy"; dismiss returns focus to that coach's row; writes close the sheet with the notice),
 * FR-023, SC-008.
 * Ids (plan Appendix A): staff-sheet (overlay, accessibilityViewIsModal), staff-sheet-title (focus),
 * staff-sheet-make-head, staff-sheet-make-assistant, staff-sheet-remove, staff-sheet-see-all, staff-sheet-close,
 * staff-sheet-conflict, staff-sheet-error, staff-swap-dialog / -confirm / -cancel, staff-remove-dialog / -confirm /
 * -cancel, team-staff-row.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(), teamStaffEntry(); `FakeWorld.roles`; `teamCan()`
 * addStaff; the fake's POST .../staff/{assignmentId}/position and .../remove check `expectedVersion` and answer the updated
 * SeasonDetail; a 409 edit_conflict raised with `api.fail` answers `changedBy`, `changedAt` and `current` (the whole
 * season as it is in the world), as 005's team routes do.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, TeamStaffEntry } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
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
import { role, teamStaffEntry } from "../staff-support";

const AT = "2027-08-01T15:04:05.000Z";
const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const KENDRA = AD(11);
const base = `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams`;

const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description: "Sees only the teams they coach.",
  needsMfa: false,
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
  needsMfa: false,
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

const season = (): SeasonDetail =>
  fall27({
    g34: [
      // Luis head, Kendra assistant: the swap case (US2-4).
      team({
        id: TID(1),
        name: "3rd–4th Navy",
        divisionId: G.g34,
        staff: [member(1, "Luis", "Ortega", "head"), member(11, "Kendra", "Price", "assistant")],
      }),
      // Only an assistant: making her head needs no swap.
      team({
        id: TID(2),
        name: "3rd–4th Gold",
        divisionId: G.g34,
        staff: [member(12, "Ray", "Dawson", "assistant")],
      }),
      team({
        id: TID(3),
        name: "3rd–4th White",
        divisionId: G.g34,
        staff: [member(9, "Tina", "Lopez", null, "team_manager")],
      }),
    ],
  });
const world = () => ({
  ...seasonsWorld({
    org1: [season(), fall26()],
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
  roles: [COACH, TEAM_MANAGER],
});
const open = (teamId = TID(1), api = newApi(world()), extra: Record<string, unknown> = {}) =>
  renderApp(<TeamPage />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34, teamId },
    ...extra,
  });
async function openSheet(r: RenderedApp, name: string) {
  const row = r.view.getAllByTestId("team-staff-row").find((n) => textOf(n).includes(name));
  if (!row) throw new Error(`No coach row for ${name}`);
  await userEvent.press(row);
  await r.settle();
}
const closed = (r: RenderedApp) => r.queryByTestId("staff-sheet") === null;

describe("[US2-3] the sheet", () => {
  it("[FR-023] is modal and focuses its title: 'Kendra Price, 3rd–4th Navy'", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    expect(r.byTestId("staff-sheet").props.accessibilityViewIsModal).toBe(true);
    expect(r.focus.testID()).toBe("staff-sheet-title");
    expect(textOf(r.byTestId("staff-sheet-title"))).toBe("Kendra Price, 3rd–4th Navy");
  });

  it("an assistant is offered Make head coach, Remove from this team and See all of Kendra's teams (no Make assistant)", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    expect(textOf(r.byTestId("staff-sheet-make-head"))).toContain("Make head coach");
    expect(r.queryByTestId("staff-sheet-make-assistant")).toBeNull();
    expect(textOf(r.byTestId("staff-sheet-remove"))).toContain("Remove from this team");
    expect(textOf(r.byTestId("staff-sheet-see-all"))).toContain("See all of Kendra's teams");
    expect(r.queryByTestId("staff-sheet-close")).not.toBeNull();
  });

  it("a head is offered Make assistant (no Make head coach)", async () => {
    const r = await open();
    await openSheet(r, "Luis Ortega");
    expect(textOf(r.byTestId("staff-sheet-make-assistant"))).toContain("Make assistant");
    expect(r.queryByTestId("staff-sheet-make-head")).toBeNull();
  });

  it("[FR-003] a role without positions (Team manager) has neither, only Remove and See all", async () => {
    const r = await open(TID(3));
    await openSheet(r, "Tina Lopez");
    expect(r.queryByTestId("staff-sheet-make-head")).toBeNull();
    expect(r.queryByTestId("staff-sheet-make-assistant")).toBeNull();
    expect(r.queryByTestId("staff-sheet-remove")).not.toBeNull();
  });

  it("See all of Kendra's teams opens her staff page", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-see-all");
    expect(r.router.lastHref()).toBe(
      `/(tabs)/admin/${ORG1}/staff/${KENDRA}?origin=team&teamId=${TID(1)}`,
    );
  });

  it("Close dismisses the sheet and focus returns to that coach's row", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-close");
    expect(closed(r)).toBe(true);
    expect(r.focus.testID()).toBe("team-staff-row");
  });
});

describe("[US2-4] making someone head coach", () => {
  it("when another head exists it asks the swap question first, and sends nothing until confirmed", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-make-head");
    expect(r.queryByTestId("staff-swap-dialog")).not.toBeNull();
    expect(allText(r)).toContain(
      "Luis Ortega is head coach. Make Kendra Price head coach and Luis an assistant?",
    );
    expect(r.api.callsTo("POST", /\/position$/)).toHaveLength(0);
    await press(r, "staff-swap-cancel");
    expect(r.api.callsTo("POST", /\/position$/)).toHaveLength(0);
  });

  it("confirming sends one change with the version and the head the sheet showed; the sheet closes with 'Kendra Price is now head coach.'", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-make-head");
    await press(r, "staff-swap-confirm");
    const calls = r.api.callsTo("POST", `${base}/${TID(1)}/staff/${ASSIGN(11)}/position`);
    expect(calls).toHaveLength(1); // one change, not two
    expect(calls[0]?.body).toEqual({
      expectedVersion: 1,
      position: "head",
      expectedHeadAssignmentId: ASSIGN(1),
    });
    expect(closed(r)).toBe(true);
    expect(r.announcements).toContain("Kendra Price is now head coach.");
  });

  it("with no head on the team there is no question: expectedHeadAssignmentId is null", async () => {
    const r = await open(TID(2));
    await openSheet(r, "Ray Dawson");
    await press(r, "staff-sheet-make-head");
    expect(r.queryByTestId("staff-swap-dialog")).toBeNull();
    expect(
      r.api.callsTo("POST", `${base}/${TID(2)}/staff/${ASSIGN(12)}/position`)[0]?.body,
    ).toEqual({
      expectedVersion: 1,
      position: "head",
      expectedHeadAssignmentId: null,
    });
    expect(closed(r)).toBe(true);
  });

  it("Make assistant sends the position change for the head", async () => {
    const r = await open();
    await openSheet(r, "Luis Ortega");
    await press(r, "staff-sheet-make-assistant");
    expect(
      r.api.callsTo("POST", `${base}/${TID(1)}/staff/${ASSIGN(1)}/position`)[0]?.body,
    ).toMatchObject({ expectedVersion: 1, position: "assistant" });
    expect(closed(r)).toBe(true);
  });
});

describe("[US2-3] Remove from this team", () => {
  it("confirms 'Remove Kendra Price from 3rd–4th Navy?' / 'Kendra Price stays on staff.', then removes and closes with a notice", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-remove");
    expect(r.queryByTestId("staff-remove-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Remove Kendra Price from 3rd–4th Navy?");
    expect(allText(r)).toContain("Kendra Price stays on staff.");
    expect(r.api.callsTo("POST", /\/remove$/)).toHaveLength(0);
    await press(r, "staff-remove-confirm");
    expect(r.api.callsTo("POST", `${base}/${TID(1)}/staff/${ASSIGN(11)}/remove`)[0]?.body).toEqual({
      expectedVersion: 1,
    });
    expect(closed(r)).toBe(true);
    expect(r.announcements).toContain("Removed Kendra Price from this team.");
  });

  it("Cancel sends nothing", async () => {
    const r = await open();
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-remove");
    await press(r, "staff-remove-cancel");
    expect(r.queryByTestId("staff-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", /\/remove$/)).toHaveLength(0);
  });
});

describe("[FR-022] conflicts and gone", () => {
  it("409 edit_conflict: the sheet shows staff-sheet-conflict and stays open, re-rendered from what is saved", async () => {
    const api = newApi(world());
    const r = await open(TID(1), api);
    await openSheet(r, "Kendra Price");
    api.fail("POST", /\/position$/, { status: 409, code: "edit_conflict" });
    await press(r, "staff-sheet-make-head");
    await press(r, "staff-swap-confirm");
    expect(r.queryByTestId("staff-sheet-conflict")).not.toBeNull();
    expect(closed(r)).toBe(false);
  });

  it("410: 'Kendra Price is no longer on this team.' and the sheet closes", async () => {
    const api = newApi(world());
    const r = await open(TID(1), api);
    await openSheet(r, "Kendra Price");
    api.fail("POST", /\/remove$/, { status: 410, code: "gone" });
    await press(r, "staff-sheet-remove");
    await press(r, "staff-remove-confirm");
    expect(r.announcements).toContain("Kendra Price is no longer on this team.");
    expect(closed(r)).toBe(true);
  });

  it("any other failure shows staff-sheet-error and keeps the sheet", async () => {
    const api = newApi(world());
    const r = await open(TID(1), api);
    await openSheet(r, "Luis Ortega");
    api.fail("POST", /\/position$/, { status: 500, code: "internal" });
    await press(r, "staff-sheet-make-assistant");
    expect(r.queryByTestId("staff-sheet-error")).not.toBeNull();
    expect(closed(r)).toBe(false);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "coach-on-team sheet (assistant)", async (v) => {
  const r = await open(TID(1), newApi(world()), v);
  await openSheet(r, "Kendra Price");
  return r;
});
itIsAccessibleLargest(
  "[FR-023] [SC-008]",
  "coach-on-team sheet with the swap dialog",
  async (v) => {
    const r = await open(TID(1), newApi(world()), v);
    await openSheet(r, "Kendra Price");
    await press(r, "staff-sheet-make-head");
    return r;
  },
);
