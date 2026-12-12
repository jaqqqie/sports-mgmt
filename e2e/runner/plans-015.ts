/**
 * Runner plans for the 015 flows (Home, Schedule list, five icon tabs). No new seed world: each journey runs on a world an earlier feature already seeds and checks, so the cast
 * is the specs' own (Priya Ortega, guardian of Leo, on 3rd–4th Navy; Luis Ortega, head coach of Navy; Marcus Reyes, an admin who also coaches 6th Navy).
 *  - `home-015-01-event-back` seeds two of Leo's events today (soon(), plans-011.ts); the other Home flows use 011's guardian seed (`sched-011-us5-guardian`: Fall 2027 starts tomorrow, Navy events at day+2 (cancelled for lightning), day+3 and day+4 (a game moved to 9:00 AM)), so
 *    no event falls today and the banner shows "Nothing on today" with the next event as its card; the bell flow uses 011's urgent-notice seed (Priya's pinned cancel notice).
 *  - `manage-015-01-coach-team` uses 011's head-coach seed (Luis on the phone, Navy practices and a game).
 *  - `manage-015-02-coach-admin-check` uses 006's staff page seed and puts Marcus on the phone as EMAIL (he is a co-admin with no second step yet, and head coach of 6th Navy).
 * The flows carry no harness-check markers, so no plan has `checks` (validate counts them). Written and validated statically; NOT run (release blocker: phone runs).
 */
import type { Persona } from "./harness.ts";
import { assert, type Plan } from "./plans.ts";
import { PLANS_006 } from "./plans-006.ts";
import { addEvent, game, kid, PLANS_011, practice, soon, TH, world } from "./plans-011.ts";

const seedOf = (plans: Record<string, Plan>, key: string): Plan["seed"] => {
  const plan = plans[key];
  assert(plan, `plan ${key} exists`);
  return plan.seed;
};

export const PLANS_015: Record<string, Plan> = {
  // Two of Leo's events today, not ended when the flow runs, so the banner has two cards to swipe (E1 a practice, E2 a game): soon() puts them about two hours ahead
  // on the org clock, the second 30 minutes later. Past about 21:30 org time soon() falls to tomorrow, so they start at 20:00 and 20:30 instead and end at 23:59:
  // the family read keeps today's events until they end. The flow needs a few minutes before midnight, org time.
  "home-015-01-event-back": {
    seed: async (c) => {
      const w = await world(c, 0, true);
      const navy = `${TH} Navy`;
      const priya = w.priya as Persona;
      c.env.EMAIL = priya.email; // Priya is on the phone, not Hal
      await kid(c, w, priya, "Leo", "Ortega", navy);
      const soonest = soon(w.today);
      const s =
        soonest.date === w.today
          ? soonest
          : { date: w.today, start: "20:00", later: "20:30", end: "23:59" };
      c.env.E1_ID = await addEvent(c, navy, practice(s.date, s.start, s.end));
      c.env.E2_ID = await addEvent(c, navy, game(s.date, s.later, s.end, null));
    },
  },
  "home-015-02-full-schedule": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-us5-guardian")(c),
  },
  "home-015-03-account-signout": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-us5-guardian")(c),
  },
  "home-015-04-bell-notice": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-nav-01-urgent-notice")(c),
  },
  "manage-015-01-coach-team": {
    seed: async (c) => seedOf(PLANS_011, "sched-011-us4-head-coach")(c),
  },
  "manage-015-02-coach-admin-check": {
    seed: async (c) => {
      await seedOf(PLANS_006, "admin-staff-us4-01-staff-page")(c);
      const marcus = c.s.people.marcus as Persona;
      assert(marcus, "Marcus was seeded");
      c.env.EMAIL = marcus.email; // Marcus is on the phone, not Hal
    },
  },
};
