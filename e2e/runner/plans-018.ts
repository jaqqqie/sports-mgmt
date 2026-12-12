/**
 * Runner plan for the 018 flow (the child page: switcher, More options). Seed: the 011 world (org Boerne Youth Chargers, Fall 2027 starting tomorrow,
 * team 3rd–4th Navy), Priya Ortega (harness) the guardian of Leo Ortega and Sofia Ortega, both on Navy, and one Navy practice three days after the
 * org's today (so the child page shows its Next up card). Env: EMAIL (Priya), SOFIA_ID.
 */
import type { Persona } from "./harness.ts";
import type { Plan } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { addEvent, kid, practice, TH, world } from "./plans-011.ts";

export const PLANS_018: Record<string, Plan> = {
  "nav-018-01-child-switch-more": {
    seed: async (c) => {
      const w = await world(c, 1, true);
      const navy = `${TH} Navy`;
      const priya = w.priya as Persona;
      c.env.EMAIL = priya.email;
      await kid(c, w, priya, "Leo", "Ortega", navy);
      c.env.SOFIA_ID = (await kid(c, w, priya, "Sofia", "Ortega", navy)).childId;
      await addEvent(c, navy, practice(addDays(w.today, 3)));
    },
  },
};
