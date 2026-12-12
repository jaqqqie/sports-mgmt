/**
 * T051 [US2] Accept invite: `@/app/invite/accept`, param `{ t: <token> }` (contracts/links.md internal
 * route `/invite/accept?t=`). US2-2, US2-3 (invitee side: "Waiting for confirmation"), US2-5 (decline),
 * US2-6 (no longer valid), FR-016, FR-017 (inviter first name, child first name, relationship, nothing
 * more), edge "already a guardian" and own invite, FR-031 (row "Accept invite": focus the invitation
 * sentence `accept-sentence`; Back/close and decline go to Kids).
 * Test ids: accept-sentence, accept-submit, accept-decline, accept-close, accept-waiting, accept-invalid,
 * accept-already, accept-own.
 */
import { describe, expect, it } from "@jest/globals";
import AcceptInvite from "@/app/invite/accept";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, ID, INVITE_TOKEN } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const valid = {
  state: "valid",
  inviteId: ID.invite1,
  inviterFirstName: "Alice",
  childFirstName: "Sam",
  relationship: "grandparent",
} as const;
const world = (lookup: unknown = valid) =>
  newApi({
    me: { ...aliceMe, email: "carla.mendes@example.test" },
    lookups: { [INVITE_TOKEN]: lookup as never },
  });
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN }, ...extra });

describe("[US2-2] [FR-017] what the invitee sees before accepting", () => {
  it("focuses the invitation sentence: who invited you, for which child, in what relationship", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("accept-sentence");
    expect(JSON.stringify(r.byTestId("accept-sentence").children)).toMatch(
      /Alice invited you to be Sam.s grandparent/i,
    );
  });

  it("looks the token up once, in the body, never in the path", async () => {
    const a = world();
    await open(a);
    const lookups = a.callsTo("POST", "/v1/invites/lookup");
    expect(lookups[0]?.body).toEqual({ token: INVITE_TOKEN });
    expect(a.calls.some((c) => c.path.includes(INVITE_TOKEN))).toBe(false);
  });

  it("shows nothing more about the child (no date of birth, no last name)", async () => {
    const text = allText(await open());
    expect(text).not.toMatch(/2016|Rivera/);
  });

  it("clears the pending-invite token kept for the sign-in detour once the screen has loaded", async () => {
    const device = createFakeDevice();
    device.secureStore.set("pendingInvite", JSON.stringify({ token: INVITE_TOKEN, savedAt: 0 }));
    await open(world(), { device });
    expect(device.secureStore.get("pendingInvite")).toBeNull();
  });
});

describe("[US2-3] accepting", () => {
  it("accepting does not grant access: the invitee is told they are waiting for the managing guardian (who may no longer be the inviter), then closes to Kids", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "accept-submit");
    expect(a.callsTo("POST", "/v1/invites/accept")[0]?.body).toEqual({ token: INVITE_TOKEN });
    expect(JSON.stringify(r.byTestId("accept-waiting").children)).toMatch(
      /Waiting for Sam’s managing guardian to confirm/,
    );
    expect(r.queryByTestId("accept-submit")).toBeNull();
    await press(r, "accept-close");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });

  it("an invite that went invalid in the meantime (410) shows the no-longer-valid state", async () => {
    const a = world();
    a.fail("POST", "/v1/invites/accept", { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-invalid")).not.toBeNull();
    expect(r.queryByTestId("accept-waiting")).toBeNull();
  });

  it("[US2-3] a 409 cannot_accept_own_invite on accept says it is their own invite", async () => {
    const a = world();
    a.fail("POST", "/v1/invites/accept", { status: 409, code: "cannot_accept_own_invite" });
    const r = await open(a);
    await press(r, "accept-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/your own invite/i);
  });
});

describe("[US2-5] declining and closing", () => {
  it("Decline tells the service and goes to Home", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "accept-decline");
    expect(a.callsTo("POST", "/v1/invites/decline")[0]?.body).toEqual({ token: INVITE_TOKEN });
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });

  it("closing without choosing goes to Home and accepts nothing", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "accept-close");
    expect(a.callsTo("POST", "/v1/invites/accept")).toEqual([]);
    expect(a.callsTo("POST", "/v1/invites/decline")).toEqual([]);
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });
});

describe("[US2-6] [FR-016] a link that no longer works", () => {
  it.each([["used, declined, revoked, expired or unknown", { state: "invalid" }]])(
    "%s: only 'no longer valid', no names, no actions but close",
    async (_n, lookup) => {
      const r = await open(world(lookup));
      expect(r.queryByTestId("accept-invalid")).not.toBeNull();
      expect(JSON.stringify(r.byTestId("accept-invalid").children)).toMatch(/no longer valid/i);
      expect(r.queryByTestId("accept-submit")).toBeNull();
      expect(r.queryByTestId("accept-decline")).toBeNull();
      expect(allText(r)).not.toMatch(/Alice|Sam/);
      await press(r, "accept-close");
      expect(r.router.lastHref()).toMatch(/\/kids$/);
    },
  );

  it("an unknown token (not in the fake's list) is the same 'no longer valid'", async () => {
    const r = await renderApp(<AcceptInvite />, { api: world(), params: { t: "x".repeat(43) } });
    expect(r.queryByTestId("accept-invalid")).not.toBeNull();
  });
});

describe("edge cases", () => {
  it("already a guardian of that child: says so and offers no accept", async () => {
    const r = await open(world({ state: "already_guardian" }));
    expect(JSON.stringify(r.byTestId("accept-already").children)).toMatch(/already a guardian/i);
    expect(r.queryByTestId("accept-submit")).toBeNull();
  });

  it("the inviter opening their own link: 'This is your own invite'", async () => {
    const r = await open(world({ state: "own_invite" }));
    expect(JSON.stringify(r.byTestId("accept-own").children)).toMatch(/This is your own invite/);
    expect(r.queryByTestId("accept-submit")).toBeNull();
  });

  it("offline: banner with Retry; Retry shows the invitation", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("accept-sentence")).not.toBeNull();
  });
});

itIsAccessible("[FR-030]", "accept invite (valid)", (v) => open(world(), v));
itIsAccessible("[FR-030]", "accept invite (no longer valid)", (v) =>
  open(world({ state: "invalid" }), v),
);
