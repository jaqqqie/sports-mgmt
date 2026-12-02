/**
 * Runner plans for the 004 flows (seasons and divisions). Shared helpers: plans.ts. Seeds and checks go through the
 * admin API as Ida (an MFA-checked admin, harness side); Hal (EMAIL) is on the phone and sets his second step up in
 * the flow. Calendar days the flows tap are handed over as regexes in env (`*_LABEL`), computed from the org's today
 * so the flows do not rot (`_lib/pick-date.yaml` taps them by accessibility label: UNVERIFIED, plan R6).
 */
import { assert, type Ctx, type Plan } from "./plans.ts";

const HAL = { first: "Hal", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const ORA = { first: "Ora", last: "Admin" };

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** `iso` plus `n` days (UTC calendar arithmetic; the dates are calendar days, not instants). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A regex for the calendar day's accessibility label: "Tuesday, September 14" (weekday and year optional). UNVERIFIED. */
export function dayLabel(iso: string): string {
  const [, m, d] = iso.split("-").map(Number) as [number, number, number];
  return `(.*, )?${MONTHS[m - 1]} ${d}(,.*)?`;
}

/** The first date from `today + 20` whose day of the month is 5..25 (so a date three days earlier is in the same month). */
function wizardStart(today: string): string {
  let s = addDays(today, 20);
  while (Number(s.slice(8)) < 5 || Number(s.slice(8)) > 25) s = addDays(s, 1);
  return s;
}

/** Env for `_lib/new-season.yaml`: the start and end days of the new season (end is 90 days on) and an end before the start. */
export function wizardDates(c: Ctx, today: string): void {
  const start = wizardStart(today);
  c.env.START_LABEL = dayLabel(start);
  c.env.END_LABEL = dayLabel(addDays(start, 90));
  c.env.BAD_END_LABEL = dayLabel(addDays(start, -3));
}

/** League HCYFL and org Chargers; Ida (EMAIL2, MFA set up) is the first admin; Hal (EMAIL, no second step yet) is a co-admin. */
export async function seasonsOrg(c: Ctx): Promise<string> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Chargers");
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
  const hal = await c.h.adult(c.h.email("hal"), HAL);
  await c.h.addCoAdmin(c.s.orgId, ida, hal);
  c.env.EMAIL = hal.email;
  c.env.EMAIL2 = ida.email;
  c.s.hal = hal;
  c.s.ida = ida;
  c.s.seasons = {};
  c.s.divisions = {};
  return c.h.orgToday(ida, c.s.orgId);
}

