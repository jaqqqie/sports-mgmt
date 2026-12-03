/**
 * 006 review fix 1: after Create invite link, Remove from staff and the gone path, the user lands on the opener that is
 * really in the stack. The jest router mock only records calls, so these tests feed the recorded calls of each screen
 * through `applyNav` (expo-router 58's POP_TO: nearest route of the same name, else REPLACE THE CURRENT screen) and assert
 * the whole stack, not only the last route name.
 *
 * Paths tested:
 *  - Staff page (By team) -> Add a coach -> picker -> Invite a new coach -> step 2 -> Create invite link: [staff].
 *  - Team page -> picker -> Invite a new coach -> step 2 -> Create / Cancel: back on the team page, nothing extra.
 *  - Team page -> sheet -> "See all of Kendra's teams" -> Remove from staff (and the 410): back on the team page.
 *  - Staff page -> person row -> Remove from staff: [staff].
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, StaffPerson, TeamStaffEntry } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import AddStaff from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-staff";
import TeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import StaffMemberPage from "@/app/(tabs)/admin/[orgId]/staff/[adultId]";
import StaffPage from "@/app/(tabs)/admin/[orgId]/staff/index";
import InviteStep2 from "@/app/(tabs)/admin/[orgId]/staff/invite/[roleKey]";
import type { RenderedApp } from "../_helpers";
import { fill, newApi, press } from "../_support";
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
import { applyNav, queryParams } from "../stack-sim";
import { role, staffPerson, teamStaffEntry } from "../staff-support";

const AT = "2027-08-01T15:04:05.000Z";
const KENDRA = "00000000-0000-4000-8000-000000000011";
const ASSIGN = "a5000000-0000-4000-8000-000000000011";
const MEM = "ab000000-0000-4000-8000-0000000000c2";
const STAFF = `/(tabs)/admin/${ORG1}/staff`;
const DIVISION = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${G.k2}`;
const teamPage = (teamId: string, divisionId: string) =>
  `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${divisionId}/teams/${teamId}`;

const ADMIN = role({
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  needsMfa: true,
  scope: "org",
  isAdmin: true,
  sortOrder: 10,
  permissions: ["staff.manage"],
});
const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  permissions: ["own_teams.read"],
});

const kendra = (): TeamStaffEntry =>
  teamStaffEntry({
    kind: "member",
    assignmentId: ASSIGN,
    adultId: KENDRA,
    firstName: "Kendra",
    lastName: "Price",
    roleKey: "coach",
    position: "assistant",
    version: 1,
    updatedAt: AT,
    updatedBy: null,
    isMe: false,
  });
const season = (): SeasonDetail =>
  fall27({
    k2: [team({ id: TID(7), name: "K–2nd Navy", divisionId: G.k2, staff: [] })],
    g34: [team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34, staff: [kendra()] })],
  });
const people = (): StaffPerson[] => [
  staffPerson({
    adultId: KENDRA,
    firstName: "Kendra",
    lastName: "Price",
    memberships: [{ membershipId: MEM, roleKey: "coach" }],
    assignments: [
      {
        assignmentId: ASSIGN,
        teamId: TID(1),
        teamName: "3rd–4th Navy",
        divisionId: G.g34,
        roleKey: "coach",
        position: "assistant",
        version: 1,
      },
    ],
  }),
];
const world = () => {
  const w = seasonsWorld({
    org1: [season(), fall26()],
    org2: [coltsSeason()],
    chargersOver: { permissions: ["season_setup.read", "staff.read", "staff.manage"] as never },
  });
  return {
    ...w,
    roles: [ADMIN, COACH],
    admin: {
      ...(w.admin as NonNullable<typeof w.admin>),
      staff: { [ORG1]: { people: people(), invites: [] } },
    },
  };
};
// 007: Remove from staff is the person route (the membership route is now Remove as).
const removePath = `/v1/admin/orgs/${ORG1}/people/${KENDRA}/remove-from-staff`;

/** The route params a recorded href stands for (the path ids are in the href, the rest in its query). */
function teamParams(href: string): Record<string, string> {
  const m = href.match(/seasons\/([^/]+)\/divisions\/([^/]+)\/teams\/([^/?]+)/);
  return {
    orgId: ORG1,
    seasonId: m?.[1] ?? "",
    divisionId: m?.[2] ?? "",
    teamId: m?.[3] ?? "",
    ...queryParams(href),
  };
}
const calls = (r: RenderedApp) => [...r.router.calls];

async function fillPerson(r: RenderedApp) {
  await fill(r, "staff-invite-name", "Ashley Moore");
  await press(r, "admin-invite-kind-phone");
  await fill(r, "admin-invite-contact", "(210) 555-0142");
  await press(r, "staff-invite-position-assistant");
}

