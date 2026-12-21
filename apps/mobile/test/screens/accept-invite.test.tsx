/**
 * T051 [US2] Accept invite: `@/app/invite/accept`, param `{ t: <token> }` (contracts/links.md internal
 * route `/invite/accept?t=`). US2-2, US2-3 (025: accepting grants access at once and opens the child's page), US2-5 (decline),
 * US2-6 (no longer valid), FR-016, FR-017 (inviter first name, child first name, relationship, nothing
 * more), edge "already a guardian" and own invite, FR-031 (row "Accept invite": focus the invitation
 * sentence `accept-sentence`; Back/close and decline go to Kids).
 * 025: the wrong-address and no-email views (FR-004, FR-006), "Sign out and use another email" (FR-003).
 * Test ids: accept-sentence, accept-effect, accept-submit, accept-decline, accept-close, accept-invalid,
 * accept-already, accept-own, accept-wrong-address, accept-switch-account, accept-no-email.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AcceptInvite from "@/app/invite/accept";
import { allText, itIsAccessible, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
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
    acceptChildId: ID.c1,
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
  it("[025 FR-001] says what accepting does: the child's profile and updates straight away", async () => {
    const r = await open();
    expect(textOf(r.byTestId("accept-effect"))).toBe(
      "When you accept, you’ll see Sam’s profile and updates straight away.",
    );
    expect(allText(r)).not.toMatch(/confirm|waiting|approv/i);
  });

  it("[025 FR-001] accepting grants access at once: the child's page opens in Family (dismissTo), no waiting view", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "accept-submit");
    expect(a.callsTo("POST", "/v1/invites/accept")[0]?.body).toEqual({ token: INVITE_TOKEN });
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([
      { method: "dismissTo", href: `/(tabs)/kids/${ID.c1}` },
    ]);
    expect(r.router.calls.some((c) => c.method === "push" || c.method === "navigate")).toBe(false);
  });

  it("[025] accepting refreshes the children, me and the notices", async () => {
    const a = world();
    const r = await open(a);
    const invalidated: unknown[] = [];
    const spy = jest.spyOn(r.queryClient, "invalidateQueries").mockImplementation((f) => {
      invalidated.push((f as { queryKey?: unknown } | undefined)?.queryKey);
      return Promise.resolve();
    });
    await press(r, "accept-submit");
    spy.mockRestore();
    expect(invalidated).toEqual(
      expect.arrayContaining([queryKeys.children, queryKeys.me, queryKeys.notices]),
    );
  });

  it("an invite that went invalid in the meantime (410) shows the no-longer-valid state", async () => {
    const a = world();
    a.fail("POST", "/v1/invites/accept", { status: 410, code: "invite_invalid" });
    const r = await open(a);
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-invalid")).not.toBeNull();
  });

  it("[US2-3] a 409 cannot_accept_own_invite on accept says it is their own invite", async () => {
    const a = world();
    a.fail("POST", "/v1/invites/accept", { status: 409, code: "cannot_accept_own_invite" });
    const r = await open(a);
    await press(r, "accept-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/your own invite/i);
  });
});

describe("[025 FR-004] [FR-006] the address views", () => {
  const wrong = { state: "wrong_address", maskedEmail: "c•••@example.test" };

  it("a lookup of wrong_address shows only the masked address, no names, and no Accept", async () => {
    const r = await open(world(wrong));
    expect(r.focus.testID()).toBe("accept-wrong-address");
    expect(textOf(r.byTestId("accept-wrong-address"))).toBe(
      "This invite is for a different email address",
    );
    const text = allText(r);
    expect(text).toContain(
      "It was sent to c•••@example.test. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.",
    );
    expect(text).not.toMatch(/Alice|Sam/);
    expect(r.queryByTestId("accept-submit")).toBeNull();
    expect(r.queryByTestId("accept-decline")).toBeNull();
  });

  it("Close goes to the Family root", async () => {
    const r = await open(world(wrong));
    await press(r, "accept-close");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });

  it("'Sign out and use another email' keeps the invite for the next sign-in, then signs out locally", async () => {
    const device = createFakeDevice();
    const a = world(wrong);
    const r = await open(a, { device });
    expect(allText(r)).toContain("Sign out and use another email");
    await press(r, "accept-switch-account");
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(JSON.parse(device.secureStore.get("pendingInvite") ?? "null")).toMatchObject({
      kind: "guardian",
      token: INVITE_TOKEN,
    });
  });

  it("an accept answered invite_wrong_address refetches the lookup and shows the wrong-address view", async () => {
    const lookups: Record<string, unknown> = { [INVITE_TOKEN]: valid };
    const a = newApi({ me: aliceMe, lookups: lookups as never });
    const r = await open(a);
    lookups[INVITE_TOKEN] = wrong;
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-wrong-address")).not.toBeNull();
    expect(a.callsTo("POST", "/v1/invites/lookup")).toHaveLength(2);
  });

  it("a decline answered invite_wrong_address shows the same view", async () => {
    const lookups: Record<string, unknown> = { [INVITE_TOKEN]: valid };
    const a = newApi({ me: aliceMe, lookups: lookups as never });
    const r = await open(a);
    lookups[INVITE_TOKEN] = wrong;
    await press(r, "accept-decline");
    expect(r.queryByTestId("accept-wrong-address")).not.toBeNull();
  });

  it("an invite made for a phone number: 'This invite can’t be used', Close only", async () => {
    const r = await open(world({ state: "no_email" }));
    expect(r.focus.testID()).toBe("accept-no-email");
    expect(textOf(r.byTestId("accept-no-email"))).toBe("This invite can’t be used");
    expect(allText(r)).toContain(
      "It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.",
    );
    expect(r.queryByTestId("accept-submit")).toBeNull();
    expect(r.queryByTestId("accept-switch-account")).toBeNull();
  });

  it("an accept answered invite_no_email shows the same view", async () => {
    const a = world();
    a.fail("POST", "/v1/invites/accept", { status: 410, code: "invite_no_email" });
    const r = await open(a);
    await press(r, "accept-submit");
    expect(r.queryByTestId("accept-no-email")).not.toBeNull();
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
itIsAccessible("[FR-030] [025]", "accept invite (wrong address)", (v) =>
  open(world({ state: "wrong_address", maskedEmail: "c•••@example.test" }), v),
);
itIsAccessible("[FR-030] [025]", "accept invite (no email)", (v) =>
  open(world({ state: "no_email" }), v),
);
itIsAccessibleLargest("[FR-030] [025]", "accept invite (wrong address)", (v) =>
  open(world({ state: "wrong_address", maskedEmail: "c•••@example.test" }), v),
);
