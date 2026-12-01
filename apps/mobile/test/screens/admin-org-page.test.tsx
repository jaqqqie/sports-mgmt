/**
 * T041 [US2] Org page 5A: `@/app/(tabs)/admin/[orgId]/index`, params `{ orgId }` (one scroll: Admins card, then
 * Activity card). US1-7 (org name, league, admins, "pending" invites, activity), US2-1 (invite button, limit),
 * US2-3 (Share again / Revoke on a pending invite row), SI-8 (second step shown per admin), FR-022 (activity
 * in plain language, never contact values), FR-018 (limit of 10), FR-027 (row "Org page": focus the org name
 * heading), US2-5 removed-while-open (404 -> "You're no longer an admin of <org>." and Kids).
 * Ids: org-name-heading, org-league, org-admins-card, org-admin-row-<membershipId>, org-invite-row-<inviteId>,
 * org-invite-button, org-invite-limit, org-activity-card, org-activity-title, org-activity-item-<id>,
 * org-activity-see-all, org-invite-share-again, org-invite-revoke, org-invite-revoke-confirm.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import { allText, itIsAccessible, newApi, press } from "../_support";
import {
  AID,
  adminMe,
  adminWorld,
  aliceRow,
  chargers,
  chargersAtLimit,
  colts,
  halRow,
  pendingInvite,
  pressRow,
  rowByLabel,
} from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";

const api = (org = chargers()) => newApi(adminWorld([org, colts()]));
const open = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<OrgPage />, { api: a, params: { orgId: AID.org1 }, ...extra });

describe("[FR-027] [US1-7] what the org page shows", () => {
  it("focuses the org name heading and shows the league", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("org-name-heading");
    expect(JSON.stringify(r.byTestId("org-name-heading").children)).toContain(
      "Boerne Youth Chargers",
    );
    expect(JSON.stringify(r.byTestId("org-league").children)).toContain("HCYFL");
  });

  it("lists the admins, marks you, and says whether each has set up the second step (SI-8)", async () => {
    const r = await open(
      api(chargers({ admins: [aliceRow, { ...halRow, secondStep: "not_set_up" }] })),
    );
    const card = JSON.stringify(r.byTestId("org-admins-card").children);
    expect(card).toContain("Alice Rivera (you)");
    expect(card).toContain("Hal Okafor");
    expect(JSON.stringify(rowByLabel(r, "org-admin-row", /Hal/).props.accessibilityLabel)).toMatch(
      /not set up/i,
    );
    expect(
      JSON.stringify(rowByLabel(r, "org-admin-row", /Alice/).props.accessibilityLabel),
    ).not.toMatch(/not set up/i);
  });

  it("an admin row opens the admin detail", async () => {
    const r = await open();
    await pressRow(r, "org-admin-row", /Hal/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/admins/${AID.mHal}`);
  });

  it("shows open invites in the admin list: 'Invited, pending' and 'Accepted, tap to confirm'", async () => {
    const r = await open(
      api(
        chargers({
          openInvites: [
            pendingInvite(),
            pendingInvite({
              inviteId: AID.invite2,
              inviteeName: "Dana Parks",
              status: "awaiting_confirmation",
            }),
          ],
        }),
      ),
    );
    expect(allText(r)).toContain("Invited, pending");
    expect(
      JSON.stringify(rowByLabel(r, "org-invite-row", /Dana/).props.accessibilityLabel),
    ).toMatch(/Accepted, tap to confirm/);
  });

  it("an accepted invite opens the confirm screen", async () => {
    const r = await open(
      api(chargers({ openInvites: [pendingInvite({ status: "awaiting_confirmation" })] })),
    );
    await pressRow(r, "org-invite-row", /Dee/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/confirm/${AID.invite1}`);
  });
});

describe("[US2-1] [FR-018] invite a co-admin", () => {
  it("the button opens the invite screen", async () => {
    const r = await open();
    await press(r, "org-invite-button");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/invite`);
  });

  it("at 10 admins plus invites the button is disabled and the limit is explained", async () => {
    const r = await open(api(chargersAtLimit()));
    expect(r.byTestId("org-invite-button").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(JSON.stringify(r.byTestId("org-invite-limit").children)).toMatch(/up to 10 admins/);
    await press(r, "org-invite-button");
    expect(r.router.lastHref()).toBeNull();
  });
});

describe("[US1-5] [FR-011] backup admin card", () => {
  const soleAdmin = (over: Record<string, unknown> = {}) =>
    api(chargers({ admins: [aliceRow], ...over }));

  it("one admin and no open invite: the card asks for a backup admin", async () => {
    const r = await open(soleAdmin());
    expect(r.queryByTestId("org-backup-admin-card")).not.toBeNull();
    expect(allText(r)).toContain("Add a backup admin so you're never locked out.");
    expect(allText(r)).toContain("Invite an admin");
  });

  it("two admins: no card", async () => {
    const r = await open();
    expect(r.queryByTestId("org-backup-admin-card")).toBeNull();
  });

  it.each([
    ["a pending invite", "pending" as const],
    ["an accepted invite waiting for confirmation", "awaiting_confirmation" as const],
  ])("one admin and %s: no card", async (_n, status) => {
    const r = await open(soleAdmin({ openInvites: [pendingInvite({ status })] }));
    expect(r.queryByTestId("org-backup-admin-card")).toBeNull();
  });

  it("'Invite an admin' opens the invite screen", async () => {
    const r = await open(soleAdmin());
    await press(r, "org-backup-admin-invite");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/invite`);
  });
});

describe("[US2-3] invite row actions (action sheet)", () => {
  const withInvite = () => api(chargers({ openInvites: [pendingInvite()] }));

  it("tapping a pending invite opens a sheet with Share again and Revoke", async () => {
    const r = await open(withInvite());
    await pressRow(r, "org-invite-row", /Dee/);
    expect(r.queryByTestId("org-invite-share-again")).not.toBeNull();
    expect(r.queryByTestId("org-invite-revoke")).not.toBeNull();
  });

  it("Share again makes a new link and opens the share sheet with it; the link can be copied", async () => {
    const a = withInvite();
    const device = createFakeDevice();
    const r = await open(a, { device });
    await pressRow(r, "org-invite-row", /Dee/);
    await press(r, "org-invite-share-again");
    expect(a.callsTo("POST", `/v1/admin/invites/${AID.invite1}/reshare`).length).toBe(1);
    expect(device.share.calls.length).toBe(1);
    expect(device.share.calls[0]?.message).toMatch(/https:\/\/\S+\/a#t=[A-Za-z0-9_-]{43}/);
    await press(r, "admin-invite-copy-link");
    expect(device.clipboard.text).toMatch(/\/a#t=/);
  });

  it("Revoke asks first, then revokes and the row goes", async () => {
    const a = withInvite();
    const r = await open(a);
    await pressRow(r, "org-invite-row", /Dee/);
    await press(r, "org-invite-revoke");
    expect(a.callsTo("POST", `/v1/admin/invites/${AID.invite1}/revoke`)).toEqual([]);
    await press(r, "org-invite-revoke-confirm");
    expect(a.callsTo("POST", `/v1/admin/invites/${AID.invite1}/revoke`).length).toBe(1);
    expect(r.view.queryAllByTestId("org-invite-row")).toEqual([]);
  });

  it("an invite that is no longer pending (410) says so", async () => {
    const a = withInvite();
    a.fail("POST", `/v1/admin/invites/${AID.invite1}/reshare`, {
      status: 410,
      code: "invite_invalid",
    });
    const r = await open(a);
    await pressRow(r, "org-invite-row", /Dee/);
    await press(r, "org-invite-share-again");
    expect(allText(r)).toMatch(/no longer pending/i);
  });
});

describe("[FR-022] activity card", () => {
  it("shows the latest items as plain sentences, newest first, with See all", async () => {
    const r = await open();
    const card = JSON.stringify(r.byTestId("org-activity-card").children);
    expect(card).toContain("Hal Okafor invited Dee Park to be an admin");
    expect(card).toContain("You set up a second sign-in step with a passkey");
    expect(card).toContain("The Sports app team joined as an admin");
    expect(card).not.toContain("undefined");
    await press(r, "org-activity-see-all");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/activity`);
    // [FR-027] "See all" pushes on the stack, so Back returns to this page where it was left.
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("with no activity there is a note and no See all", async () => {
    const r = await open(api(chargers({ activity: [] })));
    expect(r.queryByTestId("org-activity-see-all")).toBeNull();
    expect(allText(r)).toMatch(/Nothing has changed yet/);
  });
});

describe("[US2-5] removed while open, and the gate", () => {
  it("a 404 on first load says you're no longer an admin of this organization and goes to Kids", async () => {
    const a = api();
    a.fail("GET", `/v1/admin/orgs/${AID.org1}`, { status: 404, code: "not_found" }, Infinity);
    const r = await open(a);
    expect(r.announcements).toContain("You're no longer an admin of this organization.");
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
  });

  it("a 404 later uses the org's name, refreshes me and the org list (the Admin tab can go)", async () => {
    const a = api();
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.me, adminMe());
    r.queryClient.setQueryData(queryKeys.adminOrgs, { orgs: [] });
    a.fail("GET", `/v1/admin/orgs/${AID.org1}`, { status: 404, code: "not_found" }, Infinity);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.org(AID.org1) });
    await r.settle();
    expect(r.announcements).toContain("You're no longer an admin of Boerne Youth Chargers.");
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
    expect(r.queryClient.getQueryState(queryKeys.me)?.isInvalidated).toBe(true);
    expect(r.queryClient.getQueryState(queryKeys.adminOrgs)?.isInvalidated).toBe(true);
  });

  it("dropping one org's queries keeps the org list and another org's queries", async () => {
    const r = await open();
    r.queryClient.setQueryData(queryKeys.adminOrgs, { orgs: [] });
    r.queryClient.setQueryData(queryKeys.org(AID.org2), { id: AID.org2 });
    r.queryClient.removeQueries({ queryKey: queryKeys.org(AID.org1) });
    expect(r.queryClient.getQueryData(queryKeys.adminOrgs)).toEqual({ orgs: [] });
    expect(r.queryClient.getQueryData(queryKeys.org(AID.org2))).toEqual({ id: AID.org2 });
    await r.queryClient.invalidateQueries({ queryKey: queryKeys.adminOrgs });
    expect(r.queryClient.getQueryState(queryKeys.org(AID.org2))?.isInvalidated).toBe(false);
  });

  it("a 403 mfa_required invalidates the MFA status so the gate reappears", async () => {
    const a = api();
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1 });
    a.fail("GET", `/v1/admin/orgs/${AID.org1}`, { status: 403, code: "mfa_required" }, Infinity);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.org(AID.org1) });
    await r.settle();
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("[FR-027] offline after the page loaded: the page stays, no 'no longer an admin', no sign-out", async () => {
    const a = api();
    const r = await open(a);
    a.setOffline(true);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.org(AID.org1) });
    await r.settle();
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
    expect(r.router.lastHref()).not.toBe("/(tabs)/kids");
    expect(r.announcements.join(" ")).not.toMatch(/no longer an admin/);
  });

  it("offline: banner with Retry, then the page", async () => {
    const a = api();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("org-name-heading")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "org page", (v) =>
  open(api(chargers({ openInvites: [pendingInvite()] })), v),
);

itIsAccessible("[FR-026] [SC-007]", "org page with the backup admin card", (v) =>
  open(api(chargers({ admins: [aliceRow] })), v),
);
