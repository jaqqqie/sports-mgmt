/**
 * Runner plan for the 016 flow (Needs you on Home). Seed (the 009 cast, through the public API as harness personas): league HCYFL, org Boerne Youth Chargers; Ida (harness) first admin.
 * "Fall 2027" (starts in 60 days) is open and Leo Ortega is registered for it by Priya (so the Chargers are an org Leo has played with); "Spring 2028" (starts in 200 days, after Fall ends)
 * has its registration open with a close date in 40 days. Sofia (Priya's second child) has no registration, so the row names Leo only. Priya (harness) is on the phone as EMAIL.
 * Env: EMAIL (Priya), SPRING_ID (the season id: the row and button test ids), LEO_ID. Every date is taken from the org's today, so the flow does not rot at any hour.
 * No harness-check markers in the flow, so no `checks`. Passed on the iPhone 15 (light) on 2026-12-12.
 */
import type { Plan } from "./plans.ts";
import { assert } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { chargers, dobForAge, openAsIda, registerAs, saveDetails, season } from "./plans-009.ts";

const PRIYA = { first: "Priya", last: "Ortega" };

export const PLANS_016: Record<string, Plan> = {
  "home-016-01-needs-you-sign-up": {
    seed: async (c) => {
      const today = await chargers(c);
      await season(c, today, "Fall 2027", 60);
      await season(c, today, "Spring 2028", 200);
      const priya = await c.h.adult(c.h.email("priya"), PRIYA);
      c.s.alice = priya;
      c.env.EMAIL = priya.email; // Priya is on the phone, not Hal
      const asOf = addDays(addDays(today, 60), 30);
      const leo = (
        await c.h.createChild(priya, { first: "Leo", last: "Ortega" }, dobForAge(asOf, 9))
      ).id;
      const sofia = (
        await c.h.createChild(priya, { first: "Sofia", last: "Ortega" }, dobForAge(asOf, 10))
      ).id;
      assert(sofia !== leo, "two children");
      c.env.LEO_ID = leo;
      await saveDetails(priya, leo); // 047: the Details step has nothing left to ask
      const fall = await openAsIda(c, "Fall 2027", addDays(today, 30));
      await registerAs(priya, fall.code, leo, "3", c.s.divisions["Fall 2027:3rd–4th"] as string);
      await openAsIda(c, "Spring 2028", addDays(today, 40));
      c.env.SPRING_ID = c.s.seasons["Spring 2028"] as string;
    },
  },
};
