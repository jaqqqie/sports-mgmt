/**
 * T012 [US2] Add a coach picker
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-staff`, params
 * `{ orgId, seasonId, divisionId, teamId, roleKey }`).
 * US2-1 (the org's active staff by name, admins included, each with what they coach this season; "Invite a new coach" at
 * the top; people already on this team are shown but can't be picked), US2-2 (pick Ray, choose Head coach: assigned, back
 * to the team page, "Added Ray Dawson as head coach."), US1-4 (Head coach disabled with the reason), FR-011 / FR-012 (limit
 * errors), FR-017, FR-022 (the id made when the picker opens is reused on retry; position_taken; 410 adultId), FR-003
 * (the title comes from the role's label), navigation contract (focus the title; Invite a new coach is the first
 * control), FR-023, SC-008.
 * Ids (plan Appendix A): staff-picker-title (focus), staff-picker-invite-new, staff-picker-row (text "<name>, <caption>"),
 * staff-picker-position-head, staff-picker-position-assistant, staff-picker-position-reason, staff-picker-add,
 * staff-picker-error.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(), staffPerson(), teamStaffEntry(); `FakeWorld.roles`;
 * `AdminWorld.staff`; POST .../teams/{teamId}/staff answers the updated SeasonDetail (201, 200 on a replay of the same id)
 * and applies it to the world's `Team.staff`.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, StaffPerson, TeamStaffEntry } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import StaffPicker from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-staff";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { AID } from "../admin-fixtures";
import { renderApp } from "../render";
import {
  coltsSeason,
  fall26,
  fall27,
  G,
  ORG1,
  rowText,
  SID,
  seasonsWorld,
  TID,
  team,
  testIdOrder,
} from "../seasons-support";
import { role, staffPerson, teamStaffEntry } from "../staff-support";

const AT = "2027-08-01T15:04:05.000Z";
const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LUIS = AD(10);
const KENDRA = AD(11);
const RAY = AD(12);
const MARCUS = AD(13);
const NOOR = AD(14);
const staffPath = (teamId: string) =>
  `/v1/admin/orgs/${ORG1}/seasons/${SID.fall27}/teams/${teamId}/staff`;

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
const member = (
  n: number,
  adultId: string,
  first: string,
  last: string,
  position: "head" | "assistant",
): TeamStaffEntry =>
  teamStaffEntry({
    kind: "member",
    assignmentId: ASSIGN(n),
    adultId,
    firstName: first,
    lastName: last,
    roleKey: "coach",
    position,
    version: 1,
    updatedAt: AT,
    updatedBy: null,
    isMe: false,
  });
const asg = (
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
const mem = (n: number, roleKey: string) => ({
  membershipId: `ab000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
  roleKey,
});

const PEOPLE: StaffPerson[] = [
  staffPerson({
    adultId: MARCUS,
    firstName: "Marcus",
    lastName: "Reyes",
    memberships: [mem(61, "org_admin"), mem(62, "coach")],
    assignments: [asg(6, TID(6), "6th Navy", G.g6, "head")],
  }),
  staffPerson({
    adultId: AID.hal,
    firstName: "Hal",
    lastName: "Okafor",
    memberships: [mem(63, "org_admin")],
    assignments: [],
  }),
  staffPerson({
    adultId: KENDRA,
    firstName: "Kendra",
    lastName: "Price",
    memberships: [mem(64, "coach")],
    assignments: [asg(2, TID(1), "3rd–4th Navy", G.g34, "assistant")],
  }),
  staffPerson({
    adultId: LUIS,
    firstName: "Luis",
    lastName: "Ortega",
    memberships: [mem(65, "coach")],
    assignments: [asg(1, TID(1), "3rd–4th Navy", G.g34, "head")],
  }),
  staffPerson({
    adultId: RAY,
    firstName: "Ray",
    lastName: "Dawson",
    memberships: [mem(66, "coach")],
    assignments: [asg(3, TID(2), "3rd–4th Gold", G.g34, "head")],
  }),
  staffPerson({
    adultId: NOOR,
    firstName: "Noor",
    lastName: "Haddad",
    memberships: [mem(67, "coach")],
    assignments: [],
  }),
];
const season = (): SeasonDetail =>
  fall27({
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
    ],
    g5: [team({ id: TID(4), name: "5th Navy", divisionId: G.g5, staff: [] })],
    g6: [
      team({
        id: TID(6),
        name: "6th Navy",
        divisionId: G.g6,
        staff: [member(6, MARCUS, "Marcus", "Reyes", "head")],
      }),
    ],
  });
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
      staff: { [ORG1]: { people: PEOPLE, invites: [] } },
    },
  };
};
/** 3rd-4th Navy has a head; 5th Navy has no coach at all. */
const open = (
  teamId = TID(4),
  divisionId = G.g5,
  api = newApi(world()),
  extra: Record<string, unknown> = {},
) =>
  renderApp(<StaffPicker />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId, teamId, roleKey: "coach" },
    ...extra,
  });

