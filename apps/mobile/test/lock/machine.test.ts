/**
 * T038 [US1] Lock machine: pure reducer in apps/mobile/src/lock/machine.ts (plan "Biometric lock").
 * Covers FR-003 (lock after more than 5 minutes in the background or on restart) and FR-004
 * (3 failures or unavailable biometrics -> email fallback; biometrics never replace sign-in).
 *
 * Shape these tests pin (the plan names states and events; the field names below are the one
 * decision this file adds, so the implementer needs no guessing):
 *   type LockStatus = "disabled" | "unlocked" | "locked" | "fallback";
 *   type LockState  = { status: LockStatus; failures: number; backgroundedAt: number | null };
 *   export const initialLockState: LockState;   // { status: "disabled", failures: 0, backgroundedAt: null }
 *   export function lockReducer(state: LockState, event: LockEvent): LockState;
 *   LockEvent = { type: "COLD_START" } | { type: "BACKGROUND"; at: number } | { type: "FOREGROUND"; at: number }
 *             | { type: "AUTH_OK" } | { type: "AUTH_FAIL"; code: string } | { type: "USE_EMAIL" }
 *             | { type: "DISABLE" } | { type: "ENABLE" };
 * `at` is epoch milliseconds. The reducer reads no clock and imports nothing from react-native.
 *
 * Spike S2 (research.md): AppState goes `inactive` (not `background`) while the Face ID sheet is up,
 * so only `background` may produce BACKGROUND. That mapping lives in LockGate and is tested in
 * lock-gate.test.tsx; here: a FOREGROUND with no preceding BACKGROUND never locks.
 */
import { describe, expect, it } from "@jest/globals";
import { initialLockState, type LockEvent, type LockState, lockReducer } from "@/lock/machine";

const run = (events: LockEvent[], from: LockState = initialLockState): LockState =>
  events.reduce(lockReducer, from);

const unlocked: LockState = { status: "unlocked", failures: 0, backgroundedAt: null };
const locked: LockState = { status: "locked", failures: 0, backgroundedAt: null };
const T0 = 1_800_000_000_000; // an arbitrary epoch ms; only differences matter

describe("[FR-003] enabling and cold start", () => {
  it("starts disabled with no failures", () => {
    expect(initialLockState).toEqual({ status: "disabled", failures: 0, backgroundedAt: null });
  });

  it("ENABLE from disabled unlocks (the user just authenticated to turn it on)", () => {
    expect(run([{ type: "ENABLE" }]).status).toBe("unlocked");
  });

  it("COLD_START while enabled locks", () => {
    expect(run([{ type: "ENABLE" }, { type: "COLD_START" }]).status).toBe("locked");
  });

  it("COLD_START while disabled stays disabled (no lock when the user never opted in)", () => {
    expect(run([{ type: "COLD_START" }]).status).toBe("disabled");
  });

  it("ENABLE while already locked does not unlock it", () => {
    expect(run([{ type: "ENABLE" }], locked).status).toBe("locked");
  });
});

describe("[FR-003] [US1-3] lock interval: more than 5 minutes (300,000 ms) in the background", () => {
  // Arithmetic: foreground - background = 299,999 ms is not more than 300,000 -> stays unlocked;
  // 300,000 ms is not "more than" 5 minutes -> stays unlocked; 300,001 ms is more -> locks.
  it("299,999 ms in the background stays unlocked", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 299_999 },
      ],
      unlocked,
    );
    expect(s.status).toBe("unlocked");
  });

  it("exactly 300,000 ms stays unlocked (the spec says 'more than 5 minutes')", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 300_000 },
      ],
      unlocked,
    );
    expect(s.status).toBe("unlocked");
  });

  it("300,001 ms locks", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 300_001 },
      ],
      unlocked,
    );
    expect(s.status).toBe("locked");
  });

  it("a long absence (hours) locks", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 6 * 3_600_000 },
      ],
      unlocked,
    );
    expect(s.status).toBe("locked");
  });

  it("clock moved back (foreground earlier than background) locks", () => {
    // now < backgroundedAt: elapsed would be negative, which proves nothing about how long
    // the app was away, so the safe answer is to lock (plan "Biometric lock").
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 - 1 },
      ],
      unlocked,
    );
    expect(s.status).toBe("locked");
  });

  it("a short return resets the background mark: two short trips do not add up to a lock", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 200_000 },
        { type: "BACKGROUND", at: T0 + 200_001 },
        { type: "FOREGROUND", at: T0 + 400_000 }, // 199,999 ms since the second background
      ],
      unlocked,
    );
    expect(s).toEqual({ status: "unlocked", failures: 0, backgroundedAt: null });
  });

  it("FOREGROUND with no BACKGROUND before it never locks (inactive-only trips, spike S2)", () => {
    expect(run([{ type: "FOREGROUND", at: T0 + 10_000_000 }], unlocked).status).toBe("unlocked");
  });

  it("while disabled, background and foreground change nothing", () => {
    const s = run([
      { type: "BACKGROUND", at: T0 },
      { type: "FOREGROUND", at: T0 + 10_000_000 },
    ]);
    expect(s.status).toBe("disabled");
  });

  it("while locked, background and foreground keep it locked", () => {
    const s = run(
      [
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 1 },
      ],
      locked,
    );
    expect(s.status).toBe("locked");
  });
});

