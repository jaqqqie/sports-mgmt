/**
 * T012 [US2] Staff member page (`@/app/(tabs)/admin/[orgId]/staff/[adultId]`, params `{ orgId, adultId }`).
 * US2-5 (name, roles "Coach" / "Admin · Coach", teams by non-archived season with head or assistant, Remove from staff
 * unless that would remove an admin), US2-6 + SI-20 (the confirmation names the person and the teams, the request,
 * `dismissTo` the Staff page, "Removed Ray Dawson from staff."), FR-017, FR-022 (409 refreshes the list), Edge "An admin
 * coaches" (Marcus: only his coach membership is ended), FR-023 (focus on the name heading), SC-008.
 * Ids (plan Appendix A): staff-member-name, staff-member-roles, staff-member-season, staff-member-team-row,
 * staff-member-remove, staff-member-remove-dialog / -confirm / -cancel, staff-member-error.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(), staffPerson(); `FakeWorld.roles`; `AdminWorld.staff`
 * (the fake answers GET .../people/{adultId} from `people` + `AdminWorld.seasons` with `can.removeFromStaff` = holds
 * staff.manage and has a non-admin membership; POST .../memberships/{id}/remove-from-staff answers 204, removes that
 * membership's assignments and, when the person has no other membership, the person).
 */
import { describe, expect, it } from "@jest/globals";
import type { StaffPerson } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import StaffMemberPage from "@/app/(tabs)/admin/[orgId]/staff/[adultId]";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { AID } from "../admin-fixtures";
import { renderApp } from "../render";
import { coltsSeason, fall26, fall27, G, ORG1, seasonsWorld, TID, team } from "../seasons-support";
import { role, staffPerson } from "../staff-support";

const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const RAY = AD(12);
const MARCUS = AD(13);
const MEM_RAY = "ab000000-0000-4000-8000-0000000000c3";
const MEM_MARCUS_ADMIN = "ab000000-0000-4000-8000-0000000000d1";
const MEM_MARCUS_COACH = "ab000000-0000-4000-8000-0000000000d2";
const STAFF_HREF = `/(tabs)/admin/${ORG1}/staff`;

const ADMIN = role({
  key: "org_admin",
  label: "Admin",
  pluralLabel: "Admins",
  description: "Everything.",
  needsMfa: true,
  scope: "org",
  invitable: true,
  isAdmin: true,
  positions: null,
  sortOrder: 10,
  retired: false,
  permissions: [
    "season_setup.read",
    "season_setup.manage",
    "staff.read",
    "staff.manage",
    "activity.read",
  ],
});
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
const asg = (n: number, teamId: string, teamName: string, divisionId: string) => ({
  assignmentId: ASSIGN(n),
  teamId,
  teamName,
  divisionId,
  roleKey: "coach",
  position: "head" as const,
  version: 1,
});
const people = (): StaffPerson[] => [
  staffPerson({
    adultId: RAY,
    firstName: "Ray",
    lastName: "Dawson",
    memberships: [{ membershipId: MEM_RAY, roleKey: "coach" }],
    assignments: [asg(3, TID(2), "3rd–4th Gold", G.g34), asg(4, TID(4), "5th Navy", G.g5)],
  }),
  // Admin first, coach second: the obvious "first membership" would end the ADMIN role (Edge "An admin coaches").
  staffPerson({
    adultId: MARCUS,
    firstName: "Marcus",
    lastName: "Reyes",
    memberships: [
      { membershipId: MEM_MARCUS_ADMIN, roleKey: "org_admin" },
      { membershipId: MEM_MARCUS_COACH, roleKey: "coach" },
    ],
    assignments: [asg(6, TID(6), "6th Navy", G.g6)],
  }),
  staffPerson({
    adultId: AID.hal,
    firstName: "Hal",
    lastName: "Okafor",
    memberships: [{ membershipId: AID.mHal, roleKey: "org_admin" }],
    assignments: [],
  }),
  staffPerson({
    adultId: AD(14),
    firstName: "Noor",
    lastName: "Haddad",
    memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000c4", roleKey: "coach" }],
    assignments: [],
  }),
];
const season = () =>
  fall27({
    g34: [team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34, staff: [] })],
    g5: [team({ id: TID(4), name: "5th Navy", divisionId: G.g5, staff: [] })],
    g6: [team({ id: TID(6), name: "6th Navy", divisionId: G.g6, staff: [] })],
  });
function world(
  permissions: readonly string[] = ["season_setup.read", "staff.read", "staff.manage"],
) {
  const w = seasonsWorld({
    org1: [season(), fall26()],
    org2: [coltsSeason()],
    chargersOver: { permissions: [...permissions] as never },
  });
  return {
    ...w,
    roles: [ADMIN, COACH],
    admin: {
      ...(w.admin as NonNullable<typeof w.admin>),
      staff: { [ORG1]: { people: people(), invites: [] } },
    },
  };
}
const open = (adultId = RAY, api = newApi(world()), extra: Record<string, unknown> = {}) =>
  renderApp(<StaffMemberPage />, { api, params: { orgId: ORG1, adultId }, ...extra });
// 007: Remove from staff is the person route (the membership route is now Remove as).
const removePath = (adultId: string) =>
  `/v1/admin/orgs/${ORG1}/people/${adultId}/remove-from-staff`;
const dismissTos = (r: RenderedApp) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

