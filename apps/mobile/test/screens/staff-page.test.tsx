/**
 * T012 [US4] [US2] Staff page (`@/app/(tabs)/admin/[orgId]/staff/index`, params `{ orgId }`).
 * US4-1..4 (By role: Coaches section, each person once with positions and teams, "also an admin", "invite pending";
 * the "Teams without a coach" card; By team: every active team with its coaches or "No coach" + Add a coach; person
 * row -> staff member page; invite row -> 002's pending-invite sheet), FR-013 (Invite staff only with `staff.manage`),
 * FR-015 (season choice, "No seasons yet"), FR-003 (sections come from role definitions, not role keys), FR-023
 * (heading focus, return focus, accessibility), SC-008.
 * Ids (plan Appendix A): staff-heading, staff-season-choice, staff-season-option, staff-view-by-role,
 * staff-view-by-team, staff-invite, staff-notice, staff-error, staff-section, staff-person-row, staff-invite-row,
 * staff-gaps-card, staff-gap-row, staff-gaps-none, staff-division-heading, staff-team-row, staff-team-add,
 * staff-no-seasons, org-invite-sheet.
 *
 * Example staff (spec "User Scenarios"): Luis Ortega (head, 3rd-4th Navy), Kendra Price (assistant, 3rd-4th Navy),
 * Ray Dawson (head, 3rd-4th Gold and 5th Navy), Marcus Reyes (admin and head of 6th Navy), Ashley Moore (pending
 * invite, head of 3rd-4th White). Uncoached: K-2nd Navy, K-2nd Gold, 5th Gold.
 *
 * NEEDS T040 (T-MOB-1), nothing here edits it:
 *  - `test/staff-support.ts` builders (all take Partial overrides of the contract type and return the contract type;
 *    defaults: role = pluralLabel `${label}s`, description "", needsMfa false, scope "team", invitable true, isAdmin
 *    false, positions null, sortOrder 10, retired false, permissions []; staffPerson = isMe false, memberships [],
 *    assignments []; teamStaffEntry = kind "member", version 1, isMe false, updatedBy null):
 *      role(), staffPerson(), teamStaffEntry()
 *  - world: `FakeWorld.roles: RoleDefinition[]` answers GET /v1/roles; `AdminWorld.staff: Record<orgId, { people:
 *    StaffPerson[]; invites: StaffInviteRow[] }>` answers GET .../staff?seasonId= (seasons from `AdminWorld.seasons`, the
 *    season by `pickStaffSeason`, or the query's) and `can.invite` = the org's `permissions` include "staff.manage".
 *  - `teamCan()` in fake-api/seasons.ts returns `addStaff: true` for an open team (the shim says false).
 *  - `postStaffNotice(orgId, message)` in `@/features/staff/staffNotice`.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, StaffInviteRow, StaffPerson, TeamStaffEntry } from "@sm/contracts";
import { act, userEvent } from "@testing-library/react-native";
import StaffPage from "@/app/(tabs)/admin/[orgId]/staff/index";
import { postStaffNotice } from "@/features/staff/staffNotice";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  coltsSeason,
  fall26,
  fall27,
  G,
  ORG1,
  rowText,
  SEASONS,
  SID,
  seasonsWorld,
  TID,
  team,
} from "../seasons-support";
import { queryParams } from "../stack-sim";
import { role, staffPerson, teamStaffEntry } from "../staff-support";

/* ---- local fixtures ---- */

const AT = "2027-08-01T15:04:05.000Z";
const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const LUIS = AD(10);
const KENDRA = AD(11);
const RAY = AD(12);
const MARCUS = AD(13);
const ALL_PERMS = [
  "season_setup.read",
  "season_setup.manage",
  "staff.read",
  "staff.manage",
  "activity.read",
  "admin_mfa.manage",
] as const;

const ADMIN = role({
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  description: "Everything: seasons, teams, people and settings. Needs the Face ID step.",
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: true,
  positions: null,
  sortOrder: 10,
  retired: false,
  permissions: [...ALL_PERMS],
});
const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description:
    "Sees only the teams they coach, each player's name, grade and age, and the team's schedule. Head coaches also set practices. Play counts come later.",
  needsMfa: false,
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  retired: false,
  permissions: ["own_teams.read"],
});

