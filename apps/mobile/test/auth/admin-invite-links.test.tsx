/**
 * T041 [US1/US2] Admin invite links: `+native-intent` maps `/a` to `/admin-invite/accept?t=` (links.md), the
 * e2e-only passkey link is handled only by the e2e variant, the pending invite keeps its kind across the
 * sign-in detour (old values read as guardian), and the first-sign-in flow ends at the right accept screen.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { View } from "react-native";
import { redirectSystemPath } from "@/app/+native-intent";
import {
  clearPendingInvite,
  loadPendingInvite,
  loadPendingInviteEntry,
  savePendingInvite,
} from "@/auth/pendingInvite";
import { SECURE_KEYS } from "@/auth/secure-storage";
import { inviteFromUrl } from "@/onboarding/captureInvite";
import { finalRoute } from "@/onboarding/next";
import { harness } from "../fake-api/harness";
import { createFakeDevice, renderApp } from "../render";

const TOKEN = "Tok3nForAdminLinkTests_".padEnd(43, "x");
const HOST = "links.example.invalid";
const go = (path: string, initial = false) => redirectSystemPath({ path, initial });

// 013: +native-intent imports the payment sheet, which holds the Stripe SDK (no native module in jest).
jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));
jest.mock("expo-constants", () => {
  const extra = { appVariant: "production" };
  return { __esModule: true, default: { expoConfig: { extra } }, __extra: extra };
});

let device = createFakeDevice();
beforeEach(() => {
  device = createFakeDevice();
  harness.device = device;
});

describe("[FR-014] admin invite links", () => {
  it("universal link, custom scheme, query form and a bare path", () => {
    expect(go(`https://${HOST}/a#t=${TOKEN}`)).toBe(`/admin-invite/accept?t=${TOKEN}`);
    expect(go(`sportsmgmt://a#t=${TOKEN}`, true)).toBe(`/admin-invite/accept?t=${TOKEN}`);
    expect(go(`https://${HOST}/a?t=${TOKEN}`)).toBe(`/admin-invite/accept?t=${TOKEN}`);
    expect(go(`/a#t=${TOKEN}`)).toBe(`/admin-invite/accept?t=${TOKEN}`);
  });
  it("a missing or malformed token goes home; a guardian link never routes to the admin screen", () => {
    expect(go(`https://${HOST}/a`)).toBe("/");
    expect(go(`https://${HOST}/a#t=short`)).toBe("/");
    expect(go(`https://${HOST}/i#t=${TOKEN}`)).toBe(`/invite/accept?t=${TOKEN}`);
  });
});

describe("e2e passkey link (variant e2e only)", () => {
  const withVariant = (variant: string) => {
    (require("expo-constants") as { __extra: { appVariant: string } }).__extra.appVariant = variant;
    return { redirectSystemPath };
  };

  it("any other variant sends it home and changes nothing", () => {
    const { redirectSystemPath: route } = withVariant("production");
    expect(route({ path: "sportsmgmt://e2e/passkey?mode=unsupported", initial: false })).toBe("/");
    expect(device.secureStore.keys()).not.toContain("e2ePasskeyMode");
  });

  it("the e2e variant stores the mode for the software authenticator and goes home", async () => {
    const { redirectSystemPath: route } = withVariant("e2e");
    expect(route({ path: "sportsmgmt://e2e/passkey?mode=unsupported", initial: false })).toBe("/");
    await new Promise((r) => setTimeout(r, 0));
    expect(device.secureStore.get("e2ePasskeyMode")).toBe("unsupported");
    route({ path: "sportsmgmt://e2e/passkey?mode=supported", initial: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(device.secureStore.get("e2ePasskeyMode")).toBe("supported");
  });

  it("'forget' deletes the stored software key (a new phone without sync)", async () => {
    device.secureStore.set("e2eSoftPasskey", "{}");
    const { redirectSystemPath: route } = withVariant("e2e");
    route({ path: "sportsmgmt://e2e/passkey?mode=forget", initial: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(device.secureStore.get("e2eSoftPasskey")).toBeNull();
  });

  it("an unknown mode does nothing", async () => {
    const { redirectSystemPath: route } = withVariant("e2e");
    expect(route({ path: "sportsmgmt://e2e/passkey?mode=bogus", initial: false })).toBe("/");
    await new Promise((r) => setTimeout(r, 0));
    expect(device.secureStore.get("e2ePasskeyMode")).toBeNull();
  });
});

describe("[contracts/links.md] pending invite keeps its kind", () => {
  it("a guardian token still loads through loadPendingInvite", async () => {
    await savePendingInvite(TOKEN);
    expect(await loadPendingInvite()).toBe(TOKEN);
    expect(await loadPendingInviteEntry()).toEqual({ kind: "guardian", token: TOKEN });
  });

  it("an admin token is stored with its kind and is not returned as a guardian token", async () => {
    await savePendingInvite(TOKEN, Date.now(), "admin");
    expect(await loadPendingInviteEntry()).toEqual({ kind: "admin", token: TOKEN });
    expect(await loadPendingInvite()).toBeNull();
    expect(device.secureStore.get(SECURE_KEYS.pendingInvite)).toContain('"kind":"admin"');
  });

  it("a value written by an older build (no kind) reads as guardian", async () => {
    device.secureStore.set(
      SECURE_KEYS.pendingInvite,
      JSON.stringify({ token: TOKEN, savedAt: Date.now() }),
    );
    expect(await loadPendingInviteEntry()).toEqual({ kind: "guardian", token: TOKEN });
  });

  it("expires after an hour for either kind", async () => {
    await savePendingInvite(TOKEN, Date.now() - 2 * 60 * 60 * 1000, "admin");
    expect(await loadPendingInviteEntry()).toBeNull();
  });

  it("clear removes it", async () => {
    await savePendingInvite(TOKEN, Date.now(), "admin");
    await clearPendingInvite();
    expect(await loadPendingInviteEntry()).toBeNull();
  });

  it("captureInvite reads the kind from the link", () => {
    expect(inviteFromUrl(`https://${HOST}/a#t=${TOKEN}`)).toEqual({ kind: "admin", token: TOKEN });
    expect(inviteFromUrl(`https://${HOST}/i#t=${TOKEN}`)).toEqual({
      kind: "guardian",
      token: TOKEN,
    });
    expect(inviteFromUrl(`https://${HOST}/auth/confirm#th=${"a".repeat(64)}`)).toBeNull();
    expect(inviteFromUrl("not a url")).toBeNull();
  });
});

describe("where first sign-in ends", () => {
  it("an admin invite opens the admin accept screen", async () => {
    await renderApp(<View />);
    await savePendingInvite(TOKEN, Date.now(), "admin");
    expect(await finalRoute()).toEqual({ pathname: "/admin-invite/accept", params: { t: TOKEN } });
  });

  it("a guardian invite still opens the guardian accept screen, none opens Kids", async () => {
    await renderApp(<View />);
    expect(await finalRoute()).toBe("/(tabs)/home");
    await savePendingInvite(TOKEN);
    expect(await finalRoute()).toEqual({ pathname: "/invite/accept", params: { t: TOKEN } });
  });
});
