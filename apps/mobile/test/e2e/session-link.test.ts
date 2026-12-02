/** C1: the e2e-only session link (`sportsmgmt://e2e/session?rt=&uid=[&lock=1]`) seeds a signed-in phone. */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const UID = "11111111-2222-4333-8444-555555555555";
const calls: string[] = [];
const mockRefreshSession = jest.fn(async (_a: { refresh_token: string }) => {
  calls.push("refreshSession");
  return {
    data: { session: { user: { id: UID } } } as { session: { user: { id: string } } | null },
  };
});
const mockSignOut = jest.fn(async (_scope: string) => {
  calls.push("signOut");
});
const mockSetAdultSecure = jest.fn(async (k: string, _u: string, v: string) => {
  calls.push(`setAdultSecure:${k}=${v}`);
});
const mockDeleteSecure = jest.fn(async (k: string) => {
  calls.push(`deleteSecure:${k}`);
});
const mockEnsureFreshInstall = jest.fn(async () => {
  calls.push("ensureFreshInstall");
  return { firstLaunch: false };
});

jest.mock("@/auth/secure-storage", () => ({
  SECURE_KEYS: { pushPromptDue: "pushPromptDue" },
  ADULT_KEYS: { onboarded: "onboarded", biometricEnabled: "biometricEnabled" },
  ensureFreshInstall: () => mockEnsureFreshInstall(),
  setAdultSecure: (k: string, u: string, v: string) => mockSetAdultSecure(k, u, v),
  deleteSecure: (k: string) => mockDeleteSecure(k),
}));
jest.mock("@/auth/supabase", () => ({ getAuth: () => ({ refreshSession: mockRefreshSession }) }));
const mockConstants: { expoConfig: { extra: { appVariant: string } } } = {
  expoConfig: { extra: { appVariant: "e2e" } },
};
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConstants.expoConfig;
    },
  },
}));
jest.mock("@/auth/session", () => ({ signOut: (s: string) => mockSignOut(s) }));

import { E2E_SESSION_LINK_MARKER, handleE2eSessionLink } from "@/e2e/session-link.e2e";

const RT = "refresh_Token-123";
const link = (q: string) => `sportsmgmt://e2e/session?${q}`;
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

beforeEach(() => {
  calls.length = 0;
  mockConstants.expoConfig.extra.appVariant = "e2e";
  jest.clearAllMocks();
  mockRefreshSession.mockImplementation(async () => {
    calls.push("refreshSession");
    return { data: { session: { user: { id: UID } } } };
  });
});

describe("handleE2eSessionLink", () => {
  it("exports the marker", () => {
    expect(E2E_SESSION_LINK_MARKER).toBe("E2E_SESSION_LINK_v1");
  });

  it("does nothing unless appVariant is e2e (recognised, ignored)", async () => {
    mockConstants.expoConfig.extra.appVariant = "personal";
    expect(handleE2eSessionLink(link(`rt=${RT}&uid=${UID}`))).toBe(true);
    await settle();
    expect(calls).toEqual([]);
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });

  it("writes the flags before refreshSession, in order", async () => {
    expect(handleE2eSessionLink(link(`rt=${RT}&uid=${UID}`))).toBe(true);
    await settle();
    expect(calls).toEqual([
      "ensureFreshInstall",
      "setAdultSecure:onboarded=true",
      "deleteSecure:pushPromptDue",
      "refreshSession",
    ]);
    expect(mockRefreshSession).toHaveBeenCalledWith({ refresh_token: RT });
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("lock=1 turns biometric unlock on before refreshSession", async () => {
    expect(handleE2eSessionLink(link(`rt=${RT}&uid=${UID}&lock=1`))).toBe(true);
    await settle();
    expect(calls.indexOf("setAdultSecure:biometricEnabled=true")).toBeGreaterThan(-1);
    expect(calls.indexOf("setAdultSecure:biometricEnabled=true")).toBeLessThan(
      calls.indexOf("refreshSession"),
    );
  });

  it("signs out locally when the session belongs to another user", async () => {
    mockRefreshSession.mockImplementation(async () => {
      calls.push("refreshSession");
      return { data: { session: { user: { id: "someone-else" } } } };
    });
    handleE2eSessionLink(link(`rt=${RT}&uid=${UID}`));
    await settle();
    expect(mockSignOut).toHaveBeenCalledWith("local");
  });

  it("signs out locally when there is no session", async () => {
    mockRefreshSession.mockImplementation(async () => {
      calls.push("refreshSession");
      return { data: { session: null } };
    });
    handleE2eSessionLink(link(`rt=${RT}&uid=${UID}`));
    await settle();
    expect(mockSignOut).toHaveBeenCalledWith("local");
  });

  it.each([
    "https://example.com/i",
    "sportsmgmt://e2e/passkey?mode=forget",
    "sportsmgmt://e2e/session",
    "",
  ])("does not handle %s", (path) => {
    expect(handleE2eSessionLink(path)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("accepts a bare path and a scheme-less form", () => {
    expect(handleE2eSessionLink(`/e2e/session?rt=short&uid=x`)).toBe(true);
    expect(handleE2eSessionLink(`e2e/session?rt=short&uid=x`)).toBe(true);
  });

  it.each([
    ["rt too short", `rt=abc&uid=${UID}`],
    ["rt bad chars", `rt=${"a".repeat(20)}%20x&uid=${UID}`],
    ["rt too long", `rt=${"a".repeat(201)}&uid=${UID}`],
    ["uid not a UUID", `rt=${RT}&uid=not-a-uuid`],
    ["uid missing", `rt=${RT}`],
    ["rt missing", `uid=${UID}`],
  ])("ignores %s: routes home, no auth call", async (_n, q) => {
    expect(handleE2eSessionLink(link(q))).toBe(true);
    await settle();
    expect(calls).toEqual([]);
    expect(mockRefreshSession).not.toHaveBeenCalled();
  });
});