const member = (
  n: number,
  adultId: string,
  firstName: string,
  lastName: string,
  position: "head" | "assistant",
): TeamStaffEntry =>
  teamStaffEntry({
    kind: "member",
    assignmentId: ASSIGN(n),
    adultId,
    firstName,
    lastName,
    roleKey: "coach",
    position,
    version: 1,
    updatedAt: AT,
    updatedBy: null,
    isMe: false,
  });
const ASHLEY_INVITE: StaffInviteRow = {
  inviteId: "ad000000-0000-4000-8000-0000000000a5",
  inviteeName: "Ashley Moore",
  status: "pending",
  expiresAt: "2027-08-17T10:00:00.000Z",
  inviterName: "Dana Whitfield",
  roleKey: "coach",
  team: { id: TID(3), name: "3rd–4th White", seasonId: SID.fall27 },
  position: "head",
};
const assignment = (
  n: number,
  teamId: string,
  teamName: string,
  divisionId: string,
  position: "head" | "assistant",
) => ({
  assignmentId: ASSIGN(n),
  teamId,
  teamName,
  divisionId,
  roleKey: "coach",
  position,
  version: 1,
});
const PEOPLE: StaffPerson[] = [
  staffPerson({
    adultId: MARCUS,
    firstName: "Marcus",
    lastName: "Reyes",
    isMe: false,
    memberships: [
      { membershipId: "ab000000-0000-4000-8000-0000000000d1", roleKey: "org_admin" },
      { membershipId: "ab000000-0000-4000-8000-0000000000d2", roleKey: "coach" },
    ],
    assignments: [assignment(6, TID(6), "6th Navy", G.g6, "head")],
  }),
  staffPerson({
    adultId: KENDRA,
    firstName: "Kendra",
    lastName: "Price",
    memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c2", roleKey: "coach" }],
    assignments: [assignment(2, TID(1), "3rd–4th Navy", G.g34, "assistant")],
  }),
  staffPerson({
    adultId: LUIS,
    firstName: "Luis",
    lastName: "Ortega",
    memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c1", roleKey: "coach" }],
    assignments: [assignment(1, TID(1), "3rd–4th Navy", G.g34, "head")],
  }),
  staffPerson({
    adultId: RAY,
    firstName: "Ray",
    lastName: "Dawson",
    memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c3", roleKey: "coach" }],
    assignments: [
      assignment(3, TID(2), "3rd–4th Gold", G.g34, "head"),
      assignment(4, TID(4), "5th Navy", G.g5, "head"),
    ],
  }),
];
/** A coach whose last assignment ended: stays on staff (Edge "Coach without a team"). */
const NO_TEAM = staffPerson({
  adultId: AD(14),
  firstName: "Noor",
  lastName: "Haddad",
  memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c4", roleKey: "coach" }],
  assignments: [],
});

/** Fall 2027 with the example staff on its teams; K-2nd Navy and Gold and 5th Gold have no coach. */
const staffedSeason = (): SeasonDetail =>
  fall27({
    k2: [
      team({ id: TID(7), name: "K–2nd Navy", divisionId: G.k2, staff: [] }),
      team({ id: TID(8), name: "K–2nd Gold", divisionId: G.k2, staff: [] }),
    ],
    g34: [
      team({
        id: TID(1),
        name: "3rd–4th Navy",
        divisionId: G.g34,
        staff: [
          member(1, LUIS, "Luis", "Ortega", "head"),
          member(2, KENDRA, "Kendra", "Price", "assistant"),
        ],
      }),
      team({
        id: TID(2),
        name: "3rd–4th Gold",
        divisionId: G.g34,
        staff: [member(3, RAY, "Ray", "Dawson", "head")],
      }),
      team({
        id: TID(3),
        name: "3rd–4th White",
        divisionId: G.g34,
        staff: [
          teamStaffEntry({
            kind: "invite",
            inviteId: ASHLEY_INVITE.inviteId,
            inviteeName: "Ashley Moore",
            roleKey: "coach",
            position: "head",
            status: "pending",
            expiresAt: ASHLEY_INVITE.expiresAt,
          }),
        ],
      }),
    ],
    g5: [
      team({
        id: TID(4),
        name: "5th Navy",
        divisionId: G.g5,
        staff: [member(4, RAY, "Ray", "Dawson", "head")],
      }),
      team({ id: TID(5), name: "5th Gold", divisionId: G.g5, staff: [] }),
    ],
    g6: [
      team({
        id: TID(6),
        name: "6th Navy",
        divisionId: G.g6,
        staff: [member(6, MARCUS, "Marcus", "Reyes", "head")],
      }),
    ],
  });
