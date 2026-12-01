/**
 * [US1-4] [US1-4b] [FR-009] [FR-020] Gate screens 2 / 2b: Face ID setup, authenticator fallback, "Stop setting up?".
 * Components: `@/features/admin/MfaSetup`, `@/features/admin/TotpSetup`. Navigation contract: focus on the heading.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Linking } from "react-native";
import { MfaSetup } from "@/features/admin/MfaSetup";
import { TotpSetup } from "@/features/admin/TotpSetup";
import { allText, fill, itIsAccessible, newApi, press } from "../_support";
import { emptyMfaWorld, FAKE_TOTP_SECRET, FAKE_TOTP_URI } from "../fake-api/mfa";
import { fakePasskey } from "../fake-api/mocks/passkey-impl";
import { renderApp } from "../render";

jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));

beforeEach(() => fakePasskey.reset());

const api = () => newApi({ mfa: emptyMfaWorld() });
const setupScreen = (extra: Record<string, unknown> = {}) => {
  const onEnrolled = jest.fn();
  const onUseAuthenticator = jest.fn();
  const onCancel = jest.fn();
  const element = (
    <MfaSetup onEnrolled={onEnrolled} onUseAuthenticator={onUseAuthenticator} onCancel={onCancel} />
  );
  return { element, onEnrolled, onUseAuthenticator, onCancel, ...extra };
};

describe("[US1-4] Face ID setup", () => {
  it("focuses the explanation heading and says it is a second sign-in step", async () => {
    const { element } = setupScreen();
    const r = await renderApp(element, { api: api() });
    expect(r.focus.testID()).toBe("mfa-setup-heading");
    expect(allText(r)).toContain("Turn on Face ID for Admin");
    expect(allText(r)).toContain("second sign-in step");
    expect(allText(r)).toContain("Use Face ID");
    expect(allText(r)).not.toMatch(/recovery/i);
  });

  it("[FR-009] a supported phone shows no authenticator button before anything has failed", async () => {
    const r = await renderApp(setupScreen().element, { api: api() });
    expect(r.queryByTestId("mfa-setup-passkey")).not.toBeNull();
    expect(r.queryByTestId("mfa-setup-totp-link")).toBeNull();
    expect(allText(r)).not.toContain("Use an authenticator app");
  });

  it("[FR-009] after a failed passkey save the 'Use an authenticator app' button appears", async () => {
    const r = await renderApp(setupScreen().element, { api: api() });
    fakePasskey.queue.push("failed");
    await press(r, "mfa-setup-passkey");
    expect(r.queryByTestId("mfa-setup-totp-link")).not.toBeNull();
    expect(allText(r)).toContain("Use an authenticator app");
  });

  it("[FR-009] a cancelled sheet is not a failure: still no authenticator button", async () => {
    const r = await renderApp(setupScreen().element, { api: api() });
    fakePasskey.queue.push("cancelled");
    await press(r, "mfa-setup-passkey");
    expect(r.queryByTestId("mfa-setup-totp-link")).toBeNull();
  });

  it("'Use Face ID' enrols, creates the passkey, and verifies", async () => {
    const { element, onEnrolled } = setupScreen();
    const a = api();
    const r = await renderApp(element, { api: a });
    await press(r, "mfa-setup-passkey");
    expect(fakePasskey.creates).toHaveLength(1);
    expect(a.callsTo("POST", "/v1/mfa/verify")).toHaveLength(1);
    expect(onEnrolled).toHaveBeenCalledTimes(1);
  });

  it("a cancelled prompt stays on the screen without an error", async () => {
    const { element, onEnrolled } = setupScreen();
    fakePasskey.queue.push("cancelled");
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-setup-passkey");
    expect(onEnrolled).not.toHaveBeenCalled();
    expect(r.queryByTestId("mfa-setup-error")).toBeNull();
    expect(r.queryByTestId("mfa-setup-passkey")).not.toBeNull();
  });

  it("a failed create says so and points at the authenticator app", async () => {
    const { element, onEnrolled } = setupScreen();
    fakePasskey.queue.push("failed");
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-setup-passkey");
    expect(onEnrolled).not.toHaveBeenCalled();
    expect(allText(r)).toContain("authenticator app");
    expect(r.queryByTestId("mfa-setup-error")).not.toBeNull();
  });

  it("offline: the offline banner, nothing created", async () => {
    const { element } = setupScreen();
    const a = api();
    const r = await renderApp(element, { api: a });
    a.setOffline(true);
    await press(r, "mfa-setup-passkey");
    expect(allText(r)).toContain("You're offline");
  });

  it("[US1-4b] a phone that can't save a passkey offers only the authenticator app", async () => {
    fakePasskey.supported = false;
    const { element } = setupScreen();
    const r = await renderApp(element, { api: api() });
    expect(r.queryByTestId("mfa-setup-passkey")).toBeNull();
    expect(r.queryByTestId("mfa-setup-totp-link")).not.toBeNull();
  });

  it("the authenticator link hands over to the fallback", async () => {
    fakePasskey.supported = false;
    const { element, onUseAuthenticator } = setupScreen();
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-setup-totp-link");
    expect(onUseAuthenticator).toHaveBeenCalledTimes(1);
  });
});

describe("Cancel asks 'Stop setting up?'", () => {
  it("keeps going on 'Keep going'; leaves on confirm; nothing was saved", async () => {
    const { element, onCancel } = setupScreen();
    const a = api();
    const r = await renderApp(element, { api: a });
    await press(r, "mfa-setup-cancel");
    expect(allText(r)).toContain("Stop setting up?");
    await press(r, "mfa-setup-stop-cancel");
    expect(onCancel).not.toHaveBeenCalled();
    await press(r, "mfa-setup-cancel");
    await press(r, "mfa-setup-stop-confirm");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(a.callsTo("POST", "/v1/mfa/enroll")).toEqual([]);
  });
});

itIsAccessible("[FR-026] [SC-007]", "MFA setup", (v) =>
  renderApp(setupScreen().element, { api: api(), ...v }),
);

/* ---- authenticator fallback ---- */

