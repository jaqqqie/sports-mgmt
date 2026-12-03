import type { MfaKind, MfaStatus } from "@sm/contracts";

/** What the Admin gate knows: the service's MFA status plus this phone's own flags (SecureStore, memory). */
export type GateInput = {
  status: MfaStatus | undefined;
  /** The one-time admin notifications pre-prompt was answered (FR-020). null = not read yet. */
  promptAnswered: boolean | null;
  /**
   * `me.admin.receivesUpdates`: I hold an admin role somewhere. Only then is the one-time admin-updates prompt asked
   * (007 FR-009): a registrar or treasurer gets no admin updates, so the prompt would promise notices that never come.
   */
  receivesUpdates: boolean;
  /** Date.now(), so a lock that has ended is ignored. */
  now: number;
};

export type GateState =
  | { name: "loading" }
  | { name: "setup" }
  | { name: "check"; kind: MfaKind; lockedUntil: string | null }
  | { name: "prompt" }
  | { name: "open" };

/**
 * The Admin gate (plan "Flow: first admin", "Flow: MFA check"; FR-006, FR-007): which screen stands in front of the
 * Admin stack. `open` is the only state that renders the stack, and it needs a passed check.
 */
export function gateStateFor(input: GateInput): GateState {
  const { status } = input;
  if (!status || input.promptAnswered === null) {
    return { name: "loading" };
  }
  if (!status.factor) return { name: "setup" };
  if (!status.check.fresh) {
    const locked = status.lockedUntil !== null && Date.parse(status.lockedUntil) > input.now;
    return {
      name: "check",
      kind: status.factor.kind,
      lockedUntil: locked ? status.lockedUntil : null,
    };
  }
  if (input.receivesUpdates && !input.promptAnswered) return { name: "prompt" };
  return { name: "open" };
}
