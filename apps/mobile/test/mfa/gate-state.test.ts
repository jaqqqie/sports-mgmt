/** [US1-3] [US1-6] [FR-007] [FR-008] The AdminGate state machine: no factor / check / locked / prompt / open. */
import { describe, expect, it } from "@jest/globals";
import { type GateInput, gateStateFor } from "@/features/admin/gateState";
import { mfaStatus } from "../fake-api/mfa";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const base = (over: Partial<GateInput> = {}): GateInput => ({
  status: mfaStatus({ factor: "passkey", fresh: true }),
  promptAnswered: true,
  now: NOW,
  receivesUpdates: true,
  ...over,
});

describe("gateStateFor", () => {
  it("is loading until the status and the local flags are known", () => {
    expect(gateStateFor(base({ status: undefined })).name).toBe("loading");
    expect(gateStateFor(base({ promptAnswered: null })).name).toBe("loading");
  });

  it("no factor -> setup", () => {
    expect(gateStateFor(base({ status: mfaStatus() })).name).toBe("setup");
  });

  it("a factor and no passed check -> check", () => {
    expect(gateStateFor(base({ status: mfaStatus({ factor: "totp" }) }))).toEqual({
      name: "check",
      kind: "totp",
      lockedUntil: null,
    });
  });

  it("locked in the future -> the check, carrying the retry time; a past lock is ignored", () => {
    const until = new Date(NOW + 10 * 60_000).toISOString();
    expect(
      gateStateFor(base({ status: mfaStatus({ factor: "totp", lockedUntil: until }) })),
    ).toEqual({ name: "check", kind: "totp", lockedUntil: until });
    const past = new Date(NOW - 1000).toISOString();
    expect(
      gateStateFor(base({ status: mfaStatus({ factor: "totp", lockedUntil: past }) })),
    ).toMatchObject({ lockedUntil: null });
  });

  it("fresh, prompt not answered -> prompt", () => {
    expect(gateStateFor(base({ promptAnswered: false })).name).toBe("prompt");
  });

  it("fresh and everything answered -> open (the only state that renders children)", () => {
    expect(gateStateFor(base()).name).toBe("open");
  });

  it("nothing is open for an admin who is not fresh, whatever else is true", () => {
    const states = [
      mfaStatus({ factor: "passkey" }),
      mfaStatus({ factor: "totp", lockedUntil: new Date(NOW + 60_000).toISOString() }),
      mfaStatus(),
    ].map((status) => gateStateFor(base({ status })).name);
    expect(states).not.toContain("open");
  });
});
