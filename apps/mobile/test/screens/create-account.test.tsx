/**
 * Create account (step 1): the welcome screen's "Create Family Account" path still requests an
 * email code. Password, names, phone, alerts and the terms box are on the screen; only the email
 * is sent, because the backend has no password sign-up.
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
  "create-account-password": "Sideline1!",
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
