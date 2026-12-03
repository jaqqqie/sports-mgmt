/**
 * T037 [US4-1..US4-6, FR-011..FR-014, FR-017, Q1] The staff member page (`@/app/(tabs)/admin/[orgId]/staff/[adultId]`) with several roles:
 *  - one card per non-admin membership, in the roles' order (`staff-member-role-card`, heading `staff-member-role-heading` = the role's label);
 *    an org-wide role's card shows the role's description (`staff-member-role-description`) and, for a role that needs MFA, "Second sign-in step set up" /
 *    "Second sign-in step not set up yet" (`staff-member-second-step`), only when the service sent `secondStep` (admins who manage MFA);
 *    a team role's card shows its teams by season as in 006 (`staff-member-season`, `staff-member-team-row`);
 *  - **Remove as <role>** per card (`staff-member-remove-as`), only with `can.removeRole`; confirm `staff-member-remove-as-dialog` / `-confirm` / `-cancel`;
 *    204 stays on the page, announces "Removed Priya Natarajan as registrar." and focuses the first remaining card's heading; 409 refetches and reopens
 *    with what is current; 410 "Priya Natarajan is no longer a registrar.";
 *  - **Remove from staff** (`staff-member-remove`, dialog `staff-member-remove-dialog`/`-confirm`/`-cancel`, as 006) calls the new endpoint with both id
 *    lists, then `dismissTo` the opener the way 006 does (Staff page, or the team page it came from), 409 reopens, 410 "Priya Natarajan is no longer on staff.";
 *  - reset second step (Q1): `staff-member-reset` on a card whose step is set up, only with `can.resetSecondStep`, 002's dialog (`staff-member-reset-dialog` /
 *    `-confirm` / `-cancel`), POST …/admins/{membershipId}/reset-mfa, the page stays and refetches;
 *  - FR-017: both themes at the largest text size.
 * The fake API fields these tests assume are listed in `test/office-support.ts` (T009).
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import StaffMemberPage from "@/app/(tabs)/admin/[orgId]/staff/[adultId]";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import {
  A_MARCUS,
  A_PRIYA,
  M_MARCUS_ADMIN,
  M_MARCUS_COACH,
  M_MARCUS_REG,
  M_PRIYA_COACH,
  M_PRIYA_REG,
  M_TOM,
  MARCUS,
  marcus,
  OFFICE_ROLES,
  ORG1,
  officeWorld,
  PRIYA,
  priya,
  rita,
  TOM,
  tom,
} from "../office-support";
import { renderApp, setScreenFocused } from "../render";
import { G, SID, TID } from "../seasons-support";
import { applyNav, queryParams } from "../stack-sim";

const STAFF_HREF = `/(tabs)/admin/${ORG1}/staff`;
const removeAsPath = (membershipId: string) =>
  `/v1/admin/orgs/${ORG1}/memberships/${membershipId}/remove-from-staff`;
const fromStaffPath = (adultId: string) =>
  `/v1/admin/orgs/${ORG1}/people/${adultId}/remove-from-staff`;
const resetPath = (membershipId: string) =>
  `/v1/admin/orgs/${ORG1}/admins/${membershipId}/reset-mfa`;

const MANAGE = [
  "season_setup.read",
  "season_setup.manage",
  "staff.read",
  "staff.manage",
  "activity.read",
];
const world = (
  adultPermissions: readonly string[] = [...MANAGE, "admin_mfa.manage"],
  people = [marcus(), priya(), rita(), tom()],
) => officeWorld({ permissions: adultPermissions, people });
const open = (adultId = PRIYA, api = newApi(world()), extra: Record<string, unknown> = {}) =>
  renderApp(<StaffMemberPage />, { api, params: { orgId: ORG1, adultId }, ...extra });
const dismissTos = (r: RenderedApp) =>
  r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href);

type Node = { props?: { testID?: string }; children?: unknown[] };
type RoleCard = { label: string; node: Node; text: string };
const descendants = (root: Node, id: string): Node[] => {
  const out: Node[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const node = n as Node;
    if (node.props?.testID === id) out.push(node);
    for (const c of node.children ?? []) walk(c);
  };
  for (const c of root.children ?? []) walk(c);
  return out;
};
/** The role cards in document order, with the heading's text as the label. */
const roleCards = (r: RenderedApp): RoleCard[] =>
  descendants(r.view.container as never, "staff-member-role-card").map((node) => ({
    node,
    label: textOf(descendants(node, "staff-member-role-heading")[0] as never).trim(),
    text: textOf(node as never),
  }));