/** The four HCYFL grade divisions of US1's independent test. */
const HCYFL = [
  { name: "K–2nd", rangeFrom: 0, rangeTo: 2, weightLimitLb: 75 },
  { name: "3rd–4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
  { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
];

/** "Fall 2027": started 60 days ago, ends in 30 (Current), with the four divisions (`withDivisions` false: none). */
export async function fall2027(c: Ctx, today: string, withDivisions = true): Promise<void> {
  const s = await c.h.createSeason(c.s.ida, c.s.orgId, {
    name: "Fall 2027",
    startDate: addDays(today, -60),
    endDate: addDays(today, 30),
    ageAsOf: addDays(today, -60),
  });
  c.s.seasons["Fall 2027"] = s.id;
  if (!withDivisions) return;
  for (const d of HCYFL) {
    c.s.divisions[d.name] = (await c.h.addDivision(c.s.ida, c.s.orgId, s.id, d)).id;
  }
}

async function season(c: Ctx, name: string) {
  const id = c.s.seasons[name] as string;
  const r = await c.s.ida.get<{
    name: string;
    archived: unknown;
    divisions: { name: string; weightLimitLb: number | null }[];
  }>(`/v1/admin/orgs/${c.s.orgId}/seasons/${id}`);
  return { status: r.status, body: r.body };
}

async function summary(c: Ctx) {
  const r = await c.s.ida.get<{
    seasons: {
      items: { name: string; divisionCount: number }[];
      archivedCount: number;
    };
  }>(`/v1/admin/orgs/${c.s.orgId}`);
  assert(r.status === 200, "Ida reads the org page");
  return r.body.seasons;
}

export const PLANS_004: Record<string, Plan> = {
  "admin-seasons-us1-01-create-empty": {
    seed: async (c) => wizardDates(c, await seasonsOrg(c)),
    checks: [
      async (c) => {
        const s = await summary(c);
        assert(
          s.items.length === 1 &&
            s.items[0]?.name === "Fall 2027" &&
            s.items[0].divisionCount === 5,
          "one season, Fall 2027, with 5 divisions",
        );
      },
    ],
  },
  "admin-seasons-us1-02-validation": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      wizardDates(c, today);
      await fall2027(c, today, false);
      await c.h.addDivision(c.s.ida, c.s.orgId, c.s.seasons["Fall 2027"] as string, {
        name: "5th",
        rangeFrom: 5,
        rangeTo: 5,
      });
    },
    checks: [
      async (c) => {
        const s = await summary(c);
        assert(s.items.length === 1, "the refused wizard saved no season");
        const f = await season(c, "Fall 2027");
        assert(f.body.divisions.length === 1, "the refused division forms saved nothing");
      },
    ],
  },
  "admin-seasons-us1-03-status-order": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      const make = async (
        name: string,
        sport: "tackle_football" | "flag_football" | "cheer",
        from: number,
        to: number,
      ) => {
        const s = await c.h.createSeason(c.s.ida, c.s.orgId, {
          name,
          sport,
          startDate: addDays(today, from),
          endDate: addDays(today, to),
        });
        c.s.seasons[name] = s.id;
      };
      // Creation order is scrambled on purpose: the card orders by status, then newest start.
      await make("Winter 2026 Flag", "flag_football", -400, -300);
      await make("Fall Tackle", "tackle_football", -20, 40);
      await make("Spring Flag", "flag_football", 60, 120);
      await make("Fall Cheer", "cheer", -10, 50);
    },
  },
  "admin-seasons-us2-01-copy": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      wizardDates(c, today);
      await fall2027(c, today);
    },
    checks: [
      async (c) => {
        const s = await summary(c);
        const names = s.items.map((i) => `${i.name}:${i.divisionCount}`).sort();
        assert(
          names.join() === "Fall 2027:4,Fall 2028:4",
          `both seasons have 4 divisions (${names.join()})`,
        );
        const f = await season(c, "Fall 2027");
        const fifth = f.body.divisions.find((d) => d.name === "5th");
        assert(fifth?.weightLimitLb === 120, "Fall 2027's 5th is still 120 lb");
      },
    ],
  },
  "admin-seasons-us3-01-edit-remove": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      c.env.NEW_END_LABEL = dayLabel(addDays(today, 37));
      await fall2027(c, today);
    },
    checks: [
      async (c) => {
        const f = await season(c, "Fall 2027");
        assert(f.body.name === "Fall 2027 Tackle", "the season is renamed");
        assert(
          f.body.divisions.map((d) => d.name).join() === "K–2nd,3rd–4th,5th",
          "the 6th is removed",
        );
      },
    ],
  },
  "admin-seasons-us3-02-archive-restore-delete": {
    variants: ["one-org", "two-orgs"],
    seed: async (c) => {
      const today = await seasonsOrg(c);
      c.env.ORGS = c.variant === "two-orgs" ? "two" : "one";
      await fall2027(c, today);
      for (const [name, from, to] of [
        ["Fall 2026", -400, -300],
        ["Spring 2027 Flag", -200, -100],
      ] as const) {
        const s = await c.h.createSeason(c.s.ida, c.s.orgId, {
          name,
          startDate: addDays(today, from),
          endDate: addDays(today, to),
        });
        c.s.seasons[name] = s.id;
      }
      if (c.variant === "two-orgs") {
        // Hal is also an admin of the Mustangs (Ora, first admin by the operator's invite, adds him).
        const league = await c.h.createLeague("Metro Youth League");
        c.s.org2Id = await c.h.createOrg(league, "Mustangs");
        const ora = await c.h.firstAdmin(c.s.org2Id, c.h.email("ora"), ORA, {
          rpId: c.linksHost,
        });
        await c.h.addCoAdmin(c.s.org2Id, ora, c.s.hal);
      }
    },
    checks: [
      async (c) => {
        const s = await summary(c);
        const names = s.items.map((i) => i.name).sort();
        assert(
          names.join() === "Fall 2026,Fall 2027",
          `Fall 2026 left the card, then came back and was restored (${names.join()})`,
        );
        assert(s.archivedCount === 0, "nothing is archived any more");
      },
    ],
  },
  "admin-seasons-us3-03-conflict": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      await fall2027(c, today);
    },
    checks: [
      async (c) => {
        await c.h.updateSeasonAs(c.s.ida, c.s.orgId, c.s.seasons["Fall 2027"] as string, {
          name: "Fall 2027 Gold",
        });
      },
      async (c) => {
        await c.h.updateDivisionAs(
          c.s.ida,
          c.s.orgId,
          c.s.seasons["Fall 2027"] as string,
          c.s.divisions["5th"] as string,
          { weightLimitLb: 125 },
        );
      },
      async (c) => {
        const f = await season(c, "Fall 2027");
        const fifth = f.body.divisions.find((d) => d.name === "5th");
        assert(fifth?.weightLimitLb === 125, "the phone's refused save overwrote nothing");
        assert(f.body.name === "Fall 2027 Gold", "the season keeps Ida's name");
      },
    ],
  },
  "admin-seasons-nav-01-wizard": {
    seed: async (c) => wizardDates(c, await seasonsOrg(c)),
    checks: [
      async (c) => {
        const s = await summary(c);
        assert(s.items.length === 0, "no season was created by a discarded wizard");
      },
    ],
  },
  "admin-seasons-nav-02-removed-while-open": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      await fall2027(c, today);
      const s = await c.h.createSeason(c.s.ida, c.s.orgId, {
        name: "Spring 2028 Flag",
        sport: "flag_football",
        startDate: addDays(today, 100),
        endDate: addDays(today, 160),
      });
      c.s.seasons["Spring 2028 Flag"] = s.id;
    },
    checks: [
      async (c) => {
        await c.h.seasonCommandAs(
          c.s.ida,
          c.s.orgId,
          c.s.seasons["Spring 2028 Flag"] as string,
          "delete",
        );
      },
      async (c) => {
        const m = await c.h.membershipId(c.s.orgId, c.s.hal);
        const r = await c.s.ida.post(`/v1/admin/orgs/${c.s.orgId}/admins/${m}/remove`);
        assert(r.status === 204, `Ida removes Hal (answered ${r.status})`);
      },
    ],
  },
  "admin-seasons-edge-limit": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      await fall2027(c, today, false);
      const id = c.s.seasons["Fall 2027"] as string;
      // 30 divisions: grades K..12 (13 values) in pairs of one, then ages 3..19 (17 values).
      for (let i = 0; i < 13; i++)
        await c.h.addDivision(c.s.ida, c.s.orgId, id, {
          name: `Grade ${i}`,
          rangeFrom: i,
          rangeTo: i,
        });
      for (let i = 0; i < 17; i++)
        await c.h.addDivision(c.s.ida, c.s.orgId, id, {
          name: `Age ${i + 3}`,
          basis: "age",
          rangeFrom: i + 3,
          rangeTo: i + 3,
        });
      const f = await season(c, "Fall 2027");
      assert(f.body.divisions.length === 30, "30 divisions seeded");
    },
  },
  "a11y-03-seasons-tour": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      wizardDates(c, today);
      await fall2027(c, today);
      // An archived season, so the card shows "Archived seasons (1)" and the archive list has a row.
      const old = await c.h.createSeason(c.s.ida, c.s.orgId, {
        name: "Fall 2026",
        startDate: addDays(today, -400),
        endDate: addDays(today, -300),
      });
      c.s.seasons["Fall 2026"] = old.id;
      await c.h.seasonCommandAs(c.s.ida, c.s.orgId, old.id, "archive");
    },
  },
};
