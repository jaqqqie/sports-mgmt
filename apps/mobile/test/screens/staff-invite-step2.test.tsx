/**
 * T012 [US1] Invite staff, step 2 for a team role (`@/app/(tabs)/admin/[orgId]/staff/invite/[roleKey]`, params
 * `{ orgId, roleKey, seasonId, origin: "staff" | "team", teamId? }`).
 * US1-2 (name, phone or email, a team grouped by division with each team's coaches or "No coach", As: Head coach or
 * Assistant, Create invite link), US1-3 (from a team page the team is preset and step 1 is skipped), US1-4 (Head coach
 * can't be chosen where one is held or invited; the form says who: "Luis Ortega is head coach"), US1-5 (share sheet
 * opens with the link, then `dismissTo` the opener), FR-011 (a full team: "Full (6 coaches)"), FR-013, FR-022 (client
 * id; a replay reshares; retry sends the same id; position_taken shows the reason and loses nothing), SC-005 (a role
 * without positions hides As), navigation contract (focus the name field with the keyboard; Cancel asks "Discard this
 * invite?"; a tab tap leaves without asking), FR-023, SC-008.
 * Ids (plan Appendix A): staff-invite-name (focus), admin-invite-kind-email / -phone / -contact (002's),
 * staff-invite-season-option, staff-invite-team-choice, staff-invite-team-option, staff-invite-position-head,
 * staff-invite-position-assistant, staff-invite-position-reason, staff-invite-submit, staff-invite-error,
 * discard-dialog / -confirm / -cancel.
 *
 * NEEDS T040 (see staff-page.test.tsx): `test/staff-support.ts` role(), teamStaffEntry(); `FakeWorld.roles`; the fake's
 * POST .../invites answers 201 (new id) or 200 `replayed: true` with no link (same id), 409 `position_taken` is raised by
 * the fake only through `api.fail`; `api.seasons.commitThenDropResponse("createInvite")` is accepted (commit, then the
 * client sees a network error); POST /v1/admin/invites/{id}/reshare answers a new link.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, TeamStaffEntry } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import StaffInviteStep2 from "@/app/(tabs)/admin/[orgId]/staff/invite/[roleKey]";
import InviteStep1 from "@/app/(tabs)/admin/[orgId]/staff/invite/index";
import { chooseDraftRole, getInviteDraft, saveInviteDraft } from "@/features/staff/inviteDraft";
import type { RenderedApp } from "../_helpers";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { createFakeDevice, renderApp } from "../render";
import {
  coltsSeason,
  expectLeavesViaAdminTab,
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
import { role, teamStaffEntry } from "../staff-support";

const AT = "2027-08-01T15:04:05.000Z";
const AD = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ASSIGN = (n: number) => `a5000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_HREF = `/(tabs)/admin/${ORG1}/staff`;
const teamHref = (teamId: string, divisionId: string) =>
  `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}/divisions/${divisionId}/teams/${teamId}`;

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
  position: "head" | "assistant",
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
const headInvite = teamStaffEntry({
  kind: "invite",
  inviteId: "ad000000-0000-4000-8000-0000000000a5",
  inviteeName: "Ashley Moore",
  roleKey: "coach",
  position: "head",
  status: "pending",
  expiresAt: "2027-08-17T10:00:00.000Z",
});
/** 6th has one head and five assistants: the limit (FR-011: 6 coaches, pending invites included). */
const full6 = (): TeamStaffEntry[] => [
  member(20, "Pat", "One", "head"),
  ...[21, 22, 23, 24, 25].map((n) => member(n, "Sam", `Assist${n}`, "assistant")),
];

const staffedSeason = (): SeasonDetail =>
  fall27({
    k2: [team({ id: TID(7), name: "K–2nd Navy", divisionId: G.k2, staff: [] })],
    g34: [
      team({
        id: TID(1),
        name: "3rd–4th Navy",
        divisionId: G.g34,
        staff: [member(1, "Luis", "Ortega", "head"), member(2, "Kendra", "Price", "assistant")],
      }),
      team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34, staff: [headInvite] }),
    ],
    g5: [
      team({
        id: TID(4),
        name: "5th Navy",
        divisionId: G.g5,
        staff: [member(3, "Ray", "Dawson", "assistant")],
      }),
    ],
    g6: [team({ id: TID(6), name: "6th Navy", divisionId: G.g6, staff: full6() })],
  });