const fall28 = (): SeasonDetail => SEASONS.fall28();

interface WorldOptions {
  seasons?: SeasonDetail[];
  people?: StaffPerson[];
  invites?: StaffInviteRow[];
  permissions?: readonly string[];
}
function world(o: WorldOptions = {}) {
  const w = seasonsWorld({
    org1: o.seasons ?? [staffedSeason(), fall28(), fall26()],
    org2: [coltsSeason()],
    chargersOver: { permissions: [...(o.permissions ?? ALL_PERMS)] as never },
  });
  return {
    ...w,
    roles: [ADMIN, COACH],
    admin: {
      ...(w.admin as NonNullable<typeof w.admin>),
      staff: { [ORG1]: { people: o.people ?? [...PEOPLE], invites: o.invites ?? [ASHLEY_INVITE] } },
    },
  };
}
const open = (api = newApi(world()), extra: Record<string, unknown> = {}) =>
  renderApp(<StaffPage />, { api, params: { orgId: ORG1 }, ...extra });

const rows = (r: RenderedApp, id: string) => r.view.queryAllByTestId(id);
const texts = (r: RenderedApp, id: string) => rows(r, id).map((n) => textOf(n).trim());
const pressRowMatching = async (r: RenderedApp, id: string, label: RegExp) => {
  const hit = r.view.getAllByTestId(id).find((n) => label.test(rowText(n as never)));
  if (!hit) throw new Error(`No ${id} matching ${label}`);
  await userEvent.press(hit);
  await r.settle();
};

