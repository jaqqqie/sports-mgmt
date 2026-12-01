/**
 * [US1-6] [FR-007] [FR-008] [US3-1] [US3-5] Gate screens 4 and 8: "Confirm it's you for Admin" and the
 * can't-use screen. Focus: the first code field for an authenticator (keyboard), the heading otherwise.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { CantUse } from "@/features/admin/CantUse";
import { MfaCheck } from "@/features/admin/MfaCheck";
import { allText, fill, itIsAccessible, newApi, press } from "../_support";
import { emptyMfaWorld, mfaStatus } from "../fake-api/mfa";
import { fakePasskey } from "../fake-api/mocks/passkey-impl";
import { renderApp } from "../render";

jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));
beforeEach(() => fakePasskey.reset());

const api = (kind: "passkey" | "totp" = "passkey", extra: Record<string, unknown> = {}) =>
  newApi({ mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: kind }), ...extra } });

const check = (kind: "passkey" | "totp", lockedUntil: string | null = null) => {
  const fns = { onPassed: jest.fn(), onCantUse: jest.fn(), onCancel: jest.fn() };
  return {
    element: <MfaCheck kind={kind} lockedUntil={lockedUntil} {...fns} />,
    ...fns,
  };
};

describe("[US1-6] check with the passkey", () => {
  it("focuses the heading; says 'Confirm it's you for Admin' with Use Face ID and the can't-use link", async () => {
    const r = await renderApp(check("passkey").element, { api: api() });
    expect(r.focus.testID()).toBe("mfa-check-heading");
    expect(allText(r)).toContain("Confirm it's you for Admin");
    expect(allText(r)).toContain("Use Face ID");
    expect(allText(r)).toContain("Can't use Face ID here");
  });

  it("'Use Face ID' passes the check", async () => {
    const { element, onPassed } = check("passkey");
    const a = api();
    const r = await renderApp(element, { api: a });
    await press(r, "mfa-check-passkey");
    expect(fakePasskey.gets).toHaveLength(1);
    expect(a.callsTo("POST", "/v1/mfa/verify")[0]?.body).toMatchObject({
      passkey: { type: "request" },
    });
    expect(onPassed).toHaveBeenCalledTimes(1);
  });

  it("offline: the attempt shows the offline banner with Retry, never passes, and works when back online", async () => {
    const { element, onPassed } = check("passkey");
    const a = api();
    const r = await renderApp(element, { api: a });
    a.setOffline(true);
    await press(r, "mfa-check-passkey");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(onPassed).not.toHaveBeenCalled();
    a.setOffline(false);
    await press(r, "mfa-check-passkey");
    expect(onPassed).toHaveBeenCalledTimes(1);
  });

  it("starts the prompt at once when the client says so", async () => {
    fakePasskey.autoStart = true;
    const { element, onPassed } = check("passkey");
    await renderApp(element, { api: api() });
    expect(fakePasskey.gets).toHaveLength(1);
    expect(onPassed).toHaveBeenCalledTimes(1);
  });

  it("a cancelled prompt leaves the button to try again, with no error", async () => {
    fakePasskey.queue.push("cancelled");
    const { element, onPassed } = check("passkey");
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-check-passkey");
    expect(onPassed).not.toHaveBeenCalled();
    expect(r.queryByTestId("mfa-check-error")).toBeNull();
  });

  it("a refused credential says 'That didn't work. Try again.'", async () => {
    const { element, onPassed } = check("passkey");
    const r = await renderApp(element, { api: api("passkey", { rejectPasskey: true }) });
    await press(r, "mfa-check-passkey");
    expect(onPassed).not.toHaveBeenCalled();
    expect(r.byTestId("mfa-check-error")).toBeTruthy();
    expect(allText(r)).toContain("That didn't work. Try again.");
  });

  it("'Can't use Face ID here' and Cancel call out", async () => {
    const { element, onCantUse, onCancel } = check("passkey");
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-check-cant-use");
    await press(r, "mfa-check-cancel");
    expect(onCantUse).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("[US1-6] check with an authenticator code", () => {
  it("focuses the code field and raises the keyboard; offers one-time-code autofill", async () => {
    const r = await renderApp(check("totp").element, { api: api("totp") });
    expect(r.focus.testID()).toBe("mfa-check-code");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(r.byTestId("mfa-check-code").props.textContentType).toBe("oneTimeCode");
  });

  it("a right code passes", async () => {
    const { element, onPassed } = check("totp");
    const r = await renderApp(element, { api: api("totp") });
    await fill(r, "mfa-check-code", "123456");
    await press(r, "mfa-check-submit");
    expect(onPassed).toHaveBeenCalledTimes(1);
  });

  it("a wrong code says so without saying how many tries are left", async () => {
    const r = await renderApp(check("totp").element, { api: api("totp") });
    await fill(r, "mfa-check-code", "000000");
    await press(r, "mfa-check-submit");
    expect(allText(r)).toContain("That didn't work. Try again.");
    expect(allText(r)).not.toMatch(/\d tries|left|remaining/i);
  });

  it("[US3-5] the fifth wrong code shows 'Too many tries. Wait a few minutes.' and keeps the field", async () => {
    const a = api("totp");
    const r = await renderApp(check("totp").element, { api: a });
    for (let i = 0; i < 5; i++) {
      await fill(r, "mfa-check-code", "000000");
      await press(r, "mfa-check-submit");
    }
    expect(allText(r)).toContain("Too many tries. Wait a few minutes.");
    expect(r.queryByTestId("mfa-check-code")).not.toBeNull();
  });

  it("[US3-5] arriving locked shows the message and the retry time at once", async () => {
    const until = new Date(Date.now() + 10 * 60_000).toISOString();
    const r = await renderApp(check("totp", until).element, { api: api("totp") });
    expect(allText(r)).toContain("Too many tries. Wait a few minutes.");
    expect(r.byTestId("mfa-check-locked")).toBeTruthy();
  });
});

itIsAccessible("[FR-026] [SC-007]", "MFA check (passkey)", (v) =>
  renderApp(check("passkey").element, { api: api(), ...v }),
);
itIsAccessible("[FR-026] [SC-007]", "MFA check (authenticator)", (v) =>
  renderApp(check("totp").element, { api: api("totp"), ...v }),
);
itIsAccessible("[FR-026] [SC-007]", "MFA check (locked)", (v) =>
  renderApp(check("totp", new Date(Date.now() + 600_000).toISOString()).element, {
    api: api("totp"),
    ...v,
  }),
);

/* ---- screen 8: can't use the second step ---- */

const cantUse = () => {
  const onBack = jest.fn();
  return { element: <CantUse onBack={onBack} />, onBack };
};

describe("[US3-1] 'Can't use' says how to get back in", () => {
  it("focuses the heading and explains the co-admin reset and the Sports app team, with no code entry", async () => {
    const r = await renderApp(cantUse().element, { api: api() });
    expect(r.focus.testID()).toBe("mfa-recover-heading");
    expect(allText(r)).toMatch(/another admin of your organization/i);
    expect(allText(r)).toMatch(/reset your second sign-in step/i);
    expect(allText(r)).toMatch(/open Admin again/i);
    expect(allText(r)).toMatch(/only admin/i);
    expect(allText(r)).toMatch(/Sports app team/);
    expect(r.queryByTestId("mfa-recover-code")).toBeNull();
    expect(r.queryByTestId("mfa-recover-submit")).toBeNull();
  });

  it("Back returns to the check", async () => {
    const { element, onBack } = cantUse();
    const r = await renderApp(element, { api: api() });
    await press(r, "mfa-recover-back");
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

itIsAccessible("[FR-026] [SC-007]", "can't use the second step", (v) =>
  renderApp(cantUse().element, { api: api(), ...v }),
);