const world = () => {
  const w = seasonsWorld({
    org1: [staffedSeason(), SEASONS.fall28(), fall26()],
    org2: [coltsSeason()],
    chargersOver: { permissions: ["season_setup.read", "staff.read", "staff.manage"] as never },
  });
  return { ...w, roles: [COACH, TEAM_MANAGER] };
};
const open = (
  params: Record<string, string> = {
    orgId: ORG1,
    roleKey: "coach",
    seasonId: SID.fall27,
    origin: "staff",
  },
  api = newApi(world()),
  extra: Record<string, unknown> = {},
) => renderApp(<StaffInviteStep2 />, { api, params, ...extra });

/** A second render in the same test (after an unmount). */
const reopen = (...args: Parameters<typeof open>) => open(...args);
const teamOptions = (r: RenderedApp) => r.view.queryAllByTestId("staff-invite-team-option");
async function chooseTeam(r: RenderedApp, name: string) {
  const hit = teamOptions(r).find((n) => rowText(n as never).includes(name));
  if (!hit) throw new Error(`No team option ${name}`);
  await userEvent.press(hit);
  await r.settle();
}
const head = (r: RenderedApp) => r.byTestId("staff-invite-position-head");
async function fillPerson(r: RenderedApp, name = "Ashley Moore") {
  await fill(r, "staff-invite-name", name);
  await press(r, "admin-invite-kind-phone");
  await fill(r, "admin-invite-contact", "(210) 555-0142");
}
const invitesPath = `/v1/admin/orgs/${ORG1}/invites`;

describe("[US1-2] what step 2 shows", () => {
  it("[FR-023] focuses the name field with the keyboard up, under the title 'Invite a coach'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("staff-invite-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(allText(r)).toContain("Invite a coach");
  });

  it("lists the season's active teams with each team's current coaches, or 'No coach'", async () => {
    const r = await open();
    const text = (name: string) =>
      rowText(teamOptions(r).find((n) => rowText(n as never).includes(name)) as never);
    expect(text("K–2nd Navy")).toContain("No coach");
    expect(text("3rd–4th Navy")).toContain("Luis Ortega");
    expect(text("3rd–4th Navy")).toContain("Kendra Price");
    expect(r.queryByTestId("staff-invite-team-choice")).not.toBeNull();
  });

  it("offers the non-archived seasons, defaulting to the Staff page's season, and switching shows that season's teams", async () => {
    const r = await open();
    const seasons = r.view
      .queryAllByTestId("staff-invite-season-option")
      .map((n) => textOf(n).trim());
    expect(seasons).toEqual(expect.arrayContaining(["Fall 2027", "Fall 2028"]));
    expect(seasons.join("|")).not.toContain("Fall 2026");
    const next = r.view
      .getAllByTestId("staff-invite-season-option")
      .find((n) => /Fall 2028/.test(textOf(n)));
    if (!next) throw new Error("no Fall 2028");
    await userEvent.press(next);
    await r.settle();
    expect(teamOptions(r)).toHaveLength(0); // Fall 2028 has no teams yet
  });

  it("[US1-3] from a team page the team is preset: no season choice, that team already chosen", async () => {
    const r = await open({
      orgId: ORG1,
      roleKey: "coach",
      seasonId: SID.fall27,
      origin: "team",
      teamId: TID(7),
    });
    expect(r.queryByTestId("staff-invite-season-option")).toBeNull();
    const chosen = teamOptions(r).filter((n) => n.props.accessibilityState?.checked === true);
    expect(chosen.map((n) => rowText(n as never)).join("")).toContain("K–2nd Navy");
  });

  it("[SC-005] a role without positions (Team manager) hides As and sends no position", async () => {
    const r = await open({
      orgId: ORG1,
      roleKey: "team_manager",
      seasonId: SID.fall27,
      origin: "staff",
    });
    expect(allText(r)).toContain("Invite a team manager");
    expect(r.queryByTestId("staff-invite-position-head")).toBeNull();
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-submit");
    const body = r.api.callsTo("POST", invitesPath)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ roleKey: "team_manager", teamId: TID(7) });
    expect(body.position ?? null).toBeNull();
  });
});

