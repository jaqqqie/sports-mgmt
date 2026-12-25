/**
 * T039 [US1] Sign in (email) screen: `@/app/(auth)/sign-in`.
 * US1-1, FR-001, FR-031 (row "Sign in (email)"), FR-030, edge "No connection".
 */
import { describe, expect, it } from "@jest/globals";
import SignIn from "@/app/(auth)/sign-in";
import { fill, itIsAccessible, newApi, press } from "../_support";
import { renderApp } from "../render";

const signedOut = () => newApi({}, { signedIn: false });

describe("[FR-031] Sign in: initial focus", () => {
  it("focuses the email field and raises the keyboard", async () => {
    const r = await renderApp(<SignIn />, { api: signedOut() });
    expect(r.focus.testID()).toBe("sign-in-email");
    expect(r.focus.keyboardRaised()).toBe(true);
  });
});

describe("[US1-1] [FR-001] requesting a code", () => {
  it("asks for no password (ADR 0004, brief 056)", async () => {
    const r = await renderApp(<SignIn />, { api: signedOut() });
    expect(r.queryByTestId("sign-in-password")).toBeNull();
    expect(r.queryByTestId("sign-in-forgot")).toBeNull();
  });

  it("sends a code to the typed address and moves to the code screen", async () => {
    const api = signedOut();
    const r = await renderApp(<SignIn />, { api });
    await fill(r, "sign-in-email", "alice.rivera@example.test");
    await press(r, "sign-in-submit");
    expect(api.auth.otpRequests).toEqual([{ email: "alice.rivera@example.test" }]);
    expect(r.router.lastHref()).toMatch(/code/);
  });

  it("refuses an address that is not an email, with a message, and sends nothing", async () => {
    const api = signedOut();
    const r = await renderApp(<SignIn />, { api });
    await fill(r, "sign-in-email", "alice.rivera");
    await press(r, "sign-in-submit");
    expect(api.auth.otpRequests).toEqual([]);
    expect(r.queryByTestId("sign-in-error")).not.toBeNull();
    expect(r.router.lastHref()).toBeNull();
  });

  it("an empty field is refused too", async () => {
    const api = signedOut();
    const r = await renderApp(<SignIn />, { api });
    await press(r, "sign-in-submit");
    expect(api.auth.otpRequests).toEqual([]);
    expect(r.queryByTestId("sign-in-error")).not.toBeNull();
  });

  it("[FR-002] a rate-limited send (429) says to wait and try again, and stays on the screen", async () => {
    const api = signedOut();
    api.auth.failNextSend("rate_limited");
    const r = await renderApp(<SignIn />, { api });
    await fill(r, "sign-in-email", "alice.rivera@example.test");
    await press(r, "sign-in-submit");
    expect(r.byTestId("sign-in-error")).toBeTruthy();
    expect(JSON.stringify(r.view.toJSON())).toMatch(/wait|too many|try again/i);
    expect(r.router.lastHref()).toBeNull();
  });

  it("no connection: shows the offline banner with Retry; Retry after reconnecting sends the code", async () => {
    const api = signedOut();
    const r = await renderApp(<SignIn />, { api });
    await fill(r, "sign-in-email", "alice.rivera@example.test");
    api.auth.failNextSend("network");
    await press(r, "sign-in-submit");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    await press(r, "banner-retry");
    expect(api.auth.otpRequests.length).toBeGreaterThanOrEqual(1);
    expect(r.router.lastHref()).toMatch(/code/);
  });
});

itIsAccessible("[FR-030]", "sign-in", (v) => renderApp(<SignIn />, { ...v, api: signedOut() }));
