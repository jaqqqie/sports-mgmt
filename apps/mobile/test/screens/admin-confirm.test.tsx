/**
 * T041 [US2] Confirm admin acceptance: `@/app/(tabs)/admin/[orgId]/confirm/[inviteId]`, params `{ orgId, inviteId }`.
 * US2-2 (any MFA-checked admin sees the accepter's name and sign-in email and who the invite was for, then
 * confirms or rejects), US2-4 (expired acceptance cannot be confirmed), FR-016, FR-027 (row "Confirm admin
 * acceptance": focus the sentence).
 * Ids: admin-confirm-sentence (focus), admin-confirm-button, admin-reject-button, admin-confirm-error, admin-confirm-expired.
 * 006 (US1-6, FR-014, SI-11): a team role says who will join as what on which team; an archived team joins with no team;
 * a taken head place offers "Confirm as assistant" (the body says so) and no plain Confirm; `already_on_team` and
 * `role_retired` leave reject only. Ids: admin-confirm-no-team, -head-taken, -as-assistant, -blocked.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Confirm from "@/app/(tabs)/admin/[orgId]/confirm/[inviteId]";
import { allText, itIsAccessible, itIsAccessibleLargest, newApi, press } from "../_support";
import { AID, adminAcceptance, adminWorld, chargers, pendingInvite } from "../admin-fixtures";
import { harness } from "../fake-api/harness";
import { renderApp } from "../render";
import { role } from "../staff-support";

const world = () =>
  newApi(
    adminWorld([chargers({ openInvites: [pendingInvite({ status: "awaiting_confirmation" })] })], {
      acceptances: { [AID.invite1]: adminAcceptance },
    }),
  );
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<Confirm />, { api: a, params: { orgId: AID.org1, inviteId: AID.invite1 }, ...extra });

describe("[FR-027] [FR-016] the sentence", () => {
  it("focuses the sentence naming who accepted, with their name and sign-in email", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("admin-confirm-sentence");
    const s = JSON.stringify(r.byTestId("admin-confirm-sentence").children);
    expect(s).toContain("Dana Parks");
    expect(s).toContain("dana.parks@example.test");
  });

  it("also says who the invite was for and where it was sent, so a different person stands out", async () => {
    const s = JSON.stringify((await open()).byTestId("admin-confirm-sentence").children);
    expect(s).toContain("Dee Park");
    expect(s).toContain("dee.invited@example.test");
  });

  it("offers Confirm and Reject as labelled buttons", async () => {
    const r = await open();
    expect(r.view.getByRole("button", { name: /confirm/i })).toBeTruthy();
    expect(r.view.getByRole("button", { name: /not who I invited/i })).toBeTruthy();
  });
});

describe("[US2-2] confirm and reject", () => {
  it("Confirm calls the service, refreshes the org and returns to the org page", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "admin-confirm-button");
    expect(a.callsTo("POST", `/v1/admin/invites/${AID.invite1}/confirm`).length).toBe(1);
    expect(a.callsTo("POST", /reject$/)).toEqual([]);
    expect(r.router.wentBack() || /\/admin\/0a000000/.test(r.router.lastHref() ?? "")).toBe(true);
  });

  it("Reject calls reject, not confirm, and returns", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "admin-reject-button");
    expect(a.callsTo("POST", `/v1/admin/invites/${AID.invite1}/reject`).length).toBe(1);
    expect(a.callsTo("POST", /confirm$/)).toEqual([]);
    expect(r.router.wentBack() || /\/admin\/0a000000/.test(r.router.lastHref() ?? "")).toBe(true);
  });
});

describe("[US2-4] errors", () => {
  it("an acceptance that expired (410) cannot be confirmed: says so, buttons go", async () => {
    const a = world();
    a.fail("POST", /confirm$/, { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "admin-confirm-button");
    expect(r.queryByTestId("admin-confirm-expired")).not.toBeNull();
    expect(r.queryByTestId("admin-confirm-button")).toBeNull();
  });

  it("a 410 on load says it expired and does not show the email", async () => {
    const a = newApi(adminWorld([chargers()]));
    const r = await open(a);
    expect(r.queryByTestId("admin-confirm-expired")).not.toBeNull();
    expect(allText(r)).not.toContain("dana.parks@example.test");
  });

  it("a 404 (no longer an admin) goes to Home", async () => {
    const a = world();
    a.fail("GET", /acceptance$/, { status: 404, code: "not_found" }, Infinity);
    const r = await open(a);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });

  it("a 403 mfa_required invalidates the MFA status", async () => {
    const a = world();
    a.fail("GET", /acceptance$/, { status: 403, code: "mfa_required" }, Infinity);
    const r = await renderApp(<Confirm />, {
      api: a,
      params: { orgId: AID.org1, inviteId: AID.invite1 },
    });
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1, adminLeagueCount: 0 });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.adminAcceptance(AID.invite1) });
    await r.settle();
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("offline: banner with Retry", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-confirm-sentence")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "confirm admin acceptance", (v) => open(world(), v));

const COACH = role({
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  permissions: ["own_teams.read"],
});
const teamAcceptance = (
  team: Partial<NonNullable<typeof adminAcceptance.team>> = {},
  position: Partial<NonNullable<typeof adminAcceptance.position>> = {},
): typeof adminAcceptance => ({
  ...adminAcceptance,
  inviteeName: "Ashley Moore",
  role: { key: COACH.key, label: "Coach" },
  team: {
    id: "e1000000-0000-4000-8000-000000000003",
    name: "3rd–4th White",
    seasonName: "Fall 2027",
    usable: true,
    ...team,
  },
  position: {
    key: "head",
    label: "Head coach",
    available: true,
    currentHeadName: null,
    ...position,
  },
});
const teamFake = (acceptance = teamAcceptance()) => ({
  ...adminWorld([chargers({ openInvites: [pendingInvite({ status: "awaiting_confirmation" })] })], {
    acceptances: { [AID.invite1]: acceptance },
  }),
  roles: [COACH],
});
const teamWorld = (acceptance = teamAcceptance()) => newApi(teamFake(acceptance));
const confirmPath = `/v1/admin/invites/${AID.invite1}/confirm`;

describe("[US1-6] a team-role acceptance", () => {
  it("says who will join as what, on which team, in which season", async () => {
    const r = await open(teamWorld());
    expect(r.focus.testID()).toBe("admin-confirm-sentence");
    const s = JSON.stringify(r.byTestId("admin-confirm-sentence").children);
    expect(s).toContain("Dana Parks will join as head coach of 3rd–4th White (Fall 2027).");
    expect(s).toContain("dana.parks@example.test");
    expect(s).toContain("Ashley Moore");
    expect(allText(r)).not.toMatch(/second sign-in step/);
  });

  it("an assistant place reads 'an assistant on …'", async () => {
    const r = await open(teamWorld(teamAcceptance({}, { key: "assistant", label: "Assistant" })));
    expect(JSON.stringify(r.byTestId("admin-confirm-sentence").children)).toContain(
      "Dana Parks will join as an assistant on 3rd–4th White (Fall 2027).",
    );
  });

  it("Confirm sends no override and refreshes the staff views and the seasons", async () => {
    const a = teamWorld();
    const r = await open(a);
    r.queryClient.setQueryData(["admin", "orgs", AID.org1, "staff", "default"], { stale: false });
    await press(r, "admin-confirm-button");
    const body = a.callsTo("POST", confirmPath)[0]?.body;
    expect(body ?? null).toBeNull();
    expect(
      r.queryClient.getQueryState(["admin", "orgs", AID.org1, "staff", "default"])?.isInvalidated,
    ).toBe(true);
  });

  it("an archived team: 'was archived … will join with no team', Confirm still works", async () => {
    const r = await open(teamWorld(teamAcceptance({ usable: false })));
    expect(JSON.stringify(r.byTestId("admin-confirm-no-team").children)).toBe(
      JSON.stringify(["3rd–4th White was archived. Dana Parks will join with no team."]),
    );
    expect(r.queryByTestId("admin-confirm-button")).not.toBeNull();
    expect(JSON.stringify(r.byTestId("admin-confirm-sentence").children)).not.toContain(
      "will join as",
    );
  });
});

describe("[FR-014] the head place filled after the invite was accepted", () => {
  const taken = () => teamAcceptance({}, { available: false, currentHeadName: "Luis Ortega" });

  it("says who is head, hides plain Confirm, offers Confirm as assistant and reject", async () => {
    const r = await open(teamWorld(taken()));
    expect(JSON.stringify(r.byTestId("admin-confirm-head-taken").children)).toContain(
      "Luis Ortega is now head coach of 3rd–4th White.",
    );
    expect(r.queryByTestId("admin-confirm-button")).toBeNull();
    expect(r.view.getByRole("button", { name: "Confirm as assistant" })).toBeTruthy();
    expect(r.queryByTestId("admin-reject-button")).not.toBeNull();
  });

  it("Confirm as assistant sends position: assistant", async () => {
    const a = teamWorld(taken());
    const r = await open(a);
    await press(r, "admin-confirm-as-assistant");
    expect(a.callsTo("POST", confirmPath)[0]?.body).toEqual({ position: "assistant" });
  });

  it("409 position_taken (taken between load and tap): refetches and shows the head-taken state", async () => {
    const fake = teamFake();
    const w = newApi(fake);
    const r = await open(w);
    w.fail("POST", /confirm$/, { status: 409, code: "position_taken" });
    // Another admin confirmed someone as head first: the acceptance as it is now.
    if (fake.admin) fake.admin.acceptances[AID.invite1] = taken();
    await press(r, "admin-confirm-button");
    expect(r.queryByTestId("admin-confirm-error")).toBeNull();
    expect(r.queryByTestId("admin-confirm-head-taken")).not.toBeNull();
    expect(r.queryByTestId("admin-confirm-as-assistant")).not.toBeNull();
  });

  it("reject works from the head-taken state", async () => {
    const a = teamWorld(taken());
    const r = await open(a);
    await press(r, "admin-reject-button");
    expect(a.callsTo("POST", /reject$/)).toHaveLength(1);
  });
});

describe("[SI-11] refusals leave reject only", () => {
  it("409 already_on_team: names them and the team; no Confirm", async () => {
    const a = teamWorld();
    a.fail("POST", /confirm$/, { status: 409, code: "already_on_team" });
    const r = await open(a);
    await press(r, "admin-confirm-button");
    expect(JSON.stringify(r.byTestId("admin-confirm-blocked").children)).toContain(
      "Dana Parks is already on 3rd–4th White.",
    );
    expect(r.queryByTestId("admin-confirm-button")).toBeNull();
    expect(r.queryByTestId("admin-reject-button")).not.toBeNull();
  });

  it("409 role_retired: 'Coach is no longer offered.' and reject only", async () => {
    const a = teamWorld();
    a.fail("POST", /confirm$/, { status: 409, code: "role_retired" });
    const r = await open(a);
    await press(r, "admin-confirm-button");
    expect(JSON.stringify(r.byTestId("admin-confirm-blocked").children)).toContain(
      "Coach is no longer offered.",
    );
    expect(r.queryByTestId("admin-confirm-button")).toBeNull();
    expect(r.queryByTestId("admin-reject-button")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "confirm a coach", (v) => open(teamWorld(), v));
itIsAccessible("[FR-026] [SC-007]", "confirm a coach, head place taken", (v) =>
  open(teamWorld(teamAcceptance({}, { available: false, currentHeadName: "Luis Ortega" })), v),
);

describe("[006 fix 2] the wording follows the role (isAdmin, needsMfa, label)", () => {
  const withRole = (r: ReturnType<typeof role>, acceptance = teamAcceptance()) =>
    newApi({ ...teamFake(acceptance), roles: [r] });

  it("a coach: 'Confirm coach' / 'Confirm new coach', and 'They join …' with no second step", async () => {
    const r = await open(withRole(COACH));
    expect(harness.title).toBe("Confirm coach");
    expect(allText(r)).toContain("Confirm new coach");
    expect(allText(r)).toContain("They join Boerne Youth Chargers once you do.");
    expect(allText(r)).not.toMatch(/become an admin|second sign-in|Confirm new admin/);
  });

  it("a non-admin role that needs a second step says so, in its own label", async () => {
    const scorer = role({ key: "scorer", label: "Scorekeeper", needsMfa: true, isAdmin: false });
    const r = await open(
      withRole(scorer, { ...teamAcceptance(), role: { key: scorer.key, label: "Scorekeeper" } }),
    );
    expect(harness.title).toBe("Confirm scorekeeper");
    expect(allText(r)).toContain("Confirm new scorekeeper");
    expect(allText(r)).toContain(
      "They join Boerne Youth Chargers once you do, and set up their own second sign-in step.",
    );
  });

  it("an admin role keeps 002's words exactly", async () => {
    const admin = role({
      key: "org_admin",
      label: "Admin",
      isAdmin: true,
      needsMfa: true,
      scope: "org",
    });
    const r = await open(withRole(admin, adminAcceptance));
    expect(harness.title).toBe("Confirm admin");
    expect(allText(r)).toContain("Confirm new admin");
    expect(allText(r)).toContain(
      "They become an admin of Boerne Youth Chargers once you do, and set up their own second sign-in step.",
    );
  });

  it("'Confirm as …' uses the role's own assistant label, and is not offered without the role's definition", async () => {
    const lead = role({
      key: "coach",
      label: "Coach",
      positions: { head: "Lead", assistant: "Helper" },
    });
    const taken = teamAcceptance(
      {},
      { label: "Lead", available: false, currentHeadName: "Luis Ortega" },
    );
    const r = await open(withRole(lead, taken));
    expect(r.view.getByRole("button", { name: "Confirm as helper" })).toBeTruthy();
    expect(allText(r)).toContain("Luis Ortega is now lead of 3rd–4th White.");

    const none = await open(newApi({ ...teamFake(taken), roles: [] }));
    expect(none.queryByTestId("admin-confirm-as-assistant")).toBeNull();
    expect(none.queryByTestId("admin-reject-button")).not.toBeNull();
  });
});

itIsAccessibleLargest("[FR-026] [SC-007]", "confirm admin acceptance", (v) => open(world(), v));
itIsAccessibleLargest("[FR-026] [SC-007]", "confirm a coach", (v) => open(teamWorld(), v));
itIsAccessibleLargest("[FR-026] [SC-007]", "confirm a coach, head place taken", (v) =>
  open(teamWorld(teamAcceptance({}, { available: false, currentHeadName: "Luis Ortega" })), v),
);
