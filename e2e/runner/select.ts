/**
 * Which flows each simulator pass runs (blocker 29). Pure, so `test/select.test.ts` and `run.ts --list`
 * can check the selection without a simulator.
 */

/** The core set's main flows: every pass-1 (light iPhone 15) flow of `scripts/verify`. */
/** `office-` (blocker 21), `reg-` (25) and `roster-` (26) moved in from PENDING when they passed on both phones (2026-12-08/09). */
export const MAIN = /^(us\d|edge|nav|admin-|coach-|office-|reg-|roster-|chat-012-(?!a11y))/;

/**
 * Main flows of 011 that have never passed (blocker 27). They run only when named with
 * `--only` (`scripts/verify --flows reg-009-`), never in the default core set; move a prefix into MAIN
 * once its blocker's flows pass on both phones.
 */
export const PENDING = /^(sched-)/;

/**
 * Core set (user decision 2026-11-29: the full two-phone run took ~2 h 05 min): the SE runs only the flows
 * where a small screen most often breaks (keyboard over fields, long forms, sheets, scroll-to-tap).
 */
export const SE_SMOKE =
  /^(us1-01-signin-code|us1-05-add-child|us2-01-invite-share|us2-03-accept-confirm|us3-01-remove|us3-03-handoff|nav-03-child-back-to-kids|nav-04-tab-switch-keeps-stack|admin-us1-01-first-admin-passkey|admin-us2-02-accept-confirm|admin-us3-02-coadmin-reset|admin-seasons-us2-01-copy|admin-teams-us1-01-add|admin-staff-us1-01-invite-coach|coach-us3-01-teams-tab)\./;

export const A11Y = /^(a11y-|chat-012-a11y)/;

export type PassKind = "main" | "se" | "a11y" | "ipad";

/** Flow files (`*.yaml` names) a pass runs. `only`: the `--only` words (substrings of the name). */
export function selectFlows(
  kind: PassKind,
  files: string[],
  o: { only?: string[] | undefined; all?: boolean } = {},
): string[] {
  const named = (f: string) => !o.only || o.only.some((w) => f.includes(w));
  const base =
    kind === "main"
      ? MAIN
      : kind === "se"
        ? o.all
          ? MAIN
          : SE_SMOKE
        : kind === "a11y"
          ? A11Y
          : /^ipad-/;
  const pending = (kind === "main" || kind === "se") && o.only !== undefined;
  return files.filter(
    (f) =>
      f.endsWith(".yaml") &&
      !f.startsWith("_") &&
      (base.test(f) || (pending && PENDING.test(f))) &&
      named(f),
  );
}