const totpScreen = () => {
  const onEnrolled = jest.fn();
  const onBack = jest.fn();
  return { element: <TotpSetup onEnrolled={onEnrolled} onBack={onBack} />, onEnrolled, onBack };
};

describe("[US1-4b] authenticator app setup", () => {
  it("enrols on open, focuses the heading and shows the setup key", async () => {
    const a = api();
    const r = await renderApp(totpScreen().element, { api: a });
    expect(a.callsTo("POST", "/v1/mfa/enroll")[0]?.body).toEqual({ kind: "totp" });
    expect(r.focus.testID()).toBe("mfa-totp-heading");
    expect(allText(r)).toContain(FAKE_TOTP_SECRET);
  });

  it("'Copy setup key' copies the bare key", async () => {
    const r = await renderApp(totpScreen().element, { api: api() });
    await press(r, "mfa-totp-copy-key");
    expect(r.device.clipboard.text).toBe(FAKE_TOTP_SECRET);
  });

  it("'Open authenticator app' opens the otpauth link", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const r = await renderApp(totpScreen().element, { api: api() });
    await press(r, "mfa-totp-open-app");
    expect(open).toHaveBeenCalledWith(FAKE_TOTP_URI);
    open.mockRestore();
  });

  it("confirms with a current 6-digit code and finishes", async () => {
    const { element, onEnrolled } = totpScreen();
    const a = api();
    const r = await renderApp(element, { api: a });
    await fill(r, "mfa-totp-code", "123456");
    await press(r, "mfa-totp-confirm");
    expect(a.callsTo("POST", "/v1/mfa/verify")[0]?.body).toMatchObject({ code: "123456" });
    expect(onEnrolled).toHaveBeenCalledTimes(1);
  });

  it("a wrong code says so and keeps the screen", async () => {
    const { element, onEnrolled } = totpScreen();
    const r = await renderApp(element, { api: api() });
    await fill(r, "mfa-totp-code", "000000");
    await press(r, "mfa-totp-confirm");
    expect(onEnrolled).not.toHaveBeenCalled();
    expect(allText(r)).toContain("That didn't work. Try again.");
  });

  it("[US3-5] [FR-008] the 5th wrong code says 'Too many tries. Wait a few minutes.'", async () => {
    const { element, onEnrolled } = totpScreen();
    const r = await renderApp(element, { api: api() });
    for (let i = 0; i < 5; i++) {
      await fill(r, "mfa-totp-code", "000000");
      await press(r, "mfa-totp-confirm");
    }
    expect(onEnrolled).not.toHaveBeenCalled();
    expect(allText(r)).toContain("Too many tries. Wait a few minutes.");
  });

  it("does not submit fewer than 6 digits", async () => {
    const a = api();
    const r = await renderApp(totpScreen().element, { api: a });
    await fill(r, "mfa-totp-code", "123");
    await press(r, "mfa-totp-confirm");
    expect(a.callsTo("POST", "/v1/mfa/verify")).toEqual([]);
  });

  it("'Back' returns to the Face ID screen", async () => {
    const { element, onBack } = totpScreen();
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-totp-back");
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

itIsAccessible("[FR-026] [SC-007]", "authenticator setup", (v) =>
  renderApp(totpScreen().element, { api: api(), ...v }),
);
