/**
 * Runner plan for the 017 flow (Schedule's Month view). Seed: the 011 world (org Boerne Youth Chargers, Fall 2027 starting tomorrow, team 3rd–4th Navy),
 * Priya Ortega (harness) the guardian of Leo Ortega on Navy, and one Navy practice E2 three days after the org's today, 6:00-7:30 PM.
 * Env: EMAIL (Priya), E2_ID, E2_DATE (yyyy-mm-dd: the day cell's id), MONTH_STEP ("1" when E2's month is after today's, so the flow taps ›; else "0").
 * Every date is taken from the org's today (America/Chicago, ADR 0013), the zone the simulator's clock is in, so the flow does not rot.
 */
import type { Persona } from "./harness.ts";
import type { Plan } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { addEvent, kid, practice, TH, world } from "./plans-011.ts";

export const PLANS_017: Record<string, Plan> = {
  "home-017-01-month-day-event": {
    seed: async (c) => {
      const w = await world(c, 1, true);
      const navy = `${TH} Navy`;
      const priya = w.priya as Persona;
      c.env.EMAIL = priya.email; // Priya is on the phone, not Hal
      await kid(c, w, priya, "Leo", "Ortega", navy);
      const date = addDays(w.today, 3);
      c.env.E2_ID = await addEvent(c, navy, practice(date));
      c.env.E2_DATE = date;
      c.env.MONTH_STEP = date.slice(0, 7) === w.today.slice(0, 7) ? "0" : "1";
    },
  },
};
