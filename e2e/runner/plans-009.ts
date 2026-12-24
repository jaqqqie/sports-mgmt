/**
 * Runner plans for the 009 flows (registration). Seeds and checks go through the public API as harness personas (Ida: an admin; Priya, Sam, Rosa, Daniel: guardians) and the owner connection for
 * read-only assertions; Hal (an admin) is on the phone. Every season is dated from the org's today (America/Chicago), so the flows do not rot.
 * Written and validated statically; NOT run (simulator runs are paused; release blocker 25). Assumption to confirm at the first run: a value a CHECK puts in `c.env` (REG_LINK) reaches the segments after it.
 */
import { randomUUID } from "node:crypto";
import type { Persona } from "./harness.ts";
import { assert, type Ctx, fresh, type Plan } from "./plans.ts";
import { addDays, dayLabel } from "./plans-004.ts";

const HAL = { first: "Hal", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const PRIYA = { first: "Priya", last: "Ortega" };
const SAM = { first: "Sam", last: "Ortega" };
const ROSA = { first: "Rosa", last: "Castillo" };
const DANIEL = { first: "Daniel", last: "Castillo" };
const WORDING = "registration.sharing.v2";
const DIVISIONS = [
  { name: "K–2nd", rangeFrom: 0, rangeTo: 2, weightLimitLb: 75 },
  { name: "3rd–4th", rangeFrom: 3, rangeTo: 4, weightLimitLb: 100 },
  { name: "5th", rangeFrom: 5, rangeTo: 5, weightLimitLb: 120 },
  { name: "6th", rangeFrom: 6, rangeTo: 6, weightLimitLb: 130 },
];

/** A birth date that makes the child exactly `age` whole years old on `asOf`. */
export function dobForAge(asOf: string, age: number): string {
  const d = new Date(`${asOf}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - age);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** League HCYFL, org Chargers; Ida (harness) first admin; Hal a co-admin. Hal's address is `hal` ("EMAIL") unless `halKey` says otherwise. */
export async function chargers(c: Ctx, halKey = "EMAIL"): Promise<string> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Boerne Youth Chargers");
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA);
  const hal = await c.h.adult(c.h.email("hal"), HAL);
  await c.h.addCoAdmin(c.s.orgId, ida, hal);
  c.env[halKey] = hal.email;
  c.s.hal = hal;
  c.s.ida = ida;
  c.s.seasons = {};
  c.s.divisions = {};
  return c.h.orgToday(ida, c.s.orgId);
}

/** A season with the four grade divisions: starts `startIn` days from today, ends 90 days after, grades and ages as of start + 30. */
export async function season(c: Ctx, today: string, name: string, startIn: number): Promise<void> {
  const start = addDays(today, startIn);
  const s = await c.h.createSeason(c.s.ida, c.s.orgId, {
    name,
    startDate: start,
    endDate: addDays(start, 90),
    ageAsOf: addDays(start, 30),
  });
  c.s.seasons[name] = s.id;
  for (const d of DIVISIONS)
    c.s.divisions[`${name}:${d.name}`] = (await c.h.addDivision(c.s.ida, c.s.orgId, s.id, d)).id;
}

const seasonUrl = (c: Ctx, name: string) =>
  `/v1/admin/orgs/${c.s.orgId}/seasons/${c.s.seasons[name]}`;

/** Ida opens registration for a season; returns the link and its code. */
export async function openAsIda(
  c: Ctx,
  name: string,
  closeDate: string | null = null,
): Promise<{ link: string; code: string }> {
  const r = await c.s.ida.post<{ registration: { link: string } }>(
    `${seasonUrl(c, name)}/registration/open`,
    { expectedVersion: null, closeDate },
  );
  assert(r.status === 200, `open registration answered ${r.status}`);
  const link = r.body.registration.link;
  const m = /r#c=([A-Za-z0-9_-]{22})$/.exec(link);
  assert(m !== null, "the link ends with r#c=<22 characters>");
  return { link, code: (m as RegExpExecArray)[1] as string };
}

export async function registerAs(
  p: Persona,
  code: string,
  childId: string,
  grade: string,
  divisionId: string | null,
  /** 047: sent under wording version 3; without it, version 2, which shares no details. */
  details?: Record<string, unknown>,
  /** 049: for a season with waivers. */
  signatures?: Record<string, unknown>,
): Promise<string> {
  const id = randomUUID();
  const r = await p.post<{ registrationId: string }>("/v1/registrations", {
    id,
    code,
    childId,
    grade,
    divisionId,
    ...(details
      ? { sharingWordingVersion: "registration.sharing.v3", details }
      : { sharingWordingVersion: WORDING }),
    ...(signatures ? { signatures } : {}),
  });
  assert(r.status === 201, `register answered ${r.status}`);
  return r.body.registrationId;
}

const DETAILS = {
  address: { line1: "12 Example Oak Lane", line2: null, city: "Boerne", state: "TX", zip: "78006" },
  contact_1: { name: "Elena Ortega", relationship: "Grandmother", phone: "+18305550141" },
  health: { nothing: true, note: null },
} as const;

/**
 * 047: a parent's saved details for a child, so the sign-up's Details step has nothing left to ask
 * (every season asks for these three). Leave an item out to have the phone fill it in.
 */
export async function saveDetails(
  p: Persona,
  childId: string,
  which: readonly (keyof typeof DETAILS)[] = ["address", "contact_1", "health"],
): Promise<void> {
  const items = Object.fromEntries(which.map((k) => [k, { version: null, value: DETAILS[k] }]));
  const r = await p.call("PUT", `/v1/children/${childId}/details`, { items });
  assert(r.status === 200, `save details answered ${r.status}`);
}

/** Priya (c.s.alice) with Leo (9 on the as-of date) and Sofia (10); Sam (c.s.bob) is a guardian of both. */
async function ortegas(
  c: Ctx,
  asOf: string,
  key = "EMAIL2",
): Promise<{ leo: string; sofia: string }> {
  const priya = await c.h.adult(c.h.email("priya"), PRIYA);
  const sam = await c.h.adult(c.h.email("sam"), SAM);
  c.s.alice = priya;
  c.s.bob = sam;
  c.env[key] = priya.email;
  const leo = (await c.h.createChild(priya, { first: "Leo", last: "Ortega" }, dobForAge(asOf, 9)))
    .id;
  const sofia = (
    await c.h.createChild(priya, { first: "Sofia", last: "Ortega" }, dobForAge(asOf, 10))
  ).id;
  await c.h.addGuardian(priya, leo, sam, "father");
  await c.h.addGuardian(priya, sofia, sam, "father");
  c.env.LEO_ID = leo;
  c.env.SOFIA_ID = sofia;
  return { leo, sofia };
}

export const count = async (c: Ctx, sql: string, params: unknown[] = []): Promise<number> =>
  Number(((await c.h.sql<{ n: string }>(sql, params))[0] as { n: string }).n);

export const PLANS_009: Record<string, Plan> = {
  // US1: Hal opens registration with a close date on the phone, shares; Priya opens the link on the same phone and registers Leo.
  "reg-009-us1-open-register": {
    seed: async (c) => {
      const today = await chargers(c);
      await season(c, today, "Fall 2027", 60);
      const asOf = addDays(addDays(today, 60), 30);
      const { leo } = await ortegas(c, asOf);
      // The phone adds the health answer on the Details step; the rest is on file.
      await saveDetails(c.s.alice, leo, ["address", "contact_1"]);
      c.env.D34 = c.s.divisions["Fall 2027:3rd–4th"] as string;
      c.env.CLOSE_LABEL = dayLabel(addDays(today, 30));
    },
    checks: [
      async (c) => {
        const rows = await c.h.sql<{ status: string; close_date: string | null; code: string }>(
          "select status::text, close_date::text, code from app.registration_window where season_id = $1",
          [c.s.seasons["Fall 2027"]],
        );
        assert(
          rows.length === 1 && rows[0]?.status === "open",
          "Hal opened registration on the phone",
        );
        assert(rows[0]?.close_date !== null, "with a close date");
        const code = rows[0]?.code as string;
        const link = `${c.scheme}://r#c=${code}`;
        c.env.REG_LINK = link;
        assert(
          /^[a-z][a-z0-9+.-]*:\/\/r#c=[A-Za-z0-9_-]{22}$/.test(link),
          "the link has the registration shape",
        );
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration_window.opened' and season_id = $1",
            [c.s.seasons["Fall 2027"]],
          )) === 1,
          "one registration_window.opened entry",
        );
      },
      async (c) => {
        const regs = await c.h.sql<{
          status: string;
          grade: string;
          division_id: string;
          wording: string;
          by: string;
        }>(
          "select status::text, grade::text, division_id::text, sharing_wording_version as wording, registered_by_adult_id::text as by from app.season_registration where child_id = $1",
          [c.env.LEO_ID],
        );
        assert(
          regs.length === 1 && regs[0]?.status === "active",
          "Leo has one active registration",
        );
        assert(regs[0]?.grade === "3" && regs[0]?.division_id === c.env.D34, "in 3rd–4th, grade 3");
        assert(
          regs[0]?.wording === "registration.sharing.v3" && regs[0]?.by === c.s.alice.userId,
          "registered by Priya with the wording version",
        );
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration.created' and child_id = $1",
            [c.env.LEO_ID],
          )) === 1,
          "one registration.created entry",
        );
        const sam = await count(
          c,
          "select count(*)::text as n from app.notice where recipient_adult_id = $1 and kind = 'registration_made'",
          [c.s.bob.userId],
        );
        const priya = await count(
          c,
          "select count(*)::text as n from app.notice where recipient_adult_id = $1 and kind::text like 'registration_%'",
          [c.s.alice.userId],
        );
        assert(sam === 1 && priya === 0, "Sam was told once, Priya (who registered) not at all");
      },
    ],
  },

  // US2: Hal sees three registrations, places Mia (grade 7, no division) in 6th and moves Leo to 5th.
  "reg-009-us2-place-move": {
    seed: async (c) => {
      const today = await chargers(c);
      await season(c, today, "Fall 2027", 60);
      const asOf = addDays(addDays(today, 60), 30);
      const { leo, sofia } = await ortegas(c, asOf);
      const { code } = await openAsIda(c, "Fall 2027", addDays(today, 30));
      const div = (n: string) => c.s.divisions[`Fall 2027:${n}`] as string;
      await registerAs(c.s.alice, code, leo, "3", div("3rd–4th"));
      await registerAs(c.s.alice, code, sofia, "5", div("5th"));
      const rosa = await c.h.adult(c.h.email("rosa"), ROSA);
      const daniel = await c.h.adult(c.h.email("daniel"), DANIEL);
      c.s.olga = rosa;
      c.s.carla = daniel;
      const mia = (await c.h.createChild(rosa, { first: "Mia", last: "Castillo" }, "2015-02-09"))
        .id;
      await c.h.addGuardian(rosa, mia, daniel, "father");
      await registerAs(rosa, code, mia, "7", null);
      c.env.MIA_ID = mia;
      c.env.D5 = div("5th");
      c.env.D6 = div("6th");
    },
    checks: [
      async (c) => {
        const rows = await c.h.sql<{ child: string; division_id: string | null; version: number }>(
          "select c.first_name as child, r.division_id::text, r.version from app.season_registration r join app.child c on c.id = r.child_id where r.status = 'active' and r.season_id = $1 order by c.first_name",
          [c.s.seasons["Fall 2027"]],
        );
        const by = Object.fromEntries(rows.map((r) => [r.child, r.division_id]));
        assert(by.Mia === c.env.D6, "Mia was placed in 6th");
        assert(by.Leo === c.env.D5, "Leo was moved to 5th");
        assert(by.Sofia === c.s.divisions["Fall 2027:5th"], "Sofia stayed in 5th");
        const seasonId = c.s.seasons["Fall 2027"];
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration.placed' and season_id = $1",
            [seasonId],
          )) === 1,
          "one registration.placed entry",
        );
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration.moved' and season_id = $1",
            [seasonId],
          )) === 1,
          "one registration.moved entry",
        );
        const placed = await count(
          c,
          "select count(*)::text as n from app.notice where kind = 'registration_placed' and recipient_adult_id in ($1, $2)",
          [c.s.olga.userId, c.s.carla.userId],
        );
        const moved = await count(
          c,
          "select count(*)::text as n from app.notice where kind = 'registration_moved' and recipient_adult_id in ($1, $2)",
          [c.s.alice.userId, c.s.bob.userId],
        );
        assert(
          placed === 2 && moved === 2,
          "each of Mia's guardians got a registration_placed and each of Leo's a registration_moved notice",
        );
      },
    ],
  },

  // US3: Sam withdraws Sofia (Fall 2027, before the start); Leo's Fall 2026 season has started; Hal removes a duplicate and closes; the link says closed.
  "reg-009-us3-withdraw-close": {
    seed: async (c) => {
      const today = await chargers(c, "EMAIL2");
      await season(c, today, "Fall 2027", 60);
      await season(c, today, "Fall 2026", -20);
      const asOf = addDays(addDays(today, 60), 30);
      const { leo, sofia } = await ortegas(c, asOf, "EMAIL_PRIYA");
      c.env.EMAIL = c.s.bob.email; // Sam is on the phone first
      const fall27 = await openAsIda(c, "Fall 2027");
      const fall26 = await openAsIda(c, "Fall 2026");
      c.env.REG_LINK = fall27.link;
      const div = (s: string, n: string) => c.s.divisions[`${s}:${n}`] as string;
      await registerAs(c.s.alice, fall27.code, sofia, "5", div("Fall 2027", "5th"));
      await registerAs(c.s.alice, fall26.code, leo, "3", div("Fall 2026", "3rd–4th"));
      // the same child under a second record (001's duplicate case), registered in Fall 2027: the one the admin removes
      const leoTwo = (
        await c.h.createChild(c.s.bob, { first: "Leo", last: "Two" }, dobForAge(asOf, 9))
      ).id;
      c.env.LEO_TWO_ID = leoTwo;
      await registerAs(c.s.bob, fall27.code, leoTwo, "3", div("Fall 2027", "3rd–4th"));
    },
    checks: [
      async (c) => {
        const seasonId = c.s.seasons["Fall 2027"];
        const rows = await c.h.sql<{ status: string }>(
          "select status::text from app.season_registration where child_id = $1 and season_id = $2",
          [c.env.SOFIA_ID, seasonId],
        );
        assert(
          rows.length === 1 && rows[0]?.status === "withdrawn",
          "Sofia's registration is withdrawn",
        );
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration.withdrawn' and season_id = $1",
            [seasonId],
          )) === 1,
          "one registration.withdrawn entry",
        );
        const told = await count(
          c,
          "select count(*)::text as n from app.notice where kind = 'registration_withdrawn' and recipient_adult_id = $1",
          [c.s.alice.userId],
        );
        const self = await count(
          c,
          "select count(*)::text as n from app.notice where kind = 'registration_withdrawn' and recipient_adult_id = $1",
          [c.s.bob.userId],
        );
        assert(told === 1 && self === 0, "Priya was told, Sam (who withdrew) not");
      },
      async (c) => {
        const seasonId = c.s.seasons["Fall 2027"];
        const dup = await c.h.sql<{ status: string }>(
          "select status::text from app.season_registration where child_id = $1 and season_id = $2",
          [c.env.LEO_TWO_ID, seasonId],
        );
        assert(dup.length === 1 && dup[0]?.status === "removed", "the duplicate was removed");
        assert(
          (await count(
            c,
            "select count(*)::text as n from audit.entry where action = 'registration.removed' and season_id = $1",
            [seasonId],
          )) === 1,
          "one registration.removed entry",
        );
        const win = await c.h.sql<{ status: string; closed_reason: string | null }>(
          "select status::text, closed_reason from app.registration_window where season_id = $1",
          [seasonId],
        );
        assert(
          win[0]?.status === "closed" && win[0]?.closed_reason === "admin",
          "registration is closed by an admin",
        );
        const other = await count(
          c,
          "select count(*)::text as n from app.season_registration where season_id = $1 and status = 'active'",
          [c.s.seasons["Fall 2026"]],
        );
        assert(other === 1, "the Fall 2026 registration is untouched");
      },
    ],
  },

  // nav-01: a registration link opened signed out; sign in as a fresh adult; the link page; Add a child; back on the page.
  "reg-009-nav-01-link-signed-out": {
    seed: async (c) => {
      const today = await chargers(c);
      await season(c, today, "Fall 2027", 60);
      const { link } = await openAsIda(c, "Fall 2027");
      c.env.REG_LINK = link;
      fresh(c);
    },
    checks: [
      async (c) => {
        const adult = await c.h.adultByEmail(c.env.EMAIL as string);
        assert(adult !== undefined, "Carla signed up on the phone");
        const kids = await count(
          c,
          "select count(*)::text as n from app.guardianship g join app.child ch on ch.id = g.child_id where g.adult_id = $1 and ch.first_name = 'Leo' and g.status = 'active'",
          [adult],
        );
        assert(kids === 1, "Carla added Leo from the link page");
        const regs = await count(
          c,
          "select count(*)::text as n from app.season_registration where registered_by_adult_id = $1",
          [adult],
        );
        assert(regs === 0, "nothing was registered by this flow");
      },
    ],
  },
};