const rows = (r: RenderedApp) => r.view.queryAllByTestId("staff-picker-row");
const rowFor = (r: RenderedApp, name: string) => {
  const hit = rows(r).find((n) => rowText(n as never).includes(name));
  if (!hit) throw new Error(`No picker row for ${name}`);
  return hit;
};
async function pick(r: RenderedApp, name: string) {
  await userEvent.press(rowFor(r, name));
  await r.settle();
}

describe("[US2-1] the picker", () => {
  it("[FR-023] focuses the title, built from the role's label: 'Add a coach'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-picker-title");
    expect(textOf(r.byTestId("staff-picker-title"))).toBe("Add a coach");
  });

  it("'Invite a new coach' comes first, before any person", async () => {
    const r = await open();
    const order = testIdOrder(r);
    expect(order.indexOf("staff-picker-invite-new")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("staff-picker-invite-new")).toBeLessThan(
      order.indexOf("staff-picker-row"),
    );
    expect(order.indexOf("staff-picker-title")).toBeLessThan(
      order.indexOf("staff-picker-invite-new"),
    );
  });

  it("'Invite a new coach' goes to step 2 with this team preset, skipping step 1", async () => {
    const r = await open();
    await press(r, "staff-picker-invite-new");
    const href = r.router.lastHref() ?? "";
    expect(href).toContain(`/(tabs)/admin/${ORG1}/staff/invite/coach`);
    expect(href).toContain(`teamId=${TID(4)}`);
    expect(href).toContain("origin=team");
  });

  it("lists the org's staff by first then last name, admins included, each with what they coach this season", async () => {
    const r = await open();
    const names = rows(r).map((n) => rowText(n as never));
    expect(
      names.map((t) =>
        t
          .split(",")[0]
          ?.replace(/^.*\| /, "")
          .trim(),
      ),
    ).toEqual([
      "Hal Okafor",
      "Kendra Price",
      "Luis Ortega",
      "Marcus Reyes",
      "Noor Haddad",
      "Ray Dawson",
    ]);
    expect(rowText(rowFor(r, "Ray Dawson"))).toContain("Head coach, 3rd–4th Gold");
    expect(rowText(rowFor(r, "Kendra Price"))).toContain("Assistant, 3rd–4th Navy");
    expect(rowText(rowFor(r, "Marcus Reyes"))).toContain("Head coach, 6th Navy");
    expect(rowText(rowFor(r, "Hal Okafor"))).toContain("Admin"); // an admin with no team is still pickable
    expect(rowText(rowFor(r, "Noor Haddad"))).toMatch(/no team this season/i);
  });

  it("people already on this team are shown but can't be picked: 'Already on this team'", async () => {
    const r = await open(TID(1), G.g34);
    for (const name of ["Luis Ortega", "Kendra Price"]) {
      const row = rowFor(r, name);
      expect(rowText(row as never)).toContain("Already on this team");
      expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    }
    expect(rowFor(r, "Ray Dawson").props.accessibilityState?.disabled).toBeFalsy();
    await userEvent.press(rowFor(r, "Luis Ortega"));
    await r.settle();
    expect(r.queryByTestId("staff-picker-add")).toBeNull();
  });

  it("[SC-004] shows nobody from another org", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("Colts");
  });
});

