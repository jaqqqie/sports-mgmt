/**
 * Runner plans for the 020 flows (the Manage root). No new seed world: each journey runs on a world an earlier feature already seeds.
 *  - `manage-020-02-coach-quick-actions` uses 011's head-coach seed (Luis, head coach of 3rd–4th Navy, on the phone).
 * The flow is read-only, so its plan has no `checks`. It passed on the iPhone 15 light pass (2026-12-12).
 */
import { assert, type Plan } from "./plans.ts";
import { PLANS_011 } from "./plans-011.ts";

const seedOf = (plans: Record<string, Plan>, key: string): Plan["seed"] => {
  const plan = plans[key];
  assert(plan, `plan ${key} exists`);
  return plan.seed;
};

export const PLANS_020: Record<string, Plan> = {
  "manage-020-02-coach-quick-actions": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-us4-head-coach")(c),
  },
};