describe("[006 fix 1a] Invite a new coach from the picker returns to the opener that is in the stack", () => {
  it("Staff page, By team: the whole path ends on [Staff page], with no team page opened", async () => {
    let stack = [STAFF];

    const staff = await renderApp(<StaffPage />, { api: newApi(world()), params: { orgId: ORG1 } });
    await press(staff, "staff-view-by-team");
    const add = staff.view.getAllByTestId("staff-team-add")[0];
    if (!add) throw new Error("no Add a coach button");
    await userEvent.press(add);
    await staff.settle();
    stack = applyNav(stack, calls(staff));
    const pickerHref = staff.router.lastHref() ?? "";
    expect(pickerHref).toContain("/add-staff");
    expect(stack).toEqual([STAFF, pickerHref]);

    const picker = await renderApp(<AddStaff />, {
      api: newApi(world()),
      params: teamParams(pickerHref),
    });
    await press(picker, "staff-picker-invite-new");
    stack = applyNav(stack, calls(picker));
    const step2Href = picker.router.lastHref() ?? "";
    expect(stack).toEqual([STAFF, pickerHref, step2Href]);

    const step2 = await renderApp(<InviteStep2 />, {
      api: newApi(world()),
      params: { orgId: ORG1, roleKey: "coach", ...queryParams(step2Href) },
    });
    await fillPerson(step2);
    await press(step2, "staff-invite-submit");
    stack = applyNav(stack, calls(step2));
    expect(stack).toEqual([STAFF]);
  });

  it("Team page: the path ends on [division, team page]", async () => {
    let stack = [DIVISION, teamPage(TID(7), G.k2)];
    const team = await renderApp(<TeamPage />, {
      api: newApi(world()),
      params: teamParams(teamPage(TID(7), G.k2)),
    });
    await press(team, "team-staff-add");
    stack = applyNav(stack, calls(team));
    const pickerHref = team.router.lastHref() ?? "";

    const picker = await renderApp(<AddStaff />, {
      api: newApi(world()),
      params: teamParams(pickerHref),
    });
    await press(picker, "staff-picker-invite-new");
    stack = applyNav(stack, calls(picker));
    const step2Href = picker.router.lastHref() ?? "";

    const step2 = await renderApp(<InviteStep2 />, {
      api: newApi(world()),
      params: { orgId: ORG1, roleKey: "coach", ...queryParams(step2Href) },
    });
    await fillPerson(step2);
    await press(step2, "staff-invite-submit");
    stack = applyNav(stack, calls(step2));
    expect(stack).toEqual([DIVISION, teamPage(TID(7), G.k2)]);
  });

  it("Cancel (nothing typed) from the Staff page's By team path also ends on [Staff page]", async () => {
    const pickerHref = `${teamPage(TID(7), G.k2)}/add-staff?roleKey=coach&origin=staff`;
    const step2Href = `${STAFF}/invite/coach?seasonId=${SID.fall27}&teamId=${TID(7)}&origin=staff`;
    const step2 = await renderApp(<InviteStep2 />, {
      api: newApi(world()),
      params: { orgId: ORG1, roleKey: "coach", ...queryParams(step2Href) },
    });
    await press(step2, "staff-invite-cancel");
    expect(applyNav([STAFF, pickerHref, step2Href], calls(step2))).toEqual([STAFF]);
  });
});

describe("[006 fix 1b] Remove from staff returns to the opener that is in the stack", () => {
  const person = (params: Record<string, string>) =>
    renderApp(<StaffMemberPage />, {
      api: newApi(world()),
      params: { orgId: ORG1, adultId: KENDRA, ...params },
    });

  it("opened from the Staff page: [Staff page]", async () => {
    const memberHref = `${STAFF}/${KENDRA}?origin=staff`;
    const r = await person({ origin: "staff" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(applyNav([STAFF, memberHref], calls(r))).toEqual([STAFF]);
  });

  it("opened from a team page's sheet (Staff page not in the stack): back on that team page", async () => {
    // The team page opened from a division page; "See all of Kendra's teams" pushed the member page.
    const team = await renderApp(<TeamPage />, {
      api: newApi(world()),
      params: teamParams(teamPage(TID(1), G.g34)),
    });
    const row = team.view.getAllByTestId("team-staff-row")[0];
    if (!row) throw new Error("no coach row");
    await userEvent.press(row);
    await press(team, "staff-sheet-see-all");
    const memberHref = team.router.lastHref() ?? "";
    let stack = applyNav([DIVISION, teamPage(TID(1), G.g34)], calls(team));
    expect(stack).toEqual([DIVISION, teamPage(TID(1), G.g34), memberHref]);

    const r = await person(queryParams(memberHref));
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    stack = applyNav(stack, calls(r));
    expect(stack).toEqual([DIVISION, teamPage(TID(1), G.g34)]);
  });

  it("the 410 (already gone) path does the same", async () => {
    const api = newApi(world());
    const r = await renderApp(<StaffMemberPage />, {
      api,
      params: { orgId: ORG1, adultId: KENDRA, origin: "team", teamId: TID(1) },
    });
    api.fail("POST", removePath, { status: 410, code: "gone" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    const t = teamPage(TID(1), G.g34);
    expect(
      applyNav([DIVISION, t, `${STAFF}/${KENDRA}?origin=team&teamId=${TID(1)}`], calls(r)),
    ).toEqual([DIVISION, t]);
  });

  it("the old behaviour would have been wrong: dismissTo a page that is not in the stack replaces the current screen", () => {
    const t = teamPage(TID(1), G.g34);
    expect(
      applyNav([DIVISION, t, `${STAFF}/${KENDRA}`], [{ method: "dismissTo", href: STAFF }]),
    ).toEqual([DIVISION, t, STAFF]);
  });
});
