/**
 * Which flows each simulator pass runs (blocker 29). Pure, so `test/select.test.ts` and `run.ts --list`
 * can check the selection without a simulator.
 */

/** The core set's main flows: every pass-1 (light iPhone 15) flow of `scripts/verify`. */
/** `office-` (blocker 21), `reg-` (25), `roster-` (26) and `sched-` (27) moved in from PENDING when they passed on both phones (2026-12-08/09); 015's `home-` and `manage-` on 2026-12-11. */
export const MAIN =
  /^(us\d|edge|nav|admin-|coach-|office-|reg-|roster-|sched-|home-|manage-|chat-012-(?!a11y))/;

/**
 * Main flows that have never passed on both phones. They run only when named with `--only`
 * (`scripts/verify --flows <prefix>`), never in the default core set; move a prefix into MAIN once its
 * blocker's flows pass on both phones. Empty from 015 (2026-12-11) until 013 added `fees-013-` (2026-12-13).
 */
export const PENDING = /^fees-013-(?!a11y)/;

/**
 * Core set (user decision 2026-11-29: the full two-phone run took ~2 h 05 min): the SE runs only the flows
 * where a small screen most often breaks (keyboard over fields, long forms, sheets, scroll-to-tap).
 */
export const SE_SMOKE =
  /^(us1-01-signin-code|us1-05-add-child|us2-01-invite-share|us2-03-accept-confirm|us3-01-remove|us3-03-handoff|nav-03-child-back-to-kids|nav-04-tab-switch-keeps-stack|admin-us1-01-first-admin-passkey|admin-us2-02-accept-confirm|admin-us3-02-coadmin-reset|admin-seasons-us2-01-copy|admin-teams-us1-01-add|admin-staff-us1-01-invite-coach|coach-us3-01-teams-tab)\./;

export const A11Y = /^(a11y-|chat-012-a11y|fees-013-a11y)/;

export type PassKind = "main" | "se" | "a11y" | "ipad";

/** Flow files (`*.yaml` names) a pass runs. `only`: the `--only` words (substrings of the name). */
export function selectFlows(
  kind: PassKind,
  files: string[],
  o: { only?: string[] | undefined; all?: boolean | undefined } = {},
  pendingRe: RegExp = PENDING,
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
      (base.test(f) || (pending && pendingRe.test(f))) &&
      named(f),
  );
}

export interface Pass {
  id: string;
  device: string;
  appearance: "light" | "dark";
  contentSize: string;
  kind: PassKind;
}

/** The five simulator passes, in run order (plain data; run.ts boots the devices). */
export const ALL_PASSES: Pass[] = [
  {
    id: "light-iphone15",
    device: "iPhone 15",
    appearance: "light",
    contentSize: "large",
    kind: "main",
  },
  {
    id: "light-se",
    device: "iPhone SE (3rd generation)",
    appearance: "light",
    contentSize: "large",
    kind: "se",
  },
  {
    id: "dark-iphone15",
    device: "iPhone 15",
    appearance: "dark",
    contentSize: "large",
    kind: "a11y",
  },
  {
    id: "xxxl-se",
    device: "iPhone SE (3rd generation)",
    appearance: "light",
    contentSize: "accessibility-extra-extra-extra-large",
    kind: "a11y",
  },
  { id: "ipad", device: "iPad (A16)", appearance: "light", contentSize: "large", kind: "ipad" },
];

/** The first pass (in `ALL_PASSES` order) that runs this flow (base or `.yaml` name). */
export function firstPassOf(flow: string): string {
  const file = flow.endsWith(".yaml") ? flow : `${flow}.yaml`;
  const p = ALL_PASSES.find((x) => selectFlows(x.kind, [file], { all: true }).length > 0);
  return (p ?? (ALL_PASSES[0] as Pass)).id;
}

/**
 * The runs (pass + `.yaml` flow names) for a selection. `env.flows`: exact base names (E2E_FLOWS); each
 * pass then keeps only those of its flows, and a named flow also runs when it matches `pending`.
 * Passes with no flow are omitted; no runs at all gives `[]`.
 */
export function selectRuns(
  allFlows: string[],
  passes: Pass[],
  env: {
    flows?: string[] | undefined;
    passes?: string[] | undefined;
    only?: string[] | undefined;
    all?: boolean | undefined;
  },
  pending: RegExp = PENDING,
): { pass: string; flows: string[] }[] {
  const names = env.flows ? new Set(env.flows.map((n) => `${n}.yaml`)) : undefined;
  const only = names ? [...names] : env.only;
  return passes
    .filter((p) => !env.passes || env.passes.includes(p.id))
    .map((p) => {
      const sel = selectFlows(p.kind, allFlows, { only, all: env.all }, pending);
      return { pass: p.id, flows: names ? sel.filter((f) => names.has(f)) : sel };
    })
    .filter((r) => r.flows.length > 0);
}
