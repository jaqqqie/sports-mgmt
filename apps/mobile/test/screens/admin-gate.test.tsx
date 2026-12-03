/**
 * [US1-1] [US1-3] [US1-6] [US3-2] [FR-006] [FR-007] AdminGate in place: setup, pre-prompt, check,
 * can't use, locked. It renders its children only for an admin who has passed the check.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Text } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { LockGate } from "@/lock/LockGate";
import { allText, biometricKey, fill, newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import { emptyMfaWorld, mfaStatus } from "../fake-api/mfa";
import { fakePasskey } from "../fake-api/mocks/passkey-impl";
import { createFakeDevice, renderApp } from "../render";

jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));
beforeEach(() => fakePasskey.reset());

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const key = (name: string) => `${name}.${ADULT}`;
const ORG = <Text testID="org-page">Chargers</Text>;

const open = async (
  status = mfaStatus(),
  { answered = true, world = {} as Record<string, unknown> } = {},
) => {
  const device = createFakeDevice();
  if (answered) device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
  const api = newApi({ me: adminMe(1), mfa: { ...emptyMfaWorld(), status, ...world } });
  const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
  return { r, api, device };
};

describe("[FR-006] children only for a checked admin", () => {
  it("fresh and everything answered: the Admin stack", async () => {
    const { r } = await open(mfaStatus({ factor: "passkey", fresh: true }));
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it.each([
    ["no second step", mfaStatus()],
    ["a factor and no check", mfaStatus({ factor: "passkey" })],
  ])("%s: never renders the stack", async (_n, status) => {
    const { r } = await open(status);
    expect(r.queryByTestId("org-page")).toBeNull();
    expect(allText(r)).not.toContain("Chargers");
  });
});

describe("[US1-1] first admin", () => {
  it("setup -> Face ID -> one-time prompt -> the stack", async () => {
    const { r, api } = await open(mfaStatus(), { answered: false });
    expect(r.queryByTestId("mfa-setup-heading")).not.toBeNull();
    await press(r, "mfa-setup-passkey");
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
    expect(r.queryByTestId("org-page")).toBeNull();
    await press(r, "admin-push-later");
    expect(r.queryByTestId("org-page")).not.toBeNull();
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(1);
  });

  it("authenticator fallback (a phone that can't save a passkey) leads to the same prompt, no codes", async () => {
    fakePasskey.supported = false;
    const { r } = await open(mfaStatus(), { answered: false });
    await press(r, "mfa-setup-totp-link");
    expect(r.queryByTestId("mfa-totp-heading")).not.toBeNull();
    await fill(r, "mfa-totp-code", "123456");
    await press(r, "mfa-totp-confirm");
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
  });

  it("Cancel in setup, once confirmed, goes back to the previous tab", async () => {
    const { r } = await open(mfaStatus());
    await press(r, "mfa-setup-cancel");
    await press(r, "mfa-setup-stop-confirm");
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[FR-020] admin notifications prompt", () => {
  it("is asked once: an admin who has not answered sees it after the check", async () => {
    const { r } = await open(mfaStatus({ factor: "passkey", fresh: true }), { answered: false });
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
  });
});

describe("[US1-6] the check", () => {
  it("passkey: Use Face ID opens the stack", async () => {
    const { r } = await open(mfaStatus({ factor: "passkey" }));
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    await press(r, "mfa-check-passkey");
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it("authenticator: the right code opens the stack", async () => {
    const { r } = await open(mfaStatus({ factor: "totp" }));
    await fill(r, "mfa-check-code", "123456");
    await press(r, "mfa-check-submit");
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it("Cancel returns to the tab the user came from", async () => {
    const { r } = await open(mfaStatus({ factor: "passkey" }));
    await press(r, "mfa-check-cancel");
    expect(r.router.wentBack()).toBe(true);
  });

  it("[US3-5] a lock from the service shows the message and keeps the stack closed", async () => {
    const until = new Date(Date.now() + 10 * 60_000).toISOString();
    const { r } = await open(mfaStatus({ factor: "totp", lockedUntil: until }));
    expect(allText(r)).toContain("Too many tries. Wait a few minutes.");
    expect(r.queryByTestId("org-page")).toBeNull();
  });

  it("an offline status load shows the offline banner with Retry, never the stack", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: adminMe(1), mfa: emptyMfaWorld() });
    api.setOffline(true);
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    expect(allText(r)).toContain("You're offline");
    expect(r.queryByTestId("org-page")).toBeNull();
    api.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("mfa-setup-heading")).not.toBeNull();
  });
});

describe("[US3-1] can't use the second step", () => {
  it("'Can't use Face ID here' explains the co-admin reset and shows no org data", async () => {
    const { r, api } = await open(mfaStatus({ factor: "passkey" }));
    await press(r, "mfa-check-cant-use");
    expect(r.queryByTestId("mfa-recover-heading")).not.toBeNull();
    expect(r.queryByTestId("mfa-recover-code")).toBeNull();
    expect(allText(r)).toMatch(/another admin/i);
    expect(allText(r)).not.toContain("Chargers");
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(0);
  });

  it("Back from recovery returns to the check", async () => {
    const { r } = await open(mfaStatus({ factor: "passkey" }));
    await press(r, "mfa-check-cant-use");
    await press(r, "mfa-recover-back");
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
  });
});

describe("a 403 mfa_required under Admin shows the gate again", () => {
  it("invalidating the status of a checked admin whose check is gone shows the check", async () => {
    const { r, api } = await open(mfaStatus({ factor: "passkey", fresh: true }));
    expect(r.queryByTestId("org-page")).not.toBeNull();
    (api as unknown as { seed(w: unknown): void }).seed({
      mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey" }) },
    });
    await r.queryClient.invalidateQueries({ queryKey: ["mfa"] });
    await r.settle();
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    expect(r.queryByTestId("org-page")).toBeNull();
  });
});

describe("[FR-007] biometric unlock is not the second step", () => {
  it("with the app lock on and the prompt approved, Admin still asks for the MFA check and shows no org data", async () => {
    const device = createFakeDevice();
    device.secureStore.set(biometricKey(ADULT), "true"); // 001's app lock is on
    device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
    // Empty biometrics queue: the first authenticateAsync (the unlock prompt) succeeds.
    const api = newApi({
      me: adminMe(1),
      mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey" }) },
    });
    const r = await renderApp(
      <LockGate>
        <AdminGate>{ORG}</AdminGate>
      </LockGate>,
      { api, device },
    );
    expect(device.biometrics.prompts.length).toBeGreaterThanOrEqual(1); // the unlock was asked and approved
    expect(r.queryByTestId("lock-screen")).toBeNull();
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    expect(r.queryByTestId("org-page")).toBeNull();
    expect(allText(r)).not.toContain("Chargers");
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(0);
  });
});

describe("[FR-027] leaving and returning to the Admin tab", () => {
  it("a passed check is not asked again when the tab is shown again", async () => {
    const device = createFakeDevice();
    device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
    const api = newApi({
      me: adminMe(1),
      mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey", fresh: true }) },
    });
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    expect(r.queryByTestId("org-page")).not.toBeNull();
    await r.nav.refocus(); // away to another tab and back
    await r.queryClient.invalidateQueries({ queryKey: ["mfa"] });
    await r.settle();
    expect(r.queryByTestId("mfa-check-heading")).toBeNull();
    expect(r.queryByTestId("org-page")).not.toBeNull();
    expect(api.callsTo("POST", "/v1/mfa/verify")).toHaveLength(0);
  });
});