const card = (r: RenderedApp, label: string): RoleCard => {
  const hit = roleCards(r).find((c) => c.label === label);
  if (!hit)
    throw new Error(
      `No ${label} card; cards: ${roleCards(r)
        .map((c) => c.label)
        .join(", ")}`,
    );
  return hit;
};
const pressIn = async (r: RenderedApp, c: RoleCard, id: string) => {
  const hit = descendants(c.node, id)[0];
  if (!hit) throw new Error(`No ${id} in the ${c.label} card`);
  await userEvent.press(hit as never);
  await r.settle();
};
const has = (c: RoleCard, id: string) => descendants(c.node, id).length > 0;

describe("[US4-1, FR-011] the role cards", () => {
  it("[FR-023] focuses the person's name heading, then shows 'Registrar · Coach' and one card per non-admin role in the roles' order", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-member-name");
    expect(textOf(r.byTestId("staff-member-name"))).toBe("Priya Natarajan");
    expect(textOf(r.byTestId("staff-member-roles"))).toBe("Registrar · Coach");
    expect(roleCards(r).map((c) => c.label)).toEqual(["Registrar", "Coach"]);
  });

  it("an org-wide role's card shows its description from the role definition and whether the second step is set up", async () => {
    const r = await open();
    const reg = card(r, "Registrar");
    expect(reg.text).toContain(
      "Sees seasons, divisions and teams. Registrations and eligibility documents come later. Needs the Face ID step.",
    );
    expect(textOf(descendants(reg.node, "staff-member-second-step")[0] as never)).toBe(
      "Second sign-in step not set up yet",
    );
    const t = await open(TOM);
    expect(
      textOf(descendants(card(t, "Treasurer").node, "staff-member-second-step")[0] as never),
    ).toBe("Second sign-in step set up");
  });

  it("a team role's card lists the teams by season with the position, as in 006, and has no second-step line", async () => {
    const r = await open();
    const coach = card(r, "Coach");
    expect(textOf(descendants(coach.node, "staff-member-season")[0] as never)).toContain(
      "Fall 2027",
    );
    const rows = descendants(coach.node, "staff-member-team-row").map((n) => textOf(n as never));
    expect(rows.join(" ")).toContain("K–2nd Navy");
    expect(rows.join(" ")).toContain("Assistant");
    expect(has(coach, "staff-member-second-step")).toBe(false);
    // the registrar card has no teams
    expect(has(card(r, "Registrar"), "staff-member-team-row")).toBe(false);
  });

  it("an admin who is also a registrar and a coach: 'Admin · Registrar · Coach', cards for the two non-admin roles only", async () => {
    const r = await open(MARCUS);
    expect(textOf(r.byTestId("staff-member-roles"))).toBe("Admin · Registrar · Coach");
    expect(roleCards(r).map((c) => c.label)).toEqual(["Registrar", "Coach"]);
  });

  it("a person with one non-admin role sees 006's page with that role's card: Tom has one card, no Remove as, and Remove from staff", async () => {
    const r = await open(TOM);
    expect(roleCards(r).map((c) => c.label)).toEqual(["Treasurer"]);
    expect(has(card(r, "Treasurer"), "staff-member-remove-as")).toBe(false);
    expect(r.queryByTestId("staff-member-remove")).not.toBeNull();
  });

  it("an admin-only person has no role card and no Remove from staff (002's Remove admin governs admins)", async () => {
    const ADMIN_ONLY = "00000000-0000-4000-8000-0000000000a9";
    const hal = {
      ...rita(),
      adultId: ADMIN_ONLY,
      firstName: "Hal",
      lastName: "Okafor",
      memberships: [{ membershipId: M_MARCUS_ADMIN, roleKey: "org_admin", secondStep: "set_up" }],
    };
    const r = await open(ADMIN_ONLY, newApi(world(undefined, [priya(), hal as never])));
    expect(textOf(r.byTestId("staff-member-name"))).toBe("Hal Okafor");
    expect(roleCards(r)).toEqual([]);
    expect(r.queryByTestId("staff-member-remove")).toBeNull();
    expect(r.queryByTestId("staff-member-remove-as")).toBeNull();
  });

  it("[FR-011] without admin_mfa.manage the second-step lines and the reset are not shown", async () => {
    const r = await open(PRIYA, newApi(world(MANAGE)));
    expect(r.queryByTestId("staff-member-second-step")).toBeNull();
    expect(r.queryByTestId("staff-member-reset")).toBeNull();
    expect(allText(r)).not.toMatch(/second sign-in step/i);
    expect(roleCards(r).map((c) => c.label)).toEqual(["Registrar", "Coach"]);
  });
});

