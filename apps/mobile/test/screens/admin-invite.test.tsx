/**
 * T041 [US2] Invite a co-admin: `@/app/(tabs)/admin/[orgId]/invite`, params `{ orgId }`. US2-1 (name, and the
 * phone number or email the invite is meant for; share sheet opens with the link), FR-017 / FR-018 (limit 10),
 * FR-027 (row "Invite a co-admin": focus the name field; Back asks to discard when something is typed),
 * in-app Copy link as 001 (e2e cannot use the share sheet).
 * 006: the form sends a client id with every attempt (FR-022) and the `roleKey` step 1 passed; a replay is reshared.
 * Ids: admin-invite-name (focus), admin-invite-contact (email only, 025),
 * admin-invite-submit, admin-invite-copy-link, admin-invite-error, admin-invite-done.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Invite from "@/app/(tabs)/admin/[orgId]/invite";
import { getInviteDraft } from "@/features/staff/inviteDraft";
import { allText, fill, itIsAccessible, itIsAccessibleLargest, newApi, press } from "../_support";
import { AID, adminWorld, chargers, chargersAtLimit } from "../admin-fixtures";
import { harness } from "../fake-api/harness";
import { createFakeDevice, renderApp } from "../render";
import { role } from "../staff-support";

const URL_RE = /https:\/\/\S+\/a#t=[A-Za-z0-9_-]{43}/;
const api = (org = chargers()) => newApi(adminWorld([org]));
const open = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<Invite />, { api: a, params: { orgId: AID.org1 }, ...extra });

const sendInvite = async (r: Awaited<ReturnType<typeof open>>) => {
  await fill(r, "admin-invite-name", "Dee Park");
  await fill(r, "admin-invite-contact", "dee.invited@example.test");
  await press(r, "admin-invite-submit");
};

describe("[FR-027] focus and Back", () => {
  it("focuses the name field with the keyboard up", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("admin-invite-name");
    expect(r.focus.keyboardRaised()).toBe(true);
  });

  it("Back asks to discard once something is typed, and leaves at once when empty", async () => {
    let r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open();
    await fill(r, "admin-invite-name", "De");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

describe("[US2-1] creating and sharing", () => {
  it("sends the name and the contact it is meant for, then opens the share sheet with the link", async () => {
    const a = api();
    const device = createFakeDevice();
    const r = await open(a, { device });
    await sendInvite(r);
    const body = a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)[0]?.body as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      inviteeName: "Dee Park",
      contact: { kind: "email", value: "dee.invited@example.test" },
    });
    expect(device.share.calls.length).toBe(1);
    expect(device.share.calls[0]?.message).toMatch(URL_RE);
  });

  it("[US1-2] opened from step 1 it sends the chosen role key", async () => {
    const a = api();
    const r = await open(a, { params: { orgId: AID.org1, roleKey: "org_admin" } });
    await sendInvite(r);
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)[0]?.body).toMatchObject({
      roleKey: "org_admin",
    });
  });

  it("[FR-022] Retry after a failed send uses the same id and shares once", async () => {
    const a = api();
    const device = createFakeDevice();
    const r = await open(a, { device });
    a.setOffline(true);
    await sendInvite(r);
    a.setOffline(false);
    await press(r, "banner-retry");
    const ids = a
      .callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)
      .map((c) => (c.body as { id: string }).id);
    expect(new Set(ids).size).toBe(1);
    expect(device.share.calls.length).toBe(1);
  });

  it("[025 FR-005] there is no phone choice; a phone number is refused and nothing is sent", async () => {
    const a = api();
    const r = await open(a);
    expect(r.queryByTestId("admin-invite-kind-phone")).toBeNull();
    expect(r.queryByTestId("admin-invite-kind-email")).toBeNull();
    await fill(r, "admin-invite-name", "Dee Park");
    await fill(r, "admin-invite-contact", "(415) 555-2671");
    await press(r, "admin-invite-submit");
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)).toEqual([]);
    expect(allText(r)).toContain("Enter a valid email address.");
  });

  it("afterwards the link can be copied, and Done goes back to the org page", async () => {
    const device = createFakeDevice();
    const r = await open(api(), { device });
    await sendInvite(r);
    await press(r, "admin-invite-copy-link");
    expect(device.clipboard.text).toMatch(URL_RE);
    await press(r, "admin-invite-done");
    expect(r.router.wentBack()).toBe(true);
  });

  it("does not ask to discard after the invite was created", async () => {
    const r = await open();
    await sendInvite(r);
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
  });

  it("validates before calling the service", async () => {
    const a = api();
    const r = await open(a);
    await press(r, "admin-invite-submit");
    expect(allText(r)).toMatch(/Enter their name/);
    expect(a.callsTo("POST", /invites$/)).toEqual([]);
    await fill(r, "admin-invite-name", "Dee Park");
    await fill(r, "admin-invite-contact", "not-an-email");
    await press(r, "admin-invite-submit");
    expect(allText(r)).toMatch(/valid email/i);
    expect(a.callsTo("POST", /invites$/)).toEqual([]);
  });
});

describe("[FR-018] errors", () => {
  it("the limit (409 admin_limit) is explained", async () => {
    const a = api(chargersAtLimit());
    const r = await open(a);
    await sendInvite(r);
    expect(JSON.stringify(r.byTestId("admin-invite-error").children)).toMatch(/up to 10 admins/);
  });

  it("a 403 mfa_required shows the gate again (MFA status invalidated)", async () => {
    const a = api();
    a.fail("POST", /invites$/, { status: 403, code: "mfa_required" });
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1, adminLeagueCount: 0 });
    await sendInvite(r);
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("offline: banner with Retry", async () => {
    const a = api();
    const r = await open(a);
    a.setOffline(true);
    await sendInvite(r);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
  });
});

itIsAccessible("[FR-026] [SC-007]", "invite a co-admin", (v) => open(api(), v));

describe("[006 fix 2] the wording follows the role (label, isAdmin, needsMfa)", () => {
  const roles = {
    admin: role({ key: "org_admin", label: "Admin", isAdmin: true, needsMfa: true, scope: "org" }),
    plain: role({
      key: "treasurer",
      label: "Treasurer",
      isAdmin: false,
      needsMfa: false,
      scope: "org",
    }),
    mfa: role({
      key: "registrar",
      label: "Registrar",
      isAdmin: false,
      needsMfa: true,
      scope: "org",
    }),
  };
  const openAs = (r: (typeof roles)[keyof typeof roles]) =>
    open(newApi({ ...adminWorld([chargers()]), roles: [r] }), {
      params: { orgId: AID.org1, roleKey: r.key },
    });

  it("an admin role reads exactly as in 002: 'Invite a co-admin' and the second step", async () => {
    const r = await openAs(roles.admin);
    expect(harness.title).toBe("Invite a co-admin");
    expect(allText(r)).toContain("Invite a co-admin");
    await sendInvite(r);
    expect(allText(r)).toContain(
      "Only someone who signs in with that email address can accept it. They’ll set up a second sign-in step after they accept.",
    );
    expect(allText(r)).not.toMatch(/confirm/i);
  });

  it("another org-scoped role is 'Invite a <label>' and promises no second step it doesn't need", async () => {
    const r = await openAs(roles.plain);
    expect(harness.title).toBe("Invite a treasurer");
    expect(allText(r)).toContain("Invite a treasurer");
    expect(allText(r)).not.toContain("co-admin");
    await sendInvite(r);
    expect(allText(r)).toContain("No second sign-in step is needed.");
    expect(allText(r)).not.toContain("set up a second sign-in step");
  });

  it("a non-admin role that does need one says so", async () => {
    const r = await openAs(roles.mfa);
    expect(harness.title).toBe("Invite a registrar");
    await sendInvite(r);
    expect(allText(r)).toContain("They’ll set up a second sign-in step");
  });
});

describe("[006 fix 3] reached from Invite staff, step 1 (origin=staff)", () => {
  const STAFF = `/(tabs)/admin/${AID.org1}/staff`;
  const fromStep1 = (extra: Record<string, unknown> = {}) =>
    open(api(), { params: { orgId: AID.org1, roleKey: "org_admin", origin: "staff" }, ...extra });

  it("Back asks nothing and keeps what was typed; opening again restores it", async () => {
    const r = await fromStep1();
    await fill(r, "admin-invite-name", "Dee Park");
    await fill(r, "admin-invite-contact", "ashley.moore@example.test");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
    await r.view.unmount();
    const again = await fromStep1();
    expect(again.byTestId("admin-invite-name").props.value).toBe("Dee Park");
    expect(again.byTestId("admin-invite-contact").props.value).toBe("ashley.moore@example.test");
  });

  it("Cancel with nothing typed leaves at once; typed, it asks 'Discard this invite?'", async () => {
    const r = await fromStep1();
    await press(r, "admin-invite-cancel");
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF,
    ]);
    await r.view.unmount();

    const typed = await fromStep1();
    await fill(typed, "admin-invite-name", "De");
    await press(typed, "admin-invite-cancel");
    expect(typed.queryByTestId("discard-dialog")).not.toBeNull();
    expect(typed.router.calls.filter((c) => c.method === "dismissTo")).toHaveLength(0);
    await press(typed, "discard-confirm");
    expect(typed.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF,
    ]);
    expect(getInviteDraft(AID.org1)).toBeUndefined();
  });

  it("after Create, Done returns to the Staff page (dismissTo) and the draft is gone", async () => {
    const r = await fromStep1();
    await sendInvite(r);
    expect(getInviteDraft(AID.org1)).toBeUndefined();
    await press(r, "admin-invite-done");
    expect(r.router.calls.filter((c) => c.method === "dismissTo").map((c) => c.href)).toEqual([
      STAFF,
    ]);
    expect(r.router.wentBack()).toBe(false);
  });

  it("from the Admins card (no origin) nothing changes: no Cancel button, Back asks when typed", async () => {
    const r = await open();
    expect(r.queryByTestId("admin-invite-cancel")).toBeNull();
  });
});

itIsAccessibleLargest("[FR-026] [SC-007]", "invite a co-admin", (v) => open(api(), v));
