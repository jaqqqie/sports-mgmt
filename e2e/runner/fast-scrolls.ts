/**
 * Scroll steps faster than speed 50 can swipe past an element and fail the flow (013 retro: `fees-013-a11y` skipped
 * the Fees card at speed 90 and passed at 40). New flows use 50 or below. These older steps pass today and are
 * allowed until edited: the list only shrinks (validate.ts fails a file with more fast steps than listed here, and
 * with fewer, so the entry is lowered in the same change).
 */
export const FAST_SCROLLS_ALLOWED: Readonly<Record<string, number>> = {
  "_lib/mfa-after-setup.yaml": 1,
  "_lib/skip-onboarding.yaml": 2,
  "a11y-02-admin-tour.yaml": 6,
  "a11y-03-seasons-tour.yaml": 10,
  "a11y-04-teams-tour.yaml": 4,
  "a11y-05-staff-tour.yaml": 9,
  "admin-seasons-edge-limit.yaml": 1,
  "admin-seasons-us1-01-create-empty.yaml": 1,
  "admin-seasons-us2-01-copy.yaml": 2,
  "admin-seasons-us3-01-edit-remove.yaml": 1,
  "admin-staff-007-us3-office-cards.yaml": 1,
  "admin-staff-007-us4-remove-as.yaml": 1,
  "admin-staff-us1-01-invite-coach.yaml": 2,
  "admin-staff-us2-01-assign.yaml": 1,
  "admin-staff-us2-02-swap-remove.yaml": 1,
  "admin-staff-us2-03-remove-from-staff.yaml": 1,
  "admin-staff-us4-01-staff-page.yaml": 3,
  "admin-teams-us1-01-add.yaml": 1,
  "admin-teams-us2-01-edit-move.yaml": 1,
  "admin-teams-us2-02-archive-restore-delete.yaml": 1,
  "admin-teams-us3-01-remove-division.yaml": 1,
  "admin-teams-us4-01-copy.yaml": 2,
  "chat-012-a11y.yaml": 3,
};

/** The fastest scroll speed a new or edited scroll step may use. */
export const MAX_SCROLL_SPEED = 50;

/** How many steps of a flow's text use a speed above MAX_SCROLL_SPEED. */
export function fastScrolls(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/^\s+speed:\s*(\d+)\s*$/gm))
    if (Number(m[1]) > MAX_SCROLL_SPEED) n++;
  return n;
}

/** The problem with one flow's fast scrolls, or null. `rel` is the path under e2e/flows (e.g. `_lib/x.yaml`). */
export function fastScrollProblem(rel: string, text: string): string | null {
  const have = fastScrolls(text);
  const allowed = FAST_SCROLLS_ALLOWED[rel] ?? 0;
  if (have > allowed)
    return `${have - allowed} scroll step(s) faster than speed ${MAX_SCROLL_SPEED}; use ${MAX_SCROLL_SPEED} or below (fast swipes skip elements)`;
  if (have < allowed)
    return `has ${have} fast scroll step(s) but FAST_SCROLLS_ALLOWED lists ${allowed}: lower its entry in runner/fast-scrolls.ts`;
  return null;
}
