/**
 * T041 [US1/US2] Accept admin invite: `@/app/admin-invite/accept` (modal over the tabs), param `{ t: <token> }`
 * (contracts/links.md). US1-1/US1-2 (operator invite: admin at once, then the Admin tab and MFA setup),
 * US2-2 (co-admin invite: "Waiting for an admin to confirm"), US2-4 (no longer valid: nothing about the org),
 * edge "already an admin" and own invite, FR-015 (operator shown as "Sports app team" and that a second
 * sign-in step follows), FR-027 (row "Accept admin invite": focus the invitation sentence; close goes to Kids).
 * Ids: admin-accept-sentence (focus), admin-accept-button, admin-decline-button, admin-accept-waiting,
 * admin-accept-invalid, admin-accept-already, admin-accept-own, admin-accept-close.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { ADMIN_TOKEN, AID, adminMe } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const operatorInvite = {
  state: "valid",
  inviteId: AID.invite1,
  inviter: { kind: "operator" },
  orgName: "Boerne Youth Chargers",
  leagueName: "HCYFL",
  needsConfirmation: false,
} as const;
const coAdminInvite = {
  ...operatorInvite,
  inviter: { kind: "adult", firstName: "Hal" },
  needsConfirmation: true,
} as const;
const world = (lookup: unknown = operatorInvite) =>
  newApi({
    me: aliceMe,
    admin: { orgs: [], activity: {}, acceptances: {}, lookups: { [ADMIN_TOKEN]: lookup as never } },
  });
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptAdminInvite />, { api: a, params: { t: ADMIN_TOKEN }, ...extra });

describe("[FR-015] what the invitee sees before accepting", () => {
  it("focuses the sentence: the operator is shown as the Sports app team, with the org and league", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("admin-accept-sentence");
    const s = JSON.stringify(r.byTestId("admin-accept-sentence").children);
    expect(s).toMatch(/Sports app team invited you to be an admin of Boerne Youth Chargers/);
    expect(s).toContain("HCYFL");
  });

  it("a co-admin invite names the inviter's first name", async () => {
    const r = await open(world(coAdminInvite));
    expect(JSON.stringify(r.byTestId("admin-accept-sentence").children)).toMatch(
      /Hal invited you to be an admin/,
    );
  });

  it("says a second sign-in step follows, and that a co-admin invite is confirmed by an admin first", async () => {
    expect(allText(await open())).toMatch(/second sign-in step/i);
    expect(allText(await open(world(coAdminInvite)))).toMatch(/admin .*confirm/i);
  });

  it("looks the token up once, in the body, never in the path; clears the saved token", async () => {
    const a = world();
    const device = createFakeDevice();
    device.secureStore.set(
      "pendingInvite",
      JSON.stringify({ kind: "admin", token: ADMIN_TOKEN, savedAt: 0 }),
    );
    await open(a, { device });
    expect(a.callsTo("POST", "/v1/admin-invites/lookup")[0]?.body).toEqual({ token: ADMIN_TOKEN });
    expect(a.calls.some((c) => c.path.includes(ADMIN_TOKEN))).toBe(false);
    expect(device.secureStore.get("pendingInvite")).toBeNull();
  });
});

describe("[US1-2] accepting an operator invite", () => {
  it("makes the caller an admin at once: invalidates me and opens the Admin tab (the gate then sets up the second step)", async () => {
    const a = world();
    const r = await open(a);
    r.queryClient.setQueryData(queryKeys.me, adminMe(0));
    const meBefore = a.callsTo("GET", "/v1/me").length;
    await press(r, "admin-accept-button");
    expect(a.callsTo("POST", "/v1/admin-invites/accept")[0]?.body).toEqual({ token: ADMIN_TOKEN });
    // fetched now (an invalidation alone refetches nothing when no screen watches `me`)
    expect(a.callsTo("GET", "/v1/me").length).toBeGreaterThan(meBefore);
    expect(r.router.lastHref()).toBe("/(tabs)/admin");
  });
});

describe("[US2-2] accepting a co-admin invite", () => {
  it("shows 'Waiting for an admin to confirm' and closes to Kids", async () => {
    const a = world(coAdminInvite);
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(JSON.stringify(r.byTestId("admin-accept-waiting").children)).toMatch(
      /Waiting for an admin to confirm/,
    );
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    await press(r, "admin-accept-close");
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
  });
});

describe("decline, close and the closed states", () => {
  it("Decline calls decline and goes to Kids", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "admin-decline-button");
    expect(a.callsTo("POST", "/v1/admin-invites/decline").length).toBe(1);
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
  });

  it("an invalid token shows only 'no longer valid' and nothing about any organization", async () => {
    const r = await open(world({ state: "invalid" }));
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
    expect(allText(r)).not.toMatch(/Chargers|HCYFL/);
  });

  it("a missing token is the invalid state", async () => {
    const r = await renderApp(<AcceptAdminInvite />, { api: world(), params: {} });
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
  });

  it("an invite that went invalid meanwhile (410) shows the invalid state", async () => {
    const a = world();
    a.fail("POST", "/v1/admin-invites/accept", { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("admin-accept-invalid")).not.toBeNull();
  });

  it("already an admin: says so and offers no Accept (the invite closes)", async () => {
    const a = world({ state: "already_admin" });
    const r = await open(a);
    expect(JSON.stringify(r.byTestId("admin-accept-sentence").children)).toMatch(
      /already an admin/,
    );
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
    expect(a.callsTo("POST", "/v1/admin-invites/accept").length).toBe(1);
  });

  it("your own invite: says so", async () => {
    const r = await open(world({ state: "own_invite" }));
    expect(r.queryByTestId("admin-accept-own")).not.toBeNull();
  });

  it("offline: banner with Retry", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-accept-sentence")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "accept admin invite", (v) => open(world(), v));
itIsAccessible("[FR-026] [SC-007]", "accept admin invite, co-admin", (v) =>
  open(world(coAdminInvite), v),
);
