/**
 * Create account (step 1): the welcome screen's "Create Family Account" path still requests an
 * email code. Names, phone, alerts and the terms box are on the screen; only the email is sent.
 * There is no password field: sign-in is by email code only (ADR 0004, brief 056).
 */
import { describe, expect, it } from "@jest/globals";
import CreateAccount from "@/app/(auth)/create-account";
import { fill, itIsAccessible, newApi, press } from "../_support";
import { renderApp } from "../render";

const signedOut = () => newApi({}, { signedIn: false });

const filled = {
  "create-account-first-name": "Sarah",
  "create-account-last-name": "Carter",
  "create-account-email": "sarah.carter@example.test",
  "create-account-phone": "(512) 555-0194",
};

describe("create account", () => {
  it("sends a code to the typed address and moves to the code screen", async () => {
    const api = signedOut();
    const r = await renderApp(<CreateAccount />, { api });
    for (const [id, value] of Object.entries(filled)) await fill(r, id, value);
    await press(r, "create-account-terms");
    await press(r, "create-account-submit");
    expect(api.auth.otpRequests).toEqual([{ email: "sarah.carter@example.test" }]);
    expect(r.router.lastHref()).toMatch(/code/);
  });

  it("asks for no password", async () => {
    const r = await renderApp(<CreateAccount />, { api: signedOut() });
    expect(r.queryByTestId("create-account-password")).toBeNull();
  });

  it("starts with team alerts off", async () => {
    const r = await renderApp(<CreateAccount />, { api: signedOut() });
    expect(r.byTestId("create-account-alerts").props.accessibilityState?.checked).toBe(false);
  });

  it("opening a legal link does not check the agreement box", async () => {
    const r = await renderApp(<CreateAccount />, { api: signedOut() });
    await press(r, "legal-privacy");
    expect(r.queryByTestId("legal-sheet")).not.toBeNull();
    expect(r.byTestId("create-account-terms").props.accessibilityState?.checked).toBeFalsy();
    await press(r, "legal-sheet-close");
    expect(r.queryByTestId("legal-sheet")).toBeNull();
  });

  it("does not send a code until the terms box is checked", async () => {
    const api = signedOut();
    const r = await renderApp(<CreateAccount />, { api });
    for (const [id, value] of Object.entries(filled)) await fill(r, id, value);
    await press(r, "create-account-submit");
    expect(api.auth.otpRequests).toEqual([]);
    expect(r.queryByTestId("create-account-error")).not.toBeNull();
  });
});

itIsAccessible("[FR-030]", "create account", (v) =>
  renderApp(<CreateAccount />, { ...v, api: signedOut() }),
);
