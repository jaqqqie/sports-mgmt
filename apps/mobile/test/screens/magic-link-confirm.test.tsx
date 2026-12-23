/**
 * Magic-link handler `@/app/auth/confirm`, params `{ th }`. A link opened while signed out is not used
 * until the user taps Continue (login CSRF: a link someone else sent would sign them into the sender's account).
 */
import { describe, expect, it } from "@jest/globals";
import { waitFor } from "@testing-library/react-native";
import Confirm from "@/app/auth/confirm";
import { requestCode } from "@/auth/sign-in";
import { itIsAccessible, newApi, press } from "../_support";
import { storeSignIn } from "../emergency/_support";
import type { FakeAuthImpl } from "../fake-api/auth";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { newUserMe } from "../fixtures";
import { renderApp } from "../render";

const open = (extra = {}) =>
  renderApp(<Confirm />, {
    api: newApi({ me: newUserMe }, { signedIn: false }),
    params: { th: "hash-from-link" },
    ...extra,
  });

describe("[links.md] link opened while signed out", () => {
  it("asks first and does not sign in", async () => {
    const r = await open();
    expect(JSON.stringify(r.view.toJSON())).toContain("Sign in with the link from your email?");
    expect(JSON.stringify(r.view.toJSON())).toContain(
      "Only continue if you just asked for a sign-in link on this phone.",
    );
    expect(r.auth.signedIn).toBe(false);
    expect(r.router.hrefs()).toEqual([]);
  });

  it("names the address requested from this phone, when known", async () => {
    await requestCode("asked.here@example.test");
    const r = await open();
    expect(JSON.stringify(r.view.toJSON())).toContain("asked.here@example.test");
  });

  it("Continue uses the link and goes on", async () => {
    const r = await open();
    await press(r, "confirm-continue");
    expect(r.auth.signedIn).toBe(true);
    expect(r.router.lastHref()).toMatch(/profile/);
  });

  it("Cancel never uses the link and goes to sign-in", async () => {
    const r = await open();
    await press(r, "confirm-cancel");
    expect(r.auth.signedIn).toBe(false);
    expect(r.router.lastHref()).toBe("/(auth)/sign-in");
  });
});

describe("048: a stored sign-in still waiting for a connection", () => {
  it("counts as another account: the link is not used without signing out", async () => {
    const api = newApi({ me: newUserMe });
    const device = asImpl(createFakeDevice());
    storeSignIn(device);
    const auth = api.auth as FakeAuthImpl;
    auth.renewal = "no_connection";
    auth.renewalDelayMs = 0;
    const r = await open({ api, device });
    await waitFor(() =>
      expect(JSON.stringify(r.view.toJSON())).toContain("signed in as a different account"),
    );
  });
});

itIsAccessible("[FR-030]", "magic-link confirmation", (v) => open(v));
