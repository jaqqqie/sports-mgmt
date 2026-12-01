/**
 * T041 [US2] Invite a co-admin: `@/app/(tabs)/admin/[orgId]/invite`, params `{ orgId }`. US2-1 (name, and the
 * phone number or email the invite is meant for; share sheet opens with the link), FR-017 / FR-018 (limit 10),
 * FR-027 (row "Invite a co-admin": focus the name field; Back asks to discard when something is typed),
 * in-app Copy link as 001 (e2e cannot use the share sheet).
 * Ids: admin-invite-name (focus), admin-invite-kind-email, admin-invite-kind-phone, admin-invite-contact,
 * admin-invite-submit, admin-invite-copy-link, admin-invite-error, admin-invite-done.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Invite from "@/app/(tabs)/admin/[orgId]/invite";
import { allText, fill, itIsAccessible, newApi, press } from "../_support";
import { AID, adminWorld, chargers, chargersAtLimit } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";

const URL_RE = /https:\/\/\S+\/a#t=[A-Za-z0-9_-]{43}/;
const api = (org = chargers()) => newApi(adminWorld([org]));
const open = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<Invite />, { api: a, params: { orgId: AID.org1 }, ...extra });

const sendInvite = async (r: Awaited<ReturnType<typeof open>>) => {
  await fill(r, "admin-invite-name", "Dee Park");
  await press(r, "admin-invite-kind-email");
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
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)[0]?.body).toEqual({
      inviteeName: "Dee Park",
      contact: { kind: "email", value: "dee.invited@example.test" },
    });
    expect(device.share.calls.length).toBe(1);
    expect(device.share.calls[0]?.message).toMatch(URL_RE);
  });

  it("a phone number is sent in E.164", async () => {
    const a = api();
    const r = await open(a);
    await fill(r, "admin-invite-name", "Dee Park");
    await press(r, "admin-invite-kind-phone");
    await fill(r, "admin-invite-contact", "(415) 555-2671");
    await press(r, "admin-invite-submit");
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/invites`)[0]?.body).toMatchObject({
      contact: { kind: "phone", value: "+14155552671" },
    });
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
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1 });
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
