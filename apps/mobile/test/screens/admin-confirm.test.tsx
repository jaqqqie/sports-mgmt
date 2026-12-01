/**
 * T041 [US2] Confirm admin acceptance: `@/app/(tabs)/admin/[orgId]/confirm/[inviteId]`, params `{ orgId, inviteId }`.
 * US2-2 (any MFA-checked admin sees the accepter's name and sign-in email and who the invite was for, then
 * confirms or rejects), US2-4 (expired acceptance cannot be confirmed), FR-016, FR-027 (row "Confirm admin
 * acceptance": focus the sentence).
 * Ids: admin-confirm-sentence (focus), admin-confirm-button, admin-reject-button, admin-confirm-error, admin-confirm-expired.
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import Confirm from "@/app/(tabs)/admin/[orgId]/confirm/[inviteId]";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { AID, adminAcceptance, adminWorld, chargers, pendingInvite } from "../admin-fixtures";
import { renderApp } from "../render";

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

  it("a 404 (no longer an admin) goes to Kids", async () => {
    const a = world();
    a.fail("GET", /acceptance$/, { status: 404, code: "not_found" }, Infinity);
    const r = await open(a);
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
  });

  it("a 403 mfa_required invalidates the MFA status", async () => {
    const a = world();
    a.fail("GET", /acceptance$/, { status: 403, code: "mfa_required" }, Infinity);
    const r = await renderApp(<Confirm />, {
      api: a,
      params: { orgId: AID.org1, inviteId: AID.invite1 },
    });
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1 });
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