describe("[US1-4] Head coach is not offered where it is held", () => {
  it("a team with a head: Head coach disabled, the reason names them; Assistant still works", async () => {
    const r = await open();
    await chooseTeam(r, "3rd–4th Navy");
    expect(head(r).props.accessibilityState).toMatchObject({ disabled: true });
    expect(textOf(r.byTestId("staff-invite-position-reason"))).toBe("Luis Ortega is head coach");
    expect(
      r.byTestId("staff-invite-position-assistant").props.accessibilityState?.disabled,
    ).toBeFalsy();
  });

  it("a team with a pending head invite says who is invited", async () => {
    const r = await open();
    await chooseTeam(r, "3rd–4th White");
    expect(head(r).props.accessibilityState).toMatchObject({ disabled: true });
    expect(textOf(r.byTestId("staff-invite-position-reason"))).toBe(
      "Ashley Moore is invited as head coach",
    );
  });

  it("a team with no head allows Head coach and shows no reason", async () => {
    const r = await open();
    await chooseTeam(r, "5th Navy"); // only an assistant
    expect(head(r).props.accessibilityState?.disabled).toBeFalsy();
    expect(r.queryByTestId("staff-invite-position-reason")).toBeNull();
  });

  it("[FR-011] a team at 6 coaches is disabled and says 'Full (6 coaches)'", async () => {
    const r = await open();
    const full = teamOptions(r).find((n) => rowText(n as never).includes("6th Navy"));
    expect(full?.props.accessibilityState).toMatchObject({ disabled: true });
    expect(rowText(full as never)).toContain("Full (6 coaches)");
  });
});

describe("[US1-5] creating the invite", () => {
  it("sends a client id, the person, role, team and position, opens the share sheet with the link, then dismissTo the Staff page", async () => {
    const device = createFakeDevice();
    const r = await open(undefined, undefined, { device });
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    await press(r, "staff-invite-submit");
    const body = r.api.callsTo("POST", invitesPath)[0]?.body as Record<string, unknown>;
    expect(body.id).toMatch(UUID);
    expect(body).toMatchObject({
      inviteeName: "Ashley Moore",
      contact: { kind: "phone", value: "+12105550142" },
      roleKey: "coach",
      teamId: TID(7),
      position: "head",
    });
    expect(device.share.calls).toHaveLength(1);
    expect(device.share.calls[0]?.message).toMatch(/invited you to be a coach/);
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF_HREF,
    ]);
  });

  it("from a team page it returns to that team page", async () => {
    const r = await open({
      orgId: ORG1,
      roleKey: "coach",
      seasonId: SID.fall27,
      origin: "team",
      teamId: TID(7),
    });
    await fillPerson(r);
    await press(r, "staff-invite-position-assistant");
    await press(r, "staff-invite-submit");
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      teamHref(TID(7), G.k2),
    ]);
  });

  it("validates before calling the service: no name, no team, no position -> no request", async () => {
    const r = await open();
    await press(r, "staff-invite-submit");
    expect(r.api.callsTo("POST", invitesPath)).toHaveLength(0);
    await fillPerson(r);
    await press(r, "staff-invite-submit"); // still no team or position
    expect(r.api.callsTo("POST", invitesPath)).toHaveLength(0);
    expect(r.router.hrefs()).toEqual([]);
  });

  it("[FR-022] a lost response: Retry sends the same id; the replay (no link) is reshared", async () => {
    const device = createFakeDevice();
    const api = newApi(world());
    const r = await open(undefined, api, { device });
    (
      api as unknown as { seasons: { commitThenDropResponse(route: string): void } }
    ).seasons.commitThenDropResponse("createInvite");
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    await press(r, "staff-invite-submit");
    expect(r.queryByTestId("staff-invite-error")).not.toBeNull();
    const first = ((api.callsTo("POST", invitesPath)[0]?.body ?? {}) as { id?: string }).id;
    await press(r, "staff-invite-submit"); // Retry
    const ids = api.callsTo("POST", invitesPath).map((c) => (c.body as { id: string }).id);
    expect(ids).toEqual([first, first]);
    expect(api.callsTo("POST", /\/v1\/admin\/invites\/[^/]+\/reshare$/)).toHaveLength(1);
    expect(device.share.calls).toHaveLength(1);
  });

  it("409 position_taken: refetches, shows who holds it, and keeps what was typed", async () => {
    const w = world();
    const api = newApi(w);
    const r = await open(undefined, api);
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    // Another admin makes Dee head of K-2nd Navy first.
    const s = w.admin?.seasons?.[ORG1]?.find((x) => x.id === SID.fall27);
    const k2 = s?.divisions.flatMap((d) => d.teams).find((t) => t.id === TID(7));
    if (k2) k2.staff = [member(30, "Dee", "Park", "head")];
    api.fail("POST", invitesPath, { status: 409, code: "position_taken" });
    await press(r, "staff-invite-submit");
    expect(textOf(r.byTestId("staff-invite-position-reason"))).toBe("Dee Park is head coach");
    expect(r.byTestId("staff-invite-name").props.value).toBe("Ashley Moore");
    expect(r.router.hrefs()).toEqual([]);
  });

  it("409 role_retired: 'Coach is no longer offered.' with the way back to step 1", async () => {
    const api = newApi(world());
    const r = await open(undefined, api);
    api.fail("POST", invitesPath, { status: 409, code: "role_retired" });
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    await press(r, "staff-invite-submit");
    expect(textOf(r.byTestId("staff-invite-error"))).toContain("Coach is no longer offered.");
  });

  it("409 staff_limit: names the 100-person limit", async () => {
    const api = newApi(world());
    const r = await open(undefined, api);
    api.fail("POST", invitesPath, { status: 409, code: "staff_limit" });
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    await press(r, "staff-invite-submit");
    expect(textOf(r.byTestId("staff-invite-error"))).toContain(
      "An organization can have up to 100 staff and pending staff invites.",
    );
  });

  it("410 with fields.teamId: 'That team was removed. Choose again.' and the form stays", async () => {
    const api = newApi(world());
    const r = await open(undefined, api);
    api.fail("POST", invitesPath, { status: 410, code: "gone", fields: { teamId: "gone" } });
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-head");
    await press(r, "staff-invite-submit");
    expect(allText(r)).toContain("That team was removed. Choose again.");
    expect(r.router.hrefs()).toEqual([]);
  });
});