describe("[FR-003] [FR-004] unlocking and failures", () => {
  it("AUTH_OK unlocks and clears the failure count", () => {
    const s = run([{ type: "AUTH_OK" }], { ...locked, failures: 2 });
    expect(s).toEqual({ status: "unlocked", failures: 0, backgroundedAt: null });
  });

  it.each(["authentication_failed", "user_cancel", "system_cancel", "app_cancel"])(
    "[US1-4] %s counts as a failure: 1 and 2 stay locked, the 3rd goes to fallback",
    (code) => {
      const fail: LockEvent = { type: "AUTH_FAIL", code };
      expect(run([fail], locked)).toMatchObject({ status: "locked", failures: 1 });
      expect(run([fail, fail], locked)).toMatchObject({ status: "locked", failures: 2 });
      expect(run([fail, fail, fail], locked)).toMatchObject({ status: "fallback" });
    },
  );

  it("[US1-4] mixed counted codes add up to 3", () => {
    const s = run(
      [
        { type: "AUTH_FAIL", code: "user_cancel" },
        { type: "AUTH_FAIL", code: "authentication_failed" },
        { type: "AUTH_FAIL", code: "system_cancel" },
      ],
      locked,
    );
    expect(s.status).toBe("fallback");
  });

  it("[US1-4] a success between failures resets the count", () => {
    const fail: LockEvent = { type: "AUTH_FAIL", code: "authentication_failed" };
    const s = run(
      [
        fail,
        fail,
        { type: "AUTH_OK" },
        { type: "BACKGROUND", at: T0 },
        { type: "FOREGROUND", at: T0 + 300_001 },
        fail,
      ],
      locked,
    );
    expect(s).toMatchObject({ status: "locked", failures: 1 });
  });

  it.each(["not_enrolled", "not_available", "passcode_not_set", "lockout"])(
    "[FR-004] unavailable code %s goes to fallback immediately",
    (code) => {
      expect(run([{ type: "AUTH_FAIL", code }], locked)).toMatchObject({ status: "fallback" });
    },
  );

  it("[FR-004] fallback does not unlock on AUTH_OK: biometrics never replace sign-in", () => {
    const s = run([{ type: "AUTH_OK" }], { status: "fallback", failures: 3, backgroundedAt: null });
    expect(s.status).toBe("fallback");
  });

  it("[US1-4] USE_EMAIL leaves the lock: the session is signed out, so the machine disables", () => {
    const s = run([{ type: "USE_EMAIL" }], {
      status: "fallback",
      failures: 3,
      backgroundedAt: null,
    });
    expect(s).toEqual({ status: "disabled", failures: 0, backgroundedAt: null });
  });

  it("DISABLE from any state disables and clears counters", () => {
    for (const from of [
      unlocked,
      locked,
      { status: "fallback", failures: 3, backgroundedAt: null } as LockState,
    ]) {
      expect(run([{ type: "DISABLE" }], from)).toEqual({
        status: "disabled",
        failures: 0,
        backgroundedAt: null,
      });
    }
  });

  it("AUTH_FAIL while unlocked or disabled changes nothing", () => {
    const fail: LockEvent = { type: "AUTH_FAIL", code: "authentication_failed" };
    expect(run([fail], unlocked)).toEqual(unlocked);
    expect(run([fail])).toEqual(initialLockState);
  });
});

describe("reducer is pure", () => {
  it("does not mutate its input and is deterministic", () => {
    const frozen: LockState = Object.freeze({
      status: "unlocked",
      failures: 0,
      backgroundedAt: null,
    });
    const ev: LockEvent = { type: "BACKGROUND", at: T0 };
    const a = lockReducer(frozen, ev);
    const b = lockReducer(frozen, ev);
    expect(a).toEqual(b);
    expect(a).not.toBe(frozen);
    expect(frozen).toEqual({ status: "unlocked", failures: 0, backgroundedAt: null });
  });
});
