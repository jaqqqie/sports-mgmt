/**
 * T041 [US2/US3] Admin detail: `@/app/(tabs)/admin/[orgId]/admins/[membershipId]`, params `{ orgId, membershipId }`.
 * US2-5 (remove, with confirmation), US2-6 (leave, with confirmation), US2-7 (last admin refused with an
 * explanation), US3-3 (reset the second step of a co-admin who lost their phone), SI-8, FR-027 (row "Admin
 * detail": focus the admin's name heading; Back returns to the org page).
 * Ids: admin-detail-name (focus), admin-detail-second-step, admin-detail-reset(-confirm), admin-detail-remove(-confirm),
 * admin-detail-leave(-confirm), admin-detail-error.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Detail from "@/app/(tabs)/admin/[orgId]/admins/[membershipId]";
import { getGoneNotice, setGoneNotice } from "@/features/admin/goneNotice";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { AID, adminWorld, aliceRow, chargers, halRow } from "../admin-fixtures";
import { renderApp } from "../render";

const api = (org = chargers()) => newApi(adminWorld([org]));
const openHal = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<Detail />, { api: a, params: { orgId: AID.org1, membershipId: AID.mHal }, ...extra });
const openMe = (a = api(), extra: Record<string, unknown> = {}) =>
  renderApp(<Detail />, {
    api: a,
    params: { orgId: AID.org1, membershipId: AID.mAlice },
    ...extra,
  });

describe("[FR-027] another admin", () => {
  it("focuses the admin's name heading and shows the second-step state", async () => {
    const r = await openHal();
    expect(r.focus.testID()).toBe("admin-detail-name");
    expect(JSON.stringify(r.byTestId("admin-detail-name").children)).toContain("Hal Okafor");
    expect(JSON.stringify(r.byTestId("admin-detail-second-step").children)).toMatch(/set up/i);
  });

  it("offers Reset and Remove, and no Leave", async () => {
    const r = await openHal();
    expect(r.queryByTestId("admin-detail-reset")).not.toBeNull();
    expect(r.queryByTestId("admin-detail-remove")).not.toBeNull();
    expect(r.queryByTestId("admin-detail-leave")).toBeNull();
  });

  it("no Reset when the admin has not set up the second step", async () => {
    const org = chargers({
      admins: [aliceRow, { ...halRow, secondStep: "not_set_up" }],
    });
    const r = await openHal(api(org));
    expect(JSON.stringify(r.byTestId("admin-detail-second-step").children)).toMatch(/not set up/i);
    expect(r.queryByTestId("admin-detail-reset")).toBeNull();
  });
});

describe("[US3-3] reset the second step", () => {
  it("asks first, explains what happens, then resets and returns to the org page", async () => {
    const a = api();
    const r = await openHal(a);
    await press(r, "admin-detail-reset");
    expect(a.callsTo("POST", /reset-mfa$/)).toEqual([]);
    expect(allText(r)).toMatch(/Hal/);
    await press(r, "admin-detail-reset-confirm");
    expect(
      a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/admins/${AID.mHal}/reset-mfa`).length,
    ).toBe(1);
    expect(r.router.wentBack()).toBe(true);
  });

  it("cancel does nothing", async () => {
    const a = api();
    const r = await openHal(a);
    await press(r, "admin-detail-reset");
    await press(r, "admin-detail-reset-cancel");
    expect(a.callsTo("POST", /reset-mfa$/)).toEqual([]);
    expect(r.queryByTestId("admin-detail-reset-dialog")).toBeNull();
  });
});

describe("[US2-5] remove", () => {
  it("asks first, then removes and returns to the org page", async () => {
    const a = api();
    const r = await openHal(a);
    await press(r, "admin-detail-remove");
    expect(a.callsTo("POST", /remove$/)).toEqual([]);
    await press(r, "admin-detail-remove-confirm");
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/admins/${AID.mHal}/remove`).length).toBe(
      1,
    );
    expect(r.router.wentBack()).toBe(true);
  });

  it("an org that would be left without an admin (409 last_admin) explains it", async () => {
    const a = api();
    a.fail("POST", /remove$/, { status: 409, code: "last_admin" });
    const r = await openHal(a);
    await press(r, "admin-detail-remove");
    await press(r, "admin-detail-remove-confirm");
    expect(JSON.stringify(r.byTestId("admin-detail-error").children)).toMatch(
      /needs at least one admin\. Ask the Sports app team for help\./,
    );
    expect(r.router.wentBack()).toBe(false);
  });
});

describe("[US2-6] leave", () => {
  it("my own detail has Leave and no Remove or Reset", async () => {
    const r = await openMe();
    expect(JSON.stringify(r.byTestId("admin-detail-name").children)).toContain("Alice Rivera");
    expect(r.queryByTestId("admin-detail-leave")).not.toBeNull();
    expect(r.queryByTestId("admin-detail-remove")).toBeNull();
    expect(r.queryByTestId("admin-detail-reset")).toBeNull();
  });

  it("asks first, then leaves and lands on Home when no other admin role remains", async () => {
    const a = api();
    const r = await openMe(a);
    await press(r, "admin-detail-leave");
    expect(a.callsTo("POST", /leave$/)).toEqual([]);
    await press(r, "admin-detail-leave-confirm");
    expect(a.callsTo("POST", `/v1/admin/orgs/${AID.org1}/leave`).length).toBe(1);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.announcements.join(" ")).toMatch(/You left Boerne Youth Chargers/);
  });

  it("the sole admin still sees Leave; the service refuses with an explanation (US2-7)", async () => {
    const org = chargers({ admins: [aliceRow] });
    const r = await openMe(api(org));
    await press(r, "admin-detail-leave");
    await press(r, "admin-detail-leave-confirm");
    expect(allText(r)).toMatch(/needs at least one admin\. Ask the Sports app team for help/);
    expect(r.router.lastHref()).toBeNull();
  });

  it("a 409 last_admin from the service is explained", async () => {
    const a = api();
    a.fail("POST", /leave$/, { status: 409, code: "last_admin" });
    const r = await openMe(a);
    await press(r, "admin-detail-leave");
    await press(r, "admin-detail-leave-confirm");
    expect(JSON.stringify(r.byTestId("admin-detail-error").children)).toMatch(/at least one admin/);
  });
});

describe("states", () => {
  it("a 404 on the detail and on the org means you are no longer an admin: Home", async () => {
    const a = api();
    a.fail("GET", /\/v1\/admin\/orgs\//, { status: 404, code: "not_found" }, Infinity);
    const r = await openHal(a);
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.announcements.join(" ")).toMatch(/no longer an admin/);
  });

  it("removed while the detail is open: every 404 names the org, never 'this organization'", async () => {
    const a = api();
    const r = await openHal(a);
    a.fail("GET", /\/v1\/admin\/orgs\//, { status: 404, code: "not_found" }, Infinity);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.org(AID.org1) });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.adminDetail(AID.org1, AID.mHal) });
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(getGoneNotice()).toBe("You're no longer an admin of Boerne Youth Chargers.");
    expect(r.announcements).toContain("You're no longer an admin of Boerne Youth Chargers.");
    expect(r.announcements.join(" ")).not.toMatch(/this organization/);
    setGoneNotice(null);
  });

  it("a 404 on the detail alone means that admin is gone, and you are still an admin", async () => {
    const a = api();
    a.fail("GET", /\/admins\//, { status: 404, code: "not_found" }, Infinity);
    const r = await openHal(a);
    expect(r.queryByTestId("admin-detail-gone")).not.toBeNull();
    expect(r.router.lastHref()).toBeNull();
  });

  it("offline: banner with Retry", async () => {
    const a = api();
    a.setOffline(true);
    const r = await openHal(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-detail-name")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "admin detail", (v) => openHal(api(), v));