describe("[US2-2] picking and adding", () => {
  it("picking a person opens the position step with Head coach and Assistant and an Add button", async () => {
    const r = await open();
    await pick(r, "Ray Dawson");
    expect(r.queryByTestId("staff-picker-position-head")).not.toBeNull();
    expect(r.queryByTestId("staff-picker-position-assistant")).not.toBeNull();
    expect(r.queryByTestId("staff-picker-add")).not.toBeNull();
    expect(r.api.callsTo("POST", staffPath(TID(4)))).toHaveLength(0);
  });

  it("Head coach is disabled where a head is held, with the reason", async () => {
    const r = await open(TID(1), G.g34);
    await pick(r, "Ray Dawson");
    expect(r.byTestId("staff-picker-position-head").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(textOf(r.byTestId("staff-picker-position-reason"))).toBe("Luis Ortega is head coach");
  });

  it("Add sends a client id, the person, role and position; goes back and announces 'Added Ray Dawson as head coach.'", async () => {
    const r = await open();
    await pick(r, "Ray Dawson");
    await press(r, "staff-picker-position-head");
    await press(r, "staff-picker-add");
    const body = r.api.callsTo("POST", staffPath(TID(4)))[0]?.body as Record<string, unknown>;
    expect(body.id).toMatch(UUID);
    expect(body).toMatchObject({ adultId: RAY, roleKey: "coach", position: "head" });
    expect(r.router.wentBack()).toBe(true);
    expect(r.announcements).toContain("Added Ray Dawson as head coach.");
  });

  it("an admin can be picked as a coach: the assignment goes to that adult", async () => {
    const r = await open();
    await pick(r, "Hal Okafor");
    await press(r, "staff-picker-position-assistant");
    await press(r, "staff-picker-add");
    expect(r.api.callsTo("POST", staffPath(TID(4)))[0]?.body).toMatchObject({
      adultId: AID.hal,
      position: "assistant",
    });
    expect(r.announcements.some((a) => /^Added Hal Okafor as (an )?assistant\.$/.test(a))).toBe(
      true,
    );
  });
});

describe("[FR-022] retries and refusals", () => {
  it("a lost connection: Retry sends the same id", async () => {
    const api = newApi(world());
    const r = await open(TID(4), G.g5, api);
    api.fail("POST", staffPath(TID(4)), "network");
    await pick(r, "Ray Dawson");
    await press(r, "staff-picker-position-head");
    await press(r, "staff-picker-add");
    expect(r.router.wentBack()).toBe(false);
    await press(r, "staff-picker-add");
    const ids = api.callsTo("POST", staffPath(TID(4))).map((c) => (c.body as { id: string }).id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    expect(r.router.wentBack()).toBe(true);
  });

  it("409 position_taken: refetches and shows who holds it", async () => {
    const api = newApi(world());
    const r = await open(TID(4), G.g5, api);
    await pick(r, "Ray Dawson");
    await press(r, "staff-picker-position-head");
    api.fail("POST", staffPath(TID(4)), { status: 409, code: "position_taken" });
    await press(r, "staff-picker-add");
    expect(r.queryByTestId("staff-picker-position-reason")).not.toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("410 with fields.adultId: 'Ray Dawson is no longer on staff.' and the list refreshes", async () => {
    const api = newApi(world());
    const r = await open(TID(4), G.g5, api);
    await pick(r, "Ray Dawson");
    await press(r, "staff-picker-position-head");
    const reads = api.callsTo("GET", /\/staff(\?|$)/).length;
    api.fail("POST", staffPath(TID(4)), { status: 410, code: "gone", fields: { adultId: "gone" } });
    await press(r, "staff-picker-add");
    expect(allText(r)).toContain("Ray Dawson is no longer on staff.");
    expect(api.callsTo("GET", /\/staff(\?|$)/).length).toBeGreaterThan(reads);
  });

  it.each([
    ["team_staff_limit", "A team can have up to 6 people in this role, pending invites included."],
    ["staff_limit", "An organization can have up to 100 staff and pending staff invites."],
    ["role_retired", "That role is no longer offered."],
  ] as const)("409 %s shows its message in staff-picker-error", async (code, message) => {
    const api = newApi(world());
    const r = await open(TID(4), G.g5, api);
    await pick(r, "Ray Dawson");
    await press(r, "staff-picker-position-assistant");
    api.fail("POST", staffPath(TID(4)), { status: 409, code });
    await press(r, "staff-picker-add");
    expect(textOf(r.byTestId("staff-picker-error"))).toContain(message);
    expect(r.router.wentBack()).toBe(false);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "add-a-coach picker", (v) =>
  open(TID(4), G.g5, newApi(world()), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "picker with people already on the team", (v) =>
  open(TID(1), G.g34, newApi(world()), v),
);
itIsAccessibleLargest("[FR-023] [SC-008]", "picker at the position step", async (v) => {
  const r = await open(TID(1), G.g34, newApi(world()), v);
  await pick(r, "Ray Dawson");
  return r;
});
