/**
 * T012 [US1] Invite staff, step 1 (`@/app/(tabs)/admin/[orgId]/staff/invite/index`, params `{ orgId, seasonId? }`).
 * US1-1 ("What will they do?" lists each role an admin may invite, with its label and its plain-language description
 * from the role definition; Admin continues to 002's admin invite details), FR-013 (only roles that are not retired
 * and are invitable by admins), FR-003 + SC-005 + US5-1 (a "Team manager" role that exists only as data appears with
 * its own label and description and continues to step 2: no app change), navigation contract (focus on the title;
 * Cancel closes without asking), FR-023, SC-008.
 * Ids (plan Appendix A): staff-invite-step1-title (focus), staff-invite-role-option (text = label; accessibility hint =
 * description), staff-invite-next, staff-invite-cancel.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(); `FakeWorld.roles` answers GET /v1/roles.
 */
import { describe, expect, it } from "@jest/globals";
import type { RoleDefinition } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import InviteStep1 from "@/app/(tabs)/admin/[orgId]/staff/invite/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { adminWorld, chargers } from "../admin-fixtures";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";
import { role } from "../staff-support";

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
/** SC-005: the same permissions as the coach, a different label and description, no positions. Data only. */
const TEAM_MANAGER = role({
  key: "team_manager",
  label: "Team manager",
  pluralLabel: "Team managers",
  description: "Keeps the team running and sees only their own team.",
  needsMfa: false,
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: null,
  sortOrder: 30,
  retired: false,
  permissions: ["own_teams.read"],
});
/** Not offered: not invitable from the phone. */
const REGISTRAR = role({
  key: "registrar",
  label: "Registrar",
  pluralLabel: "Registrars",
  description: "Sees registrations.",
  needsMfa: true,
  scope: "org",
  invitable: false,
  isAdmin: false,
  positions: null,
  sortOrder: 40,
  retired: false,
  permissions: ["staff.read"],
});
/** Not offered: retired (FR-006). */
const OLD_ROLE = role({
  key: "scorekeeper",
  label: "Scorekeeper",
  pluralLabel: "Scorekeepers",
  description: "Retired.",
  needsMfa: false,
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: null,
  sortOrder: 50,
  retired: true,
  permissions: ["own_teams.read"],
});

const world = (roles: RoleDefinition[] = [ADMIN, COACH, TEAM_MANAGER, REGISTRAR, OLD_ROLE]) => ({
  ...adminWorld([chargers({ permissions: ["staff.read", "staff.manage"] as never })]),
  roles,
});
const open = (
  api = newApi(world()),
  extra: Record<string, unknown> = {},
  params: Record<string, string> = { orgId: ORG1, seasonId: SID.fall27 },
) => renderApp(<InviteStep1 />, { api, params, ...extra });

const options = (r: RenderedApp) => r.view.queryAllByTestId("staff-invite-role-option");
async function choose(r: RenderedApp, label: string) {
  const hit = options(r).find((n) => textOf(n).trim() === label);
  if (!hit) throw new Error(`No role option ${label}`);
  await userEvent.press(hit);
  await r.settle();
}

describe("[US1-1] step 1", () => {
  it("[FR-023] focuses the title, which asks 'What will they do?'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-invite-step1-title");
    expect(textOf(r.byTestId("staff-invite-step1-title"))).toBe("What will they do?");
  });

  it("lists the roles an admin may invite (not retired, invitable) in the definitions' order, by their labels", async () => {
    const r = await open();
    expect(options(r).map((n) => textOf(n).trim())).toEqual(["Admin", "Coach", "Team manager"]);
    expect(allText(r)).not.toContain("Registrar");
    expect(allText(r)).not.toContain("Scorekeeper");
  });

  it("each option carries its description from the role definition (accessibility hint)", async () => {
    const r = await open();
    const hints = Object.fromEntries(
      options(r).map((n) => [textOf(n).trim(), n.props.accessibilityHint]),
    );
    expect(hints.Admin).toBe(
      "Everything: seasons, teams, people and settings. Needs the Face ID step.",
    );
    expect(hints.Coach).toBe(
      "Sees only the teams they coach, each player's name, grade and age, and the team's schedule. Head coaches also set practices. Play counts come later.",
    );
    expect(hints["Team manager"]).toBe("Keeps the team running and sees only their own team.");
  });

  it("[FR-003] a changed description shows at once, with no app change", async () => {
    const changed = { ...COACH, description: "Runs a team on game day." };
    const r = await open(newApi(world([ADMIN, changed])));
    const coach = options(r).find((n) => textOf(n).trim() === "Coach");
    expect(coach?.props.accessibilityHint).toBe("Runs a team on game day.");
  });

  it("[FR-006] a retired role is not offered any more", async () => {
    const r = await open(newApi(world([ADMIN, { ...COACH, retired: true }])));
    expect(options(r).map((n) => textOf(n).trim())).toEqual(["Admin"]);
  });

  it("Next is disabled until a role is chosen, then enabled", async () => {
    const r = await open();
    expect(r.byTestId("staff-invite-next").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await choose(r, "Coach");
    expect(r.byTestId("staff-invite-next").props.accessibilityState?.disabled).toBeFalsy();
  });

  it("the chosen option reads as selected (radio, checked)", async () => {
    const r = await open();
    await choose(r, "Coach");
    const state = Object.fromEntries(
      options(r).map((n) => [textOf(n).trim(), n.props.accessibilityState?.checked]),
    );
    expect(state).toEqual({ Admin: false, Coach: true, "Team manager": false });
  });
});

describe("[US1-1] [US1-2] Next", () => {
  it("Admin continues to 002's admin invite form with the role key, unchanged", async () => {
    const r = await open();
    await choose(r, "Admin");
    await press(r, "staff-invite-next");
    expect(r.router.lastHref()).toMatch(
      new RegExp(`^/\\(tabs\\)/admin/${ORG1}/invite\\?.*roleKey=org_admin`),
    );
  });

  it("Coach continues to step 2 for that role, with the Staff page's season and the staff origin", async () => {
    const r = await open();
    await choose(r, "Coach");
    await press(r, "staff-invite-next");
    const href = r.router.lastHref() ?? "";
    expect(href).toContain(`/(tabs)/admin/${ORG1}/staff/invite/coach`);
    expect(href).toContain(`seasonId=${SID.fall27}`);
    expect(href).toContain("origin=staff");
  });

  it("[SC-005] a role that exists only as data (Team manager) continues to step 2 the same way", async () => {
    const r = await open();
    await choose(r, "Team manager");
    await press(r, "staff-invite-next");
    expect(r.router.lastHref()).toContain(`/(tabs)/admin/${ORG1}/staff/invite/team_manager`);
  });

  it("coming back from step 2 keeps the selection", async () => {
    const r = await open();
    await choose(r, "Coach");
    await press(r, "staff-invite-next");
    await r.nav.refocus();
    const state = options(r).find((n) => textOf(n).trim() === "Coach");
    expect(state?.props.accessibilityState?.checked).toBe(true);
  });
});

describe("[nav] Cancel", () => {
  it("closes the flow without asking (nothing typed yet) and returns to the opener", async () => {
    const r = await open();
    await choose(r, "Coach");
    await press(r, "staff-invite-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.router.wentBack()).toBe(true);
  });

  it("leaving by the system Back does not ask either", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "invite step 1", (v) => open(newApi(world()), v));
itIsAccessibleLargest("[FR-023] [SC-008]", "invite step 1 with a choice made", async (v) => {
  const r = await open(newApi(world()), v);
  await choose(r, "Team manager");
  return r;
});