describe("[nav] Cancel and Back", () => {
  it("[006 fix 3] Back to step 1 asks nothing, even with something typed: step 1 is under this screen", async () => {
    const r = await open();
    await fill(r, "staff-invite-name", "Ash");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });

  it("[006 fix 3] Back keeps the name, contact, team and position for when step 2 opens again", async () => {
    const r = await open();
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-assistant");
    await r.nav.requestBack();
    await r.view.unmount();

    const again = await reopen();
    expect(again.byTestId("staff-invite-name").props.value).toBe("Ashley Moore");
    expect(again.byTestId("admin-invite-contact").props.value).toBe("(210) 555-0142");
    const chosen = teamOptions(again).filter((n) => n.props.accessibilityState?.checked === true);
    expect(chosen.map((n) => rowText(n as never)).join("")).toContain("K–2nd Navy");
    expect(
      again.byTestId("staff-invite-position-assistant").props.accessibilityState?.checked,
    ).toBe(true);
    await again.view.unmount();
  });

  it("[006 fix 3] a lost response, then Back and Next again: the retry sends the same client id (still a replay)", async () => {
    const api = newApi(world());
    (
      api as unknown as { seasons: { commitThenDropResponse(route: string): void } }
    ).seasons.commitThenDropResponse("createInvite");
    const r = await open(undefined, api);
    await fillPerson(r);
    await chooseTeam(r, "K–2nd Navy");
    await press(r, "staff-invite-position-assistant");
    await press(r, "staff-invite-submit");
    expect(r.queryByTestId("staff-invite-error")).not.toBeNull();
    await r.nav.requestBack();
    await r.view.unmount();

    const again = await reopen(undefined, api);
    await press(again, "staff-invite-submit");
    const ids = api.callsTo("POST", invitesPath).map((c) => (c.body as { id: string }).id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it("Cancel with nothing typed leaves at once, to the opener", async () => {
    const r = await open();
    await press(r, "staff-invite-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF_HREF,
    ]);
  });

  it("[006 fix 3] after typing, Cancel asks 'Discard this invite?'; Keep editing stays, Discard leaves and drops the draft", async () => {
    const r = await open();
    await fill(r, "staff-invite-name", "Ash");
    await press(r, "staff-invite-cancel");
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Discard this invite?");
    expect(allText(r)).toContain("What you entered hasn't been saved.");
    await press(r, "discard-cancel");
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toHaveLength(0);
    await press(r, "staff-invite-cancel");
    await press(r, "discard-confirm");
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF_HREF,
    ]);
    await r.view.unmount();
    expect((await reopen()).byTestId("staff-invite-name").props.value).toBe("");
  });

  it("from a preset team there is no step 1 under it: Back asks 'Discard this invite?' once something is typed", async () => {
    const r = await open({
      orgId: ORG1,
      roleKey: "coach",
      seasonId: SID.fall27,
      origin: "team",
      teamId: TID(7),
    });
    await fill(r, "staff-invite-name", "Ash");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("a tab tap leaves without asking, even with something typed", async () => {
    const r = await open();
    await fill(r, "staff-invite-name", "Ash");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[006 fix 3] the draft across step 1 (switching role resets what belongs to the role)", () => {
  const typedDraft = {
    roleKey: "coach",
    inviteId: "11111111-1111-4111-8111-111111111111",
    name: "Ashley Moore",
    kind: "phone" as const,
    contact: "(210) 555-0142",
    seasonId: SID.fall27,
    teamId: TID(7),
    position: "assistant" as const,
  };
  const step1 = () =>
    renderApp(<InviteStep1 />, {
      api: newApi(world()),
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
  const pick = async (r: RenderedApp, label: string) => {
    const opt = r.view
      .getAllByTestId("staff-invite-role-option")
      .find((n) => textOf(n).includes(label));
    if (!opt) throw new Error(`no role ${label}`);
    await userEvent.press(opt);
    await press(r, "staff-invite-next");
  };

  it("choosing another role keeps the name and contact and drops the team, position and client id", async () => {
    const r = await step1();
    saveInviteDraft(ORG1, typedDraft);
    await pick(r, "Team manager");
    expect(getInviteDraft(ORG1)).toEqual({
      ...typedDraft,
      roleKey: "team_manager",
      inviteId: null,
      seasonId: "",
      teamId: "",
      position: null,
    });
  });

  it("choosing the same role again changes nothing", async () => {
    const r = await step1();
    saveInviteDraft(ORG1, typedDraft);
    await pick(r, "Coach");
    expect(getInviteDraft(ORG1)).toEqual(typedDraft);
  });

  it("a draft of another role opens step 2 with the person and an empty team and position", async () => {
    chooseDraftRole(ORG1, "team_manager"); // no draft yet: nothing to carry
    saveInviteDraft(ORG1, {
      ...typedDraft,
      roleKey: "team_manager",
      inviteId: null,
      seasonId: "",
      teamId: "",
      position: null,
    });
    const r = await open({
      orgId: ORG1,
      roleKey: "team_manager",
      seasonId: SID.fall27,
      origin: "staff",
    });
    expect(r.byTestId("staff-invite-name").props.value).toBe("Ashley Moore");
    expect(teamOptions(r).some((n) => n.props.accessibilityState?.checked === true)).toBe(false);
  });

  it("opening step 1 starts a new invite: an earlier draft is dropped", async () => {
    saveInviteDraft(ORG1, typedDraft);
    await step1();
    expect(getInviteDraft(ORG1)).toBeUndefined();
  });
});

itIsAccessibleLargest("[FR-023] [SC-008]", "invite step 2", (v) =>
  open(undefined, newApi(world()), v),
);
itIsAccessibleLargest(
  "[FR-023] [SC-008]",
  "invite step 2, team preset, Head coach unavailable",
  (v) =>
    open(
      { orgId: ORG1, roleKey: "coach", seasonId: SID.fall27, origin: "team", teamId: TID(1) },
      newApi(world()),
      v,
    ),
);