describe("[US4-2] By role", () => {
  it("[FR-023] focuses the Staff heading; starts on By role", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-heading");
    expect(textOf(r.byTestId("staff-heading"))).toBe("Staff");
    expect(r.byTestId("staff-view-by-role").props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(r.byTestId("staff-view-by-team").props.accessibilityState).toMatchObject({
      checked: false,
    });
  });

  it("[FR-003] one section per non-admin role, headed by the role's plural label from its definition", async () => {
    const r = await open();
    expect(texts(r, "staff-section").length).toBe(1);
    expect(allText(r)).toContain("Coaches");
    // A role definition added later shows up with its own label and no app change (SC-005).
    const tm = role({
      key: "team_manager",
      label: "Team manager",
      pluralLabel: "Team managers",
      scope: "team",
      invitable: true,
      isAdmin: false,
      positions: null,
      sortOrder: 30,
      retired: false,
      permissions: ["own_teams.read"],
    });
    const w = world();
    const r2 = await open(newApi({ ...w, roles: [ADMIN, COACH, tm] }));
    expect(allText(r2)).toContain("Team managers");
  });

  it("[US4-2] lists each person once with positions and teams; admins who coach say 'also an admin'", async () => {
    const r = await open();
    const people = texts(r, "staff-person-row");
    expect(people).toHaveLength(4); // Luis, Kendra, Ray (once, though on two teams), Marcus
    const ray = people.find((t) => t.includes("Ray Dawson")) ?? "";
    expect(ray).toContain("Head coach, 3rd–4th Gold and 5th Navy");
    expect(people.find((t) => t.includes("Kendra Price"))).toContain("Assistant, 3rd–4th Navy");
    expect(people.find((t) => t.includes("Luis Ortega"))).toContain("Head coach, 3rd–4th Navy");
    const marcus = people.find((t) => t.includes("Marcus Reyes")) ?? "";
    expect(marcus).toContain("Head coach, 6th Navy");
    expect(marcus).toContain("also an admin");
    expect(people.filter((t) => /also an admin/.test(t))).toHaveLength(1);
  });

  it("[US4-2] a coach with no team shows 'Coach · no team this season'", async () => {
    const r = await open(newApi(world({ people: [...PEOPLE, NO_TEAM] })));
    const noor = texts(r, "staff-person-row").find((t) => t.includes("Noor Haddad")) ?? "";
    expect(noor).toContain("Coach · no team this season");
  });

  it("[US4-2] a pending invite is marked 'invite pending' with its team and position", async () => {
    const r = await open();
    const invite = texts(r, "staff-invite-row");
    expect(invite).toHaveLength(1);
    expect(invite[0]).toContain("Ashley Moore");
    expect(invite[0]).toMatch(/invite pending/i); // 014: shown as the "Invite pending" status label
    expect(invite[0]).toContain("3rd–4th White");
    expect(invite[0]).toMatch(/head coach/i);
  });

  it("[US4-2] 'Teams without a coach' lists the active teams with no coach and no pending coach invite", async () => {
    const r = await open();
    expect(allText(r)).toContain("Teams without a coach");
    // 3rd-4th White has only a pending invite, so it is NOT a gap (spec US4-2); the obvious alternative
    // (count members only) would list it, giving 4 rows.
    expect(texts(r, "staff-gap-row").sort()).toEqual(["5th Gold", "K–2nd Gold", "K–2nd Navy"]);
    expect(r.queryByTestId("staff-gaps-none")).toBeNull();
  });

  it("[US4-2] with every team covered the card says 'Every team has a coach.'", async () => {
    const covered = fall27({
      k2: [],
      g34: [
        team({
          id: TID(1),
          name: "3rd–4th Navy",
          divisionId: G.g34,
          staff: [member(1, LUIS, "Luis", "Ortega", "head")],
        }),
      ],
      g5: [],
      g6: [],
      u7: [],
    });
    const r = await open(
      newApi(world({ seasons: [covered], people: [PEOPLE[2] as StaffPerson], invites: [] })),
    );
    expect(textOf(r.byTestId("staff-gaps-none"))).toBe("Every team has a coach.");
    expect(rows(r, "staff-gap-row")).toHaveLength(0);
  });
});

