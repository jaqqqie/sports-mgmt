/** `isPushAvailable`: false for the `personal` and `beta` builds (no push entitlement, so no token request), true for the others. */
import { afterEach, describe, expect, it, jest } from "@jest/globals";

function availableFor(variant: string | undefined): boolean {
  let out = true;
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { expoConfig: { extra: { appVariant: variant } } },
    }));
    jest.doMock("expo-notifications", () => ({}));
    jest.doMock("@/api/client", () => ({ api: {} }));
    jest.doMock("@/auth/secure-storage", () => ({
      deleteSecure: jest.fn(),
      getInstallationId: jest.fn(),
      getSecure: jest.fn(),
      SECURE_KEYS: {},
      setSecure: jest.fn(),
    }));
    jest.doMock("@/auth/session", () => ({ currentAdultId: jest.fn() }));
    out = (require("@/push/registration") as { isPushAvailable: () => boolean }).isPushAvailable();
  });
  return out;
}

afterEach(() => {
  jest.resetModules();
});

describe("isPushAvailable", () => {
  it.each(["personal", "beta"])("%s: no push", (v) => expect(availableFor(v)).toBe(false));
  it.each(["dev", "e2e", "prod", undefined])("%s: push", (v) => expect(availableFor(v)).toBe(true));
});
