/** T034: session helpers (30-day inactivity, local vs global sign-out, tokens). */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { SECURE_KEYS } from "@/auth/secure-storage";
import {
  enforceInactivityLimit,
  getAccessToken,
  INACTIVITY_LIMIT_MS,
  isInactiveTooLong,
  refreshAccessToken,
  sessionExpired,
  signOut,
  touchLastActive,
} from "@/auth/session";
import { createFakeAuth } from "../fake-api/auth";
import { createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 29, 12);

let auth = createFakeAuth();
beforeEach(() => {
  auth = createFakeAuth();
  harness.auth = auth;
  harness.device = createFakeDevice();
});

describe("[FR-005] isInactiveTooLong", () => {
  it("is false at exactly 30 days and true just past it", () => {
    expect(INACTIVITY_LIMIT_MS).toBe(30 * DAY);
    expect(isInactiveTooLong(NOW - 30 * DAY, NOW)).toBe(false);
    expect(isInactiveTooLong(NOW - 30 * DAY - 1, NOW)).toBe(true);
  });
  it("is false for a recent stamp and for no stamp", () => {
    expect(isInactiveTooLong(NOW - DAY, NOW)).toBe(false);
    expect(isInactiveTooLong(null, NOW)).toBe(false);
  });
});

describe("[FR-005] enforceInactivityLimit (at launch)", () => {
  it("signs out locally when the phone sat unused over 30 days", async () => {
    await touchLastActive(NOW - 31 * DAY);
    expect(await enforceInactivityLimit(NOW)).toBe(true);
    expect(auth.signOuts).toEqual(["local"]);
  });

  it("keeps the session within 30 days and leaves the stamp alone (opening to the lock screen is not use)", async () => {
    await touchLastActive(NOW - 29 * DAY);
    expect(await enforceInactivityLimit(NOW)).toBe(false);
    expect(auth.signOuts).toEqual([]);
    expect(harness.device.secureStore.get(SECURE_KEYS.lastActiveAt)).toBe(String(NOW - 29 * DAY));
  });

  it("a phone with no stamp yet is stamped, not signed out", async () => {
    expect(await enforceInactivityLimit(NOW)).toBe(false);
    expect(auth.signOuts).toEqual([]);
    expect(harness.device.secureStore.get(SECURE_KEYS.lastActiveAt)).toBe(String(NOW));
  });
});

describe("[FR-005] signOut", () => {
  it("local: runs the push clean-up first, then signs out with scope local", async () => {
    const order: string[] = [];
    await signOut("local", async () => {
      order.push("unregister");
    });
    order.push(`signOut:${auth.signOuts.join()}`);
    expect(order).toEqual(["unregister", "signOut:local"]);
  });

  it("local: still signs out when the push clean-up fails (offline)", async () => {
    await signOut("local", async () => {
      throw new Error("offline");
    });
    expect(auth.signOuts).toEqual(["local"]);
  });

  it("global: unregisters all pushes first, then signs out with scope global", async () => {
    const before = jest.fn(async () => {});
    await signOut("global", before);
    expect(before).toHaveBeenCalledTimes(1);
    expect(auth.signOuts).toEqual(["global"]);
  });

  it("global: a failed clean-up stops the sign-out so the caller can say there is no connection", async () => {
    await expect(
      signOut("global", async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("offline");
    expect(auth.signOuts).toEqual([]);
  });

  it("sessionExpired (a 401 that a refresh did not fix) signs out locally", async () => {
    await sessionExpired();
    expect(auth.signOuts).toEqual(["local"]);
  });
});

describe("tokens", () => {
  it("returns the access token while signed in and null when signed out", async () => {
    expect(await getAccessToken()).toBe("fake-access-token");
    expect(await refreshAccessToken()).toBe("fake-access-token");
    auth.signedIn = false;
    expect(await getAccessToken()).toBeNull();
    expect(await refreshAccessToken()).toBeNull();
  });
});
