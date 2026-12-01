/**
 * T051 [US2] Confirm acceptance: `@/app/(tabs)/kids/[childId]/confirm/[inviteId]` (path per tasks T055),
 * params `{ childId, inviteId }`. US2-3 (managing guardian sees the accepter's name and sign-in email
 * and confirms), US2-4 (reject: "That's not who I invited"), FR-018 (the only place an email is shown;
 * an expired acceptance cannot be confirmed), FR-020, FR-031 (row "Confirm acceptance": focus the sentence
 * naming who accepted; Confirm and Reject below).
 * Test ids: confirm-sentence, confirm-accept, confirm-reject, confirm-error, confirm-expired.
 */
import { describe, expect, it } from "@jest/globals";
import ConfirmAcceptance from "@/app/(tabs)/kids/[childId]/confirm/[inviteId]";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { acceptance, aliceMe, c1AsAlice, ID, openInvite } from "../fixtures";
import { renderApp } from "../render";

const world = () =>
  newApi({
    me: aliceMe,
    children: [
      c1AsAlice({
        openInvites: [openInvite({ inviteId: ID.invite1, status: "awaiting_confirmation" })],
      }),
    ],
    acceptances: { [ID.invite1]: acceptance },
  });
const open = (a = world(), extra = {}) =>
  renderApp(<ConfirmAcceptance />, {
    api: a,
    params: { childId: ID.c1, inviteId: ID.invite1 },
    ...extra,
  });

describe("[FR-031] [FR-018] the sentence", () => {
  it("focuses the sentence that names who accepted, with their name and sign-in email", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("confirm-sentence");
    const s = JSON.stringify(r.byTestId("confirm-sentence").children);
    expect(s).toContain("Carla Mendes");
    expect(s).toContain("carla.mendes@example.test");
  });

  it("also shows who the invite was meant for, so a different person is easy to spot", async () => {
    const r = await open();
    const s = JSON.stringify(r.byTestId("confirm-sentence").children);
    expect(s).toContain("Carlos Mendez");
    expect(s).toMatch(/grandparent/i);
    expect(s).toContain("carlos.invited@example.test");
  });

  it("offers Confirm and Reject as labelled buttons", async () => {
    const r = await open();
    expect(r.view.getByRole("button", { name: /confirm/i })).toBeTruthy();
    expect(r.view.getByRole("button", { name: /not who I invited/i })).toBeTruthy();
  });
});

describe("[US2-3] confirming", () => {
  it("Confirm calls the service and returns to the child profile", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "confirm-accept");
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/confirm`).length).toBe(1);
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/reject`)).toEqual([]);
    expect(r.router.wentBack() || /\/kids\/c1111111/.test(r.router.lastHref() ?? "")).toBe(true);
  });
});

describe("[US2-4] rejecting", () => {
  it("Reject ('That's not who I invited') calls reject, not confirm, and leaves the screen", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "confirm-reject");
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/reject`).length).toBe(1);
    expect(a.callsTo("POST", `/v1/invites/${ID.invite1}/confirm`)).toEqual([]);
    expect(r.router.wentBack() || /\/kids/.test(r.router.lastHref() ?? "")).toBe(true);
  });
});

describe("[FR-018] errors", () => {
  it("an acceptance that expired (410) cannot be confirmed: says so, buttons go", async () => {
    const a = world();
    a.fail("POST", `/v1/invites/${ID.invite1}/confirm`, { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "confirm-accept");
    expect(r.queryByTestId("confirm-expired")).not.toBeNull();
    expect(r.queryByTestId("confirm-accept")).toBeNull();
  });

  it("[FR-014] a 403 (no longer the managing guardian) shows an error and does not leak the email", async () => {
    const a = world();
    a.fail("GET", `/v1/invites/${ID.invite1}/acceptance`, { status: 403, code: "not_managing" });
    const r = await open(a);
    expect(r.queryByTestId("confirm-error")).not.toBeNull();
    expect(allText(r)).not.toContain("carla.mendes@example.test");
  });

  it("[FR-021] a 404 on the acceptance goes back to Kids", async () => {
    const a = world();
    a.fail("GET", `/v1/invites/${ID.invite1}/acceptance`, { status: 404, code: "not_found" });
    const r = await open(a);
    expect(r.router.lastHref()).toMatch(/\/kids/);
  });

  it("offline: banner with Retry", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("confirm-sentence")).not.toBeNull();
  });
});

itIsAccessible("[FR-030]", "confirm acceptance", (v) => open(world(), v));