describe("[US2-5] what the page shows", () => {
  it("[FR-023] focuses the person's name heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-member-name");
    expect(textOf(r.byTestId("staff-member-name"))).toBe("Ray Dawson");
  });

  it("shows the roles in this org, by the role definitions' labels: 'Coach' and 'Admin · Coach'", async () => {
    expect(textOf((await open()).byTestId("staff-member-roles"))).toBe("Coach");
    expect(textOf((await open(MARCUS)).byTestId("staff-member-roles"))).toBe("Admin · Coach");
  });

  it("lists the teams under their season, each with head or assistant", async () => {
    const r = await open();
    expect(textOf(r.byTestId("staff-member-season"))).toContain("Fall 2027");
    const rows = r.view.queryAllByTestId("staff-member-team-row").map((n) => textOf(n));
    expect(rows.find((t) => t.includes("3rd–4th Gold"))).toContain("Head coach");
    expect(rows.find((t) => t.includes("5th Navy"))).toContain("Head coach");
    expect(allText(r)).not.toContain("Fall 2026"); // archived seasons are not listed
  });

  it("a team row opens that team's page", async () => {
    const r = await open();
    const row = r.view
      .getAllByTestId("staff-member-team-row")
      .find((n) => /5th Navy/.test(textOf(n)));
    if (!row) throw new Error("no 5th Navy row");
    await userEvent.press(row);
    expect(r.router.lastHref()).toContain(`/divisions/${G.g5}/teams/${TID(4)}`);
  });

  it("an admin-only person shows no Remove from staff (002's Remove admin governs admins)", async () => {
    const r = await open(AID.hal);
    expect(r.queryByTestId("staff-member-remove")).toBeNull();
  });

  it("[FR-003] hides Remove from staff without staff.manage", async () => {
    const r = await open(RAY, newApi(world(["season_setup.read", "staff.read"])));
    expect(r.queryByTestId("staff-member-remove")).toBeNull();
  });

  it("[SC-004] a person of another org is gone, and nothing of the Colts shows", async () => {
    const r = await open(AD(99));
    expect(r.queryByTestId("staff-member-remove")).toBeNull();
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
  });
});

describe("[US2-6] Remove from staff", () => {
  it("asks 'Remove Ray Dawson from staff?' and names the teams he comes off (SI-20: the name, not a pronoun)", async () => {
    const r = await open();
    await press(r, "staff-member-remove");
    expect(r.queryByTestId("staff-member-remove-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Remove Ray Dawson from staff?");
    expect(allText(r)).toContain("Ray Dawson comes off 3rd–4th Gold and 5th Navy.");
    expect(r.api.callsTo("POST", removePath(RAY))).toHaveLength(0);
  });

  it("Cancel closes the dialog and sends nothing", async () => {
    const r = await open();
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-cancel");
    expect(r.queryByTestId("staff-member-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
  });

  it("a coach with no teams reads '<name> isn't on a team right now.'", async () => {
    const r = await open(AD(14));
    await press(r, "staff-member-remove");
    expect(allText(r)).toContain("Noor Haddad isn't on a team right now.");
  });

  it("Remove sends the teams the dialog named (expectedAssignmentIds), then dismissTo the Staff page and announces it", async () => {
    const r = await open();
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    const body = r.api.callsTo("POST", removePath(RAY))[0]?.body as {
      expectedAssignmentIds: string[];
      expectedMembershipIds: string[];
    };
    expect([...body.expectedAssignmentIds].sort()).toEqual([ASSIGN(3), ASSIGN(4)]);
    expect(body.expectedMembershipIds).toEqual([MEM_RAY]);
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
    expect(r.announcements).toContain("Removed Ray Dawson from staff.");
  });

  it("[Edge] an admin who coaches: only the coach membership is removed, never the admin one", async () => {
    const r = await open(MARCUS);
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    const calls = r.api.callsTo("POST", removePath(MARCUS));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ expectedMembershipIds: [MEM_MARCUS_COACH] });
    expect(JSON.stringify(calls[0]?.body)).not.toContain(MEM_MARCUS_ADMIN);
  });

  it("[FR-022] 409 edit_conflict (his teams changed meanwhile) refetches the person and reopens the dialog with the new list", async () => {
    const w = world();
    const api = newApi(w);
    const r = await open(RAY, api);
    await press(r, "staff-member-remove");
    // Another admin takes him off 5th Navy before he is removed.
    const ray = w.admin.staff[ORG1]?.people.find((p) => p.adultId === RAY);
    if (ray) ray.assignments = ray.assignments.filter((a) => a.teamId !== TID(4));
    api.fail("POST", removePath(RAY), { status: 409, code: "edit_conflict" });
    const reads = api.callsTo("GET", /\/people\//).length;
    await press(r, "staff-member-remove-confirm");
    expect(api.callsTo("GET", /\/people\//).length).toBeGreaterThan(reads);
    expect(r.queryByTestId("staff-member-remove-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Ray Dawson comes off 3rd–4th Gold.");
    expect(dismissTos(r)).toEqual([]);
  });

  it("410: 'Ray Dawson is no longer on staff.' and back to the Staff page", async () => {
    const api = newApi(world());
    const r = await open(RAY, api);
    api.fail("POST", removePath(RAY), { status: 410, code: "gone" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(r.announcements).toContain("Ray Dawson is no longer on staff.");
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
  });

  it("a failed request shows staff-member-error and stays", async () => {
    const api = newApi(world());
    const r = await open(RAY, api);
    api.fail("POST", removePath(RAY), { status: 500, code: "internal" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(r.queryByTestId("staff-member-error")).not.toBeNull();
    expect(dismissTos(r)).toEqual([]);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "staff member page", (v) =>
  open(RAY, newApi(world()), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "staff member page of an admin who coaches", (v) =>
  open(MARCUS, newApi(world()), v),
);
itIsAccessibleLargest(
  "[FR-023] [SC-008]",
  "staff member page with the Remove dialog open",
  async (v) => {
    const r = await open(RAY, newApi(world()), v);
    await press(r, "staff-member-remove");
    return r;
  },
);