describe("[US4-2] Remove as <role> is on each card of a person with two or more non-admin roles", () => {
  it("Priya: 'Remove as registrar' and 'Remove as coach'", async () => {
    const r = await open();
    const reg = descendants(card(r, "Registrar").node, "staff-member-remove-as")[0];
    const coach = descendants(card(r, "Coach").node, "staff-member-remove-as")[0];
    expect(textOf(reg as never)).toContain("Remove as registrar");
    expect(textOf(coach as never)).toContain("Remove as coach");
  });

  it("[FR-003] without staff.manage there is no Remove as and no Remove from staff", async () => {
    const r = await open(PRIYA, newApi(world(["season_setup.read", "staff.read"])));
    expect(r.queryByTestId("staff-member-remove-as")).toBeNull();
    expect(r.queryByTestId("staff-member-remove")).toBeNull();
  });
});

describe("[US4-3] the Remove as confirmation", () => {
  it("an org-wide role: 'Remove Priya Natarajan as registrar?' and 'Priya Natarajan stays a coach.'", async () => {
    const r = await open();
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    expect(r.queryByTestId("staff-member-remove-as-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Remove Priya Natarajan as registrar?");
    expect(allText(r)).toContain("Priya Natarajan stays a coach.");
    expect(r.api.callsTo("POST", removeAsPath(M_PRIYA_REG))).toHaveLength(0);
  });

  it("a team role names the team and the role that stays: 'Priya Natarajan comes off K–2nd Navy and stays a registrar.'", async () => {
    const r = await open();
    await pressIn(r, card(r, "Coach"), "staff-member-remove-as");
    expect(allText(r)).toContain("Remove Priya Natarajan as coach?");
    expect(allText(r)).toContain("Priya Natarajan comes off K–2nd Navy and stays a registrar.");
  });

  it("an admin's other roles are not named: Marcus removed as registrar 'stays a coach.'", async () => {
    const r = await open(MARCUS);
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    expect(allText(r)).toContain("Marcus Reyes stays a coach.");
    expect(allText(r)).not.toMatch(/stays an admin/i);
  });

  it("several roles stay: 'stays a coach and a treasurer'", async () => {
    const threeRoles = {
      ...priya(),
      memberships: [
        { membershipId: M_PRIYA_REG, roleKey: "registrar", secondStep: "not_set_up" },
        { membershipId: M_TOM, roleKey: "treasurer", secondStep: "not_set_up" },
        { membershipId: M_PRIYA_COACH, roleKey: "coach", secondStep: null },
      ],
    };
    const r = await open(PRIYA, newApi(world(undefined, [threeRoles as never])));
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    expect(allText(r)).toContain("Priya Natarajan stays a treasurer and a coach.");
  });

  it("Cancel closes the dialog, sends nothing and returns focus to that card's Remove as button", async () => {
    const r = await open();
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-cancel");
    expect(r.queryByTestId("staff-member-remove-as-dialog")).toBeNull();
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
    expect(r.focus.testID()).toBe("staff-member-remove-as");
  });
});

describe("[US4-3, FR-012] Remove as: the outcomes", () => {
  it("204: sends the role's assignments, stays on the page, announces it, and focuses the first remaining card's heading", async () => {
    const r = await open();
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    expect(r.api.callsTo("POST", removeAsPath(M_PRIYA_REG))[0]?.body).toEqual({
      expectedAssignmentIds: [],
    });
    expect(r.announcements).toContain("Removed Priya Natarajan as registrar.");
    expect(r.router.calls.filter((c) => c.method === "dismissTo" || c.method === "back")).toEqual(
      [],
    );
    expect(r.queryByTestId("staff-member-remove-as-dialog")).toBeNull();
    expect(roleCards(r).map((c) => c.label)).toEqual(["Coach"]);
    expect(r.focus.testID()).toBe("staff-member-role-heading");
    expect(r.queryByTestId("staff-member-remove-as")).toBeNull(); // one non-admin role left: the page is 006's
  });

  it("a team role sends the teams the dialog named", async () => {
    const r = await open();
    await pressIn(r, card(r, "Coach"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    expect(r.api.callsTo("POST", removeAsPath(M_PRIYA_COACH))[0]?.body).toEqual({
      expectedAssignmentIds: [A_PRIYA],
    });
    expect(r.announcements).toContain("Removed Priya Natarajan as coach.");
    expect(roleCards(r).map((c) => c.label)).toEqual(["Registrar"]);
  });

  it("[FR-014] 409 edit_conflict refetches the person and reopens the dialog with what is current", async () => {
    const w = world();
    const api = newApi(w);
    const r = await open(PRIYA, api);
    await pressIn(r, card(r, "Coach"), "staff-member-remove-as");
    expect(allText(r)).toContain("comes off K–2nd Navy");
    // another admin takes her off K–2nd Navy first
    const p = (
      w.admin as {
        staff: Record<string, { people: { adultId: string; assignments: unknown[] }[] }>;
      }
    ).staff[ORG1]?.people.find((x) => x.adultId === PRIYA);
    if (p) p.assignments = [];
    api.fail("POST", removeAsPath(M_PRIYA_COACH), { status: 409, code: "edit_conflict" });
    const reads = api.callsTo("GET", /\/people\//).length;
    await press(r, "staff-member-remove-as-confirm");
    expect(api.callsTo("GET", /\/people\//).length).toBeGreaterThan(reads);
    expect(r.queryByTestId("staff-member-remove-as-dialog")).not.toBeNull();
    expect(allText(r)).not.toContain("comes off K–2nd Navy");
    expect(allText(r)).toContain("stays a registrar");
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });

  it("410: 'Priya Natarajan is no longer a registrar.', the page refetches and stays", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", removeAsPath(M_PRIYA_REG), { status: 410, code: "gone" });
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    expect(r.announcements).toContain("Priya Natarajan is no longer a registrar.");
    expect(r.queryByTestId("staff-member-remove-as-dialog")).toBeNull();
    expect(dismissTos(r)).toEqual([]);
  });

  it("a failed request shows staff-member-error and stays", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", removeAsPath(M_PRIYA_REG), { status: 500, code: "internal" });
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    expect(r.queryByTestId("staff-member-error")).not.toBeNull();
  });
});

describe("[US4-4, FR-013] Remove from staff over every role", () => {
  it("asks 'Remove Priya Natarajan from staff?' and names the team first, then the org-wide role", async () => {
    const r = await open();
    await press(r, "staff-member-remove");
    expect(allText(r)).toContain("Remove Priya Natarajan from staff?");
    expect(allText(r)).toContain(
      "Priya Natarajan comes off K–2nd Navy and stops being a registrar.",
    );
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
  });

  it("two org-wide roles: 'stops being a registrar and a treasurer'; with a team too: 'comes off K–2nd Navy and stops being a registrar and a treasurer.'", async () => {
    const both = {
      ...priya({ assignments: [] }),
      memberships: [
        { membershipId: M_PRIYA_REG, roleKey: "registrar", secondStep: "set_up" },
        { membershipId: M_TOM, roleKey: "treasurer", secondStep: "set_up" },
      ],
    };
    const a = await open(PRIYA, newApi(world(undefined, [both as never])));
    await press(a, "staff-member-remove");
    expect(allText(a)).toContain("Priya Natarajan stops being a registrar and a treasurer.");
    const withTeam = {
      ...priya(),
      memberships: [
        { membershipId: M_PRIYA_REG, roleKey: "registrar", secondStep: "set_up" },
        { membershipId: M_TOM, roleKey: "treasurer", secondStep: "set_up" },
        { membershipId: M_PRIYA_COACH, roleKey: "coach", secondStep: null },
      ],
    };
    const b = await open(PRIYA, newApi(world(undefined, [withTeam as never])));
    await press(b, "staff-member-remove");
    expect(allText(b)).toContain(
      "Priya Natarajan comes off K–2nd Navy and stops being a registrar and a treasurer.",
    );
  });

  it("one non-admin role keeps 006's text: 'Tom Becker isn't on a team right now.'", async () => {
    const r = await open(TOM);
    await press(r, "staff-member-remove");
    expect(allText(r)).toContain("Remove Tom Becker from staff?");
    expect(allText(r)).toContain("Tom Becker isn't on a team right now.");
  });

  it("Cancel closes the dialog and sends nothing", async () => {
    const r = await open();
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-cancel");
    expect(r.queryByTestId("staff-member-remove-dialog")).toBeNull();
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
  });

  it("calls the person endpoint with every membership and assignment the dialog named, announces it and goes back to the Staff page", async () => {
    const r = await open(PRIYA, undefined, {
      params: { orgId: ORG1, adultId: PRIYA, origin: "staff" },
    });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    const body = r.api.callsTo("POST", fromStaffPath(PRIYA))[0]?.body as {
      expectedMembershipIds: string[];
      expectedAssignmentIds: string[];
    };
    expect([...body.expectedMembershipIds].sort()).toEqual([M_PRIYA_COACH, M_PRIYA_REG].sort());
    expect(body.expectedAssignmentIds).toEqual([A_PRIYA]);
    expect(r.api.callsTo("POST", removeAsPath(M_PRIYA_REG))).toHaveLength(0);
    expect(r.api.callsTo("POST", removeAsPath(M_PRIYA_COACH))).toHaveLength(0);
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
    expect(r.announcements).toContain("Removed Priya Natarajan from staff.");
  });

  it("an admin who is also staff: only the non-admin memberships are named, never the admin one", async () => {
    const r = await open(MARCUS);
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    const body = r.api.callsTo("POST", fromStaffPath(MARCUS))[0]?.body as {
      expectedMembershipIds: string[];
      expectedAssignmentIds: string[];
    };
    expect([...body.expectedMembershipIds].sort()).toEqual([M_MARCUS_COACH, M_MARCUS_REG].sort());
    expect(body.expectedMembershipIds).not.toContain(M_MARCUS_ADMIN);
    expect(body.expectedAssignmentIds).toEqual([A_MARCUS]);
  });

  it("one role goes through the same endpoint: Tom's body names his one membership and no teams", async () => {
    const r = await open(TOM);
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(r.api.callsTo("POST", fromStaffPath(TOM))[0]?.body).toEqual({
      expectedMembershipIds: [M_TOM],
      expectedAssignmentIds: [],
    });
    expect(r.api.callsTo("POST", removeAsPath(M_TOM))).toHaveLength(0);
  });

  it("[FR-014] 409 edit_conflict (his roles or teams changed meanwhile) refetches and reopens with what is current", async () => {
    const w = world();
    const api = newApi(w);
    const r = await open(PRIYA, api);
    await press(r, "staff-member-remove");
    const p = (
      w.admin as {
        staff: Record<string, { people: { adultId: string; assignments: unknown[] }[] }>;
      }
    ).staff[ORG1]?.people.find((x) => x.adultId === PRIYA);
    if (p) p.assignments = [];
    api.fail("POST", fromStaffPath(PRIYA), { status: 409, code: "edit_conflict" });
    const reads = api.callsTo("GET", /\/people\//).length;
    await press(r, "staff-member-remove-confirm");
    expect(api.callsTo("GET", /\/people\//).length).toBeGreaterThan(reads);
    expect(r.queryByTestId("staff-member-remove-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Priya Natarajan stops being a registrar.");
    expect(allText(r)).not.toContain("comes off K–2nd Navy");
    expect(dismissTos(r)).toEqual([]);
  });

  it("410: 'Priya Natarajan is no longer on staff.' and back to the Staff page", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api, { params: { orgId: ORG1, adultId: PRIYA, origin: "staff" } });
    api.fail("POST", fromStaffPath(PRIYA), { status: 410, code: "gone" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(r.announcements).toContain("Priya Natarajan is no longer on staff.");
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
  });

  it("a failed request shows staff-member-error and stays", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", fromStaffPath(PRIYA), { status: 500, code: "internal" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(r.queryByTestId("staff-member-error")).not.toBeNull();
    expect(dismissTos(r)).toEqual([]);
  });
});

describe("[Navigation] Remove from staff returns to the opener that is in the stack (stack-sim, as 006)", () => {
  const DIVISION = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${G.k2}`;
  const TEAM = `${DIVISION}/teams/${TID(7)}`;

  it("opened from the Staff page: [Staff page]", async () => {
    const memberHref = `${STAFF_HREF}/${PRIYA}?origin=staff`;
    const r = await open(PRIYA, undefined, {
      params: { orgId: ORG1, adultId: PRIYA, ...queryParams(memberHref) },
    });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(applyNav([STAFF_HREF, memberHref], [...r.router.calls])).toEqual([STAFF_HREF]);
  });

  it("opened from a team page's sheet (Staff page not in the stack): back on that team page, also on the 410 path", async () => {
    const memberHref = `${STAFF_HREF}/${PRIYA}?origin=team&teamId=${TID(7)}`;
    const params = { orgId: ORG1, adultId: PRIYA, ...queryParams(memberHref) };
    const ok = await open(PRIYA, undefined, { params });
    await press(ok, "staff-member-remove");
    await press(ok, "staff-member-remove-confirm");
    expect(applyNav([DIVISION, TEAM, memberHref], [...ok.router.calls])).toEqual([DIVISION, TEAM]);
    const api = newApi(world());
    const gone = await open(PRIYA, api, { params });
    api.fail("POST", fromStaffPath(PRIYA), { status: 410, code: "gone" });
    await press(gone, "staff-member-remove");
    await press(gone, "staff-member-remove-confirm");
    expect(applyNav([DIVISION, TEAM, memberHref], [...gone.router.calls])).toEqual([
      DIVISION,
      TEAM,
    ]);
  });

  it("Remove as never leaves the page: no navigation call at all", async () => {
    const r = await open();
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    expect(r.router.calls).toEqual([]);
  });
});

describe("[T049] Remove as leaves visible status text in a polite live region", () => {
  it("204: 'Removed Priya Natarajan as registrar.' is on screen, polite, and focus still goes to the first card heading", async () => {
    const r = await open();
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    const notice = r.byTestId("staff-member-notice");
    expect(textOf(notice)).toBe("Removed Priya Natarajan as registrar.");
    expect(notice.props.accessibilityLiveRegion).toBe("polite");
    expect(r.announcements).toContain("Removed Priya Natarajan as registrar.");
    expect(r.focus.testID()).toBe("staff-member-role-heading");
  });
  it("410: 'Priya Natarajan is no longer a registrar.' is on screen too", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", removeAsPath(M_PRIYA_REG), { status: 410, code: "gone" });
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    const notice = r.byTestId("staff-member-notice");
    expect(textOf(notice)).toBe("Priya Natarajan is no longer a registrar.");
    expect(notice.props.accessibilityLiveRegion).toBe("polite");
  });
  it("no status text before anything was removed", async () => {
    const r = await open();
    expect(r.queryByTestId("staff-member-notice")).toBeNull();
  });
});

describe("[T060] a refused removal says who changed it", () => {
  const LINE = "Marcus Reyes changed this a moment ago. Here's what's saved now.";
  const norm = (t: string) => t.replace(/[\u2019]/g, "'");
  it("Remove as: 409 reopens with 004's line above the current text", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", removeAsPath(M_PRIYA_REG), { status: 409, code: "edit_conflict" });
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    await press(r, "staff-member-remove-as-confirm");
    const t = norm(allText(r));
    expect(t).toContain(LINE);
    expect(t.indexOf(LINE)).toBeLessThan(t.indexOf("Priya Natarajan stays a coach."));
    expect(r.queryByTestId("staff-member-remove-as-dialog")).not.toBeNull();
  });
  it("Remove from staff: 409 reopens with the line, and a fresh open has none", async () => {
    const api = newApi(world());
    const r = await open(PRIYA, api);
    api.fail("POST", fromStaffPath(PRIYA), { status: 409, code: "edit_conflict" });
    await press(r, "staff-member-remove");
    await press(r, "staff-member-remove-confirm");
    expect(norm(allText(r))).toContain(LINE);
    await press(r, "staff-member-remove-cancel");
    await press(r, "staff-member-remove");
    expect(norm(allText(r))).not.toContain(LINE);
  });
});

describe("[Q1] reset the second sign-in step from the role card", () => {
  it("shows Reset on a card whose step is set up (Tom), not where it isn't (Priya's registrar card)", async () => {
    const t = await open(TOM);
    expect(has(card(t, "Treasurer"), "staff-member-reset")).toBe(true);
    const p = await open(PRIYA);
    expect(has(card(p, "Registrar"), "staff-member-reset")).toBe(false);
  });

  it("asks with 002's dialog, sends nothing on Cancel, and on Reset calls reset-mfa on that membership and stays on the page", async () => {
    const r = await open(TOM);
    await pressIn(r, card(r, "Treasurer"), "staff-member-reset");
    expect(r.queryByTestId("staff-member-reset-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Reset Tom’s second sign-in step?");
    expect(allText(r)).toContain("Tom’s Face ID or authenticator is removed.");
    await press(r, "staff-member-reset-cancel");
    expect(r.api.callsTo("POST", /reset-mfa$/)).toEqual([]);
    expect(r.focus.testID()).toBe("staff-member-reset");
    await pressIn(r, card(r, "Treasurer"), "staff-member-reset");
    await press(r, "staff-member-reset-confirm");
    expect(r.api.callsTo("POST", resetPath(M_TOM))).toHaveLength(1);
    expect(r.router.calls.filter((c) => c.method === "dismissTo" || c.method === "back")).toEqual(
      [],
    );
    expect(
      textOf(descendants(card(r, "Treasurer").node, "staff-member-second-step")[0] as never),
    ).toBe("Second sign-in step not set up yet");
    expect(has(card(r, "Treasurer"), "staff-member-reset")).toBe(false);
  });

  it("[FR-004] not offered to someone who cannot manage MFA, nor for yourself", async () => {
    const noMfa = await open(TOM, newApi(world(MANAGE)));
    expect(noMfa.queryByTestId("staff-member-reset")).toBeNull();
    const me = { ...tom(), isMe: true };
    const self = await open(TOM, newApi(world(undefined, [me as never])));
    expect(self.queryByTestId("staff-member-reset")).toBeNull();
  });

  it("a failed reset shows the error and keeps the dialog's page", async () => {
    const api = newApi(world());
    const r = await open(TOM, api);
    api.fail("POST", resetPath(M_TOM), { status: 500, code: "internal" });
    await pressIn(r, card(r, "Treasurer"), "staff-member-reset");
    await press(r, "staff-member-reset-confirm");
    expect(r.queryByTestId("staff-member-error")).not.toBeNull();
  });
});

describe("[SC-004] a person of another org is gone", () => {
  it("shows no cards and goes back to the Staff page", async () => {
    const r = await open("00000000-0000-4000-8000-0000000000b9");
    expect(roleCards(r)).toEqual([]);
    expect(dismissTos(r)).toEqual([STAFF_HREF]);
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "staff member page, registrar and coach", (v) =>
  open(PRIYA, newApi(world()), v),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "staff member page, treasurer (one role)", (v) =>
  open(TOM, newApi(world()), v),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "staff member page, admin with two staff roles", (v) =>
  open(MARCUS, newApi(world()), v),
);
itIsAccessibleLargest(
  "[FR-017] [SC-006]",
  "staff member page with the Remove as dialog open",
  async (v) => {
    const r = await open(PRIYA, newApi(world()), v);
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    return r;
  },
);
itIsAccessibleLargest(
  "[FR-017] [SC-006]",
  "staff member page with the Reset dialog open",
  async (v) => {
    const r = await open(TOM, newApi(world()), v);
    await pressIn(r, card(r, "Treasurer"), "staff-member-reset");
    return r;
  },
);
itIsAccessibleLargest(
  "[FR-017] [SC-006]",
  "staff member page with the Remove from staff dialog open",
  async (v) => {
    const r = await open(PRIYA, newApi(world()), v);
    await press(r, "staff-member-remove");
    return r;
  },
);
void OFFICE_ROLES;

describe("[T062-G3] leaving by another tab with a confirmation open (stack-sim)", () => {
  const MEMBER_HREF = `${STAFF_HREF}/${PRIYA}?origin=staff`;
  const leaveAndReturn = async (r: RenderedApp) => {
    await setScreenFocused(false); // the Admin tab or another tab is tapped: this view loses focus
    const whileAway = applyNav([STAFF_HREF, MEMBER_HREF], [...r.router.calls]);
    await setScreenFocused(true);
    return whileAway;
  };

  it("Remove as dialog: closes, sends nothing, and the page stays where it was in the stack", async () => {
    const r = await open(PRIYA, undefined, {
      params: { orgId: ORG1, adultId: PRIYA, origin: "staff" },
    });
    await pressIn(r, card(r, "Registrar"), "staff-member-remove-as");
    expect(r.queryByTestId("staff-member-remove-as-dialog")).not.toBeNull();
    const stack = await leaveAndReturn(r);
    expect(r.queryByTestId("staff-member-remove-as-dialog")).toBeNull();
    expect(stack).toEqual([STAFF_HREF, MEMBER_HREF]);
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
    expect(r.queryByTestId("staff-member-name")).not.toBeNull();
  });

  it("Remove from staff dialog: closes, sends nothing, and the page stays where it was in the stack", async () => {
    const r = await open(PRIYA, undefined, {
      params: { orgId: ORG1, adultId: PRIYA, origin: "staff" },
    });
    await press(r, "staff-member-remove");
    expect(r.queryByTestId("staff-member-remove-dialog")).not.toBeNull();
    const stack = await leaveAndReturn(r);
    expect(r.queryByTestId("staff-member-remove-dialog")).toBeNull();
    expect(stack).toEqual([STAFF_HREF, MEMBER_HREF]);
    expect(r.api.callsTo("POST", /remove-from-staff/)).toHaveLength(0);
  });

  it("the Reset dialog closes too", async () => {
    const r = await open(TOM);
    await pressIn(r, card(r, "Treasurer"), "staff-member-reset");
    await leaveAndReturn(r);
    expect(r.queryByTestId("staff-member-reset-dialog")).toBeNull();
    expect(r.api.callsTo("POST", /reset-mfa$/)).toEqual([]);
  });
});
