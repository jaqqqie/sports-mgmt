/**
 * The biometric lock as a pure reducer (plan "Biometric lock"; FR-003, FR-004). No React Native
 * imports and no clock: events carry their own time (`at`, epoch ms), so it is unit-testable.
 */
export type LockStatus = "disabled" | "unlocked" | "locked" | "fallback";

export type LockState = {
  status: LockStatus;
  /** Counted failed or cancelled prompts since the last success. */
  failures: number;
  /** When the app went to the background, while unlocked; null otherwise. */
  backgroundedAt: number | null;
};

export type LockEvent =
  | { type: "COLD_START" }
  | { type: "BACKGROUND"; at: number }
  | { type: "FOREGROUND"; at: number }
  | { type: "AUTH_OK" }
  | { type: "AUTH_FAIL"; code: string }
  | { type: "USE_EMAIL" }
  | { type: "DISABLE" }
  | { type: "ENABLE" };

export const initialLockState: LockState = {
  status: "disabled",
  failures: 0,
  backgroundedAt: null,
};

/** FR-003: the app locks after MORE than this long in the background. */
export const LOCK_AFTER_MS = 300_000;
/** FR-004: this many failed or cancelled prompts offer the email fallback. */
export const MAX_FAILURES = 3;

/** Prompt results that mean biometrics cannot be used at all: fall back at once. */
const UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  "not_enrolled",
  "not_available",
  "passcode_not_set",
  "lockout",
]);

const locked = (): LockState => ({ status: "locked", failures: 0, backgroundedAt: null });

export function lockReducer(state: LockState, event: LockEvent): LockState {
  switch (event.type) {
    case "ENABLE":
      return state.status === "disabled"
        ? { status: "unlocked", failures: 0, backgroundedAt: null }
        : state;
    case "DISABLE":
    case "USE_EMAIL":
      return initialLockState;
    case "COLD_START":
      return state.status === "unlocked" ? locked() : state;
    case "BACKGROUND":
      return state.status === "unlocked" ? { ...state, backgroundedAt: event.at } : state;
    case "FOREGROUND": {
      if (state.status !== "unlocked" || state.backgroundedAt === null) return state;
      const elapsed = event.at - state.backgroundedAt;
      // A negative elapsed time means the clock moved back: that proves nothing, so lock.
      return elapsed > LOCK_AFTER_MS || elapsed < 0 ? locked() : { ...state, backgroundedAt: null };
    }
    case "AUTH_OK":
      return state.status === "locked"
        ? { status: "unlocked", failures: 0, backgroundedAt: null }
        : state;
    case "AUTH_FAIL": {
      if (state.status !== "locked") return state;
      if (UNAVAILABLE_CODES.has(event.code)) return { ...state, status: "fallback" };
      const failures = state.failures + 1;
      return { ...state, failures, status: failures >= MAX_FAILURES ? "fallback" : "locked" };
    }
  }
}