describe("[US4-3] By team", () => {
  it("lists each division's active teams with their coaches, or 'No coach' with Add a coach", async () => {
    const r = await open();
    await press(r, "staff-view-by-team");
    expect(r.byTestId("staff-view-by-team").props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(texts(r, "staff-division-heading")).toContain("K–2nd");
    const teams = texts(r, "staff-team-row");
    expect(teams.find((t) => t.includes("K–2nd Navy"))).toContain("No coach");
    expect(teams.find((t) => t.includes("3rd–4th Navy"))).toContain("Luis Ortega");
    expect(teams.find((t) => t.includes("3rd–4th Navy"))).toContain("Kendra Price");
    expect(teams.find((t) => t.includes("5th Gold"))).toContain("No coach");
    // One Add a coach per team without a coach: K-2nd Navy, K-2nd Gold, 5th Gold.
    expect(rows(r, "staff-team-add")).toHaveLength(3);
  });

  it("Add a coach opens that team's picker for the coach role", async () => {
    const r = await open();
    await press(r, "staff-view-by-team");
    const add = r.view.getAllByTestId("staff-team-add")[0];
    if (!add) throw new Error("no Add a coach");
    await userEvent.press(add);
    expect(r.router.lastHref()).toMatch(/\/teams\/[^/]+\/add-staff\?.*roleKey=coach/);
  });
});

describe("[US4-4] taps", () => {
  it("a person row opens that person's staff page", async () => {
    const r = await open();
    await pressRowMatching(r, "staff-person-row", /Ray Dawson/);
    expect(r.router.lastHref()).toContain(`/(tabs)/admin/${ORG1}/staff/${RAY}`);
  });

  it("a pending invite row opens 002's invite sheet with Share again and Revoke", async () => {
    const r = await open();
    await press(r, "staff-invite-row");
    expect(r.queryByTestId("org-invite-sheet")).not.toBeNull();
    expect(r.queryByTestId("org-invite-share-again")).not.toBeNull();
    expect(r.queryByTestId("org-invite-revoke")).not.toBeNull();
    expect(r.queryByTestId("org-invite-team-line")).not.toBeNull();
  });
});

describe("[FR-015] season", () => {
  it("defaults to the season whose dates include today and offers every non-archived season", async () => {
    const r = await open();
    expect(textOf(r.byTestId("staff-season-choice"))).toContain("Season: Fall 2027");
    await press(r, "staff-season-choice");
    const names = texts(r, "staff-season-option");
    expect(names).toContain("Fall 2027");
    expect(names).toContain("Fall 2028");
    expect(names.join("|")).not.toContain("Fall 2026"); // archived
  });

  it("choosing another season refetches the page with that season", async () => {
    const api = newApi(world());
    const r = await open(api);
    await press(r, "staff-season-choice");
    await pressRowMatching(r, "staff-season-option", /Fall 2028/);
    expect(
      api.callsTo("GET", /\/v1\/admin\/orgs\/[^/]+\/staff\?seasonId=/).map((c) => c.path),
    ).toContainEqual(expect.stringContaining(SID.fall28));
    expect(textOf(r.byTestId("staff-season-choice"))).toContain("Fall 2028");
  });

  it("with no season it says 'No seasons yet' and shows no Teams sections", async () => {
    const r = await open(newApi(world({ seasons: [] })));
    expect(textOf(r.byTestId("staff-no-seasons"))).toBe("No seasons yet");
    expect(r.queryByTestId("staff-gaps-card")).toBeNull();
    expect(r.queryByTestId("staff-view-by-team")).toBeNull();
  });
});

describe("[FR-013] permissions", () => {
  it("shows Invite staff to someone who can manage staff, and opens step 1", async () => {
    const r = await open();
    expect(textOf(r.byTestId("staff-invite"))).toContain("Invite staff");
    await press(r, "staff-invite");
    expect(r.router.lastHref()?.split("?")[0]).toBe(`/(tabs)/admin/${ORG1}/staff/invite`);
  });

  it("[US1-1, blocker 18] Invite staff carries the season the page shows, so step 2 lists its teams", async () => {
    const r = await open();
    expect(textOf(r.byTestId("staff-season-choice"))).toContain("Fall 2027");
    await press(r, "staff-invite");
    expect(queryParams(r.router.lastHref() ?? "").seasonId).toBe(SID.fall27);
  });

  it("[FR-003] hides Invite staff without staff.manage (a read-only staff viewer)", async () => {
    const r = await open(newApi(world({ permissions: ["season_setup.read", "staff.read"] })));
    expect(r.queryByTestId("staff-invite")).toBeNull();
    expect(r.queryByTestId("staff-heading")).not.toBeNull();
  });
});

describe("[nav] focus and notices", () => {
  it("opening focuses the heading and nothing else", async () => {
    const r = await open();
    expect(r.focus.history()).toEqual(["staff-heading"]);
  });

  it("back from a person row focuses that row; back from Invite staff focuses Invite staff", async () => {
    const r = await open();
    await pressRowMatching(r, "staff-person-row", /Luis Ortega/);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("staff-person-row");
    await press(r, "staff-invite");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("staff-invite");
  });

  it("shows a posted notice ('Removed Ray Dawson from staff.') as a polite live region", async () => {
    const r = await open();
    await act(async () => {
      postStaffNotice(ORG1, "Removed Ray Dawson from staff.");
    });
    expect(textOf(r.byTestId("staff-notice"))).toBe("Removed Ray Dawson from staff.");
    expect(r.byTestId("staff-notice").props.accessibilityLiveRegion).toBe("polite");
  });

  it("[SC-004] shows nothing of the other org (the Colts)", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("Colts");
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "staff page, By role", (v) => open(newApi(world()), v));
itIsAccessibleLargest("[FR-023] [SC-008]", "staff page, no seasons", (v) =>
  open(newApi(world({ seasons: [] })), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "staff page, By team", async (v) => {
  const r = await open(newApi(world()), v);
  await press(r, "staff-view-by-team");
  return r;
});
