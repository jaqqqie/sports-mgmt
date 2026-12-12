/**
 * Runner plans for the 020 flows (the Manage root). No new seed world: each journey runs on a world an earlier feature already seeds.
 *  - `manage-020-01-admin-todo` uses 010's no-team seed (Hal, admin of one org, on the phone; Lily and Zoe with no team, Mia with no division: 3 sign-ups with no team in Fall 2027).
 *  - `manage-020-02-coach-quick-actions` uses 011's head-coach seed (Luis, head coach of 3rd–4th Navy, on the phone).
 * Both flows are read-only, so no plan has `checks`. Both passed on the iPhone 15 light pass (2026-12-12).
 */
import { assert, type Plan } from "./plans.ts";
import { PLANS_010 } from "./plans-010.ts";
import { PLANS_011 } from "./plans-011.ts";

const seedOf = (plans: Record<string, Plan>, key: string): Plan["seed"] => {
  const plan = plans[key];
  assert(plan, `plan ${key} exists`);
  return plan.seed;
};

export const PLANS_020: Record<string, Plan> = {
  "manage-020-01-admin-todo": {
    seed: async (c) => seedOf(PLANS_010, "roster-010-us2-no-team-assign")(c),
  },
  "manage-020-02-coach-quick-actions": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-us4-head-coach")(c),
  },
};
