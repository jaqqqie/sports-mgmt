/**
 * Runner plans for the 010 flows (rosters). Same cast as 009 (plans-009.ts): Ida (harness, MFA-checked admin) seeds and acts through the admin
 * API, Hal (EMAIL, a co-admin without a second step) is on the phone as the admin; the coach flow puts Luis Ortega on the phone instead.
 * Priya Ortega (harness) is the guardian of every child. Seasons are dated from the org's today, so the flows do not rot.
 * Written and validated statically; NOT run (simulator runs are paused; release blocker 26).
 * Arithmetic: every seed that puts a child on a team through the API writes one `registration.team_put_on` entry and one `registration_team_put_on`
 * notice to Priya (the guardian is never the actor), so each check counts the seed's own placements first.
 */
import type { Persona } from "./harness.ts";
import { assert, type Ctx, noticeKinds, type Plan } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { chargers, count, dobForAge, openAsIda, registerAs, season } from "./plans-009.ts";

const PRIYA = { first: "Priya", last: "Ortega" };
const LUIS = { first: "Luis", last: "Ortega" };
const TH = "3rd–4th";

const seasonId = (c: Ctx) => c.s.seasons["Fall 2027"] as string;
const base = (c: Ctx) => `/v1/admin/orgs/${c.s.orgId}/seasons/${seasonId(c)}`;
const divisionId = (c: Ctx, name: string) => c.s.divisions[`Fall 2027:${name}`] as string;

interface World {
  asOf: string;
  code: string;
  priya: Persona;
}

/** Org Chargers, Fall 2027 (starts in 60 days, ages as of start + 30, four grade divisions, registration open), teams 3rd–4th Navy, Gold and White. */
async function world(c: Ctx): Promise<World> {
  const today = await chargers(c);
  await season(c, today, "Fall 2027", 60);
  const asOf = addDays(addDays(today, 60), 30);
  const { code } = await openAsIda(c, "Fall 2027");
  c.s.teams = {};
  c.s.people = {};
  for (const n of ["Navy", "Gold", "White"]) {
    const name = `${TH} ${n}`;
    c.s.teams[name] = (
      await c.h.addTeam(c.s.ida, c.s.orgId, seasonId(c), divisionId(c, TH), name)
    ).id;
  }
  const priya = await c.h.adult(c.h.email("priya"), PRIYA);
  c.s.alice = priya;
  return { asOf, code, priya };
}

const team = (c: Ctx, n: string) => c.s.teams[`${TH} ${n}`] as string;

/** Priya registers a child; `age` is the age on the season's as-of date; `div` null = Needs a division. Returns the registration id. */
async function kid(
  c: Ctx,
  w: World,
  first: string,
  last: string,
  grade: string,
  age: number,
  div: string | null,
): Promise<string> {
  const child = await c.h.createChild(w.priya, { first, last }, dobForAge(w.asOf, age));
  return registerAs(w.priya, w.code, child.id, grade, div === null ? null : divisionId(c, div));
}

async function versionOf(c: Ctx, regId: string): Promise<number> {
  const r = await c.s.ida.get<{ version: number }>(`${base(c)}/registrations/${regId}`);
  assert(r.status === 200, `registration read answered ${r.status}`);
  return r.body.version;
}

/** Ida puts the registration on the team (`POST …/registrations/{id}/team`; null = No team). */
async function setTeam(c: Ctx, regId: string, teamId: string | null): Promise<void> {
  const r = await c.s.ida.post(`${base(c)}/registrations/${regId}/team`, {
    expectedVersion: await versionOf(c, regId),
    teamId,
  });
  assert(r.status === 200, `set team answered ${r.status}`);
}

/** Ida places the registration in a division (`POST …/registrations/{id}/division`). */
async function place(c: Ctx, regId: string, div: string): Promise<void> {
  const r = await c.s.ida.post(`${base(c)}/registrations/${regId}/division`, {
    expectedVersion: await versionOf(c, regId),
    divisionId: divisionId(c, div),
  });
  assert(r.status === 200, `place answered ${r.status}`);
}

const teamOf = async (c: Ctx, regId: string): Promise<string | null> =>
  (
    (
      await c.h.sql<{ t: string | null }>(
        "select team_id::text as t from app.season_registration where id = $1",
        [regId],
      )
    )[0] as { t: string | null }
  ).t;

const audit = (c: Ctx, action: string) =>
  count(c, "select count(*)::text as n from audit.entry where action = $1 and season_id = $2", [
    action,
    seasonId(c),
  ]);

export const PLANS_010: Record<string, Plan> = {
  // US1: Hal opens 3rd–4th Navy (Ava on it), adds Isaiah and Zoe from the picker (7 taps at most), then takes Ava off.
  "roster-010-us1-add-players": {
    seed: async (c) => {
      const w = await world(c);
      const ava = await kid(c, w, "Ava", "Nguyen", "3", 8, TH);
      const leo = await kid(c, w, "Leo", "Ortega", "3", 8, TH);
      const isaiah = await kid(c, w, "Isaiah", "Brown", "4", 9, TH);
      const zoe = await kid(c, w, "Zoe", "Martinez", "3", 8, TH);
      await kid(c, w, "Mia", "Castillo", "7", 12, null); // Needs a division: never offered, but counted in the picker's footer line
      await setTeam(c, ava, team(c, "Navy"));
      await setTeam(c, leo, team(c, "Gold"));
      c.env.AVA_REG = ava;
      c.env.ISAIAH_REG = isaiah;
      c.env.ZOE_REG = zoe;
      c.env.LEO_REG = leo;
    },
    checks: [
      async (c) => {
        const navy = team(c, "Navy");
        assert((await teamOf(c, c.env.ISAIAH_REG as string)) === navy, "Isaiah is on 3rd–4th Navy");
        assert((await teamOf(c, c.env.ZOE_REG as string)) === navy, "Zoe is on 3rd–4th Navy");
        assert((await teamOf(c, c.env.AVA_REG as string)) === null, "Ava is off the team");
        assert((await teamOf(c, c.env.LEO_REG as string)) === team(c, "Gold"), "Leo stays on Gold");
        const st = await c.h.sql<{ status: string }>(
          "select status::text from app.season_registration where id = $1",
          [c.env.AVA_REG],
        );
        assert(st[0]?.status === "active", "Ava's registration stays");
        // put_on: the seed's two (Ava, Leo) + Isaiah and Zoe = 4; taken_off: Ava = 1 (FR-015)
        assert(
          (await audit(c, "registration.team_put_on")) === 4,
          "four registration.team_put_on entries",
        );
        assert(
          (await audit(c, "registration.team_taken_off")) === 1,
          "one registration.team_taken_off entry",
        );
        const kinds = await noticeKinds(c.s.alice);
        const n = (k: string) => kinds.filter((x) => x === k).length;
        assert(n("registration_team_put_on") === 4, "Priya was told four times of a put on");
        assert(n("registration_team_taken_off") === 1, "Priya was told once of a take off");
      },
    ],
  },

  // US2: Hal filters Registrations by No team, puts Lily on White from her Team card, then assigns Zoe from the division page's No team yet card.
  "roster-010-us2-no-team-assign": {
    seed: async (c) => {
      const w = await world(c);
      const ava = await kid(c, w, "Ava", "Nguyen", "3", 8, TH);
      const leo = await kid(c, w, "Leo", "Ortega", "3", 8, TH);
      const lily = await kid(c, w, "Lily", "Tran", "3", 8, TH);
      const zoe = await kid(c, w, "Zoe", "Martinez", "3", 8, TH);
      await kid(c, w, "Mia", "Castillo", "7", 12, null);
      await setTeam(c, ava, team(c, "Navy"));
      await setTeam(c, leo, team(c, "Gold"));
      c.env.LILY_REG = lily;
      c.env.ZOE_REG = zoe;
      c.env.WHITE_ID = team(c, "White");
      c.env.NAVY_ID = team(c, "Navy");
    },
    checks: [
      async (c) => {
        assert(
          (await teamOf(c, c.env.LILY_REG as string)) === team(c, "White"),
          "Lily is on 3rd–4th White",
        );
        assert(
          (await teamOf(c, c.env.ZOE_REG as string)) === team(c, "Navy"),
          "Zoe is on 3rd–4th Navy",
        );
        // put_on: the seed's two (Ava, Leo) + Lily and Zoe = 4
        assert(
          (await audit(c, "registration.team_put_on")) === 4,
          "four registration.team_put_on entries",
        );
        const kinds = await noticeKinds(c.s.alice);
        assert(
          kinds.filter((x) => x === "registration_team_put_on").length === 4,
          "Priya was told four times",
        );
      },
    ],
  },

  // US3: Luis (head coach of 3rd–4th Navy) sees name, grade and age of three players, Ella (grade 2, Outside range) among them, and nothing of Gold.
  "roster-010-us3-coach-roster": {
    seed: async (c) => {
      const w = await world(c);
      const luis = await c.h.adult(c.h.email("luis"), LUIS);
      await c.h.addCoach(c.s.orgId, c.s.ida, luis, { teamId: team(c, "Navy"), position: "head" });
      c.s.coach = luis;
      c.env.EMAIL = luis.email; // Luis is on the phone, not Hal
      const ava = await kid(c, w, "Ava", "Nguyen", "3", 8, TH);
      const isaiah = await kid(c, w, "Isaiah", "Brown", "4", 9, TH);
      const ella = await kid(c, w, "Ella", "Brooks", "2", 7, null);
      await place(c, ella, TH); // grade 2 in 3rd–4th: Outside range for the admin, unmarked for the coach
      const leo = await kid(c, w, "Leo", "Ortega", "3", 8, TH);
      for (const r of [ava, isaiah, ella]) await setTeam(c, r, team(c, "Navy"));
      await setTeam(c, leo, team(c, "Gold"));
    },
    checks: [
      async (c) => {
        const navy = await c.s.coach.get<{ roster: { players: Record<string, unknown>[] } | null }>(
          `/v1/teams/${team(c, "Navy")}`,
        );
        assert(navy.status === 200, `Luis reads his team (${navy.status})`);
        const players = navy.body.roster?.players ?? [];
        assert(players.length === 3, "three players");
        for (const p of players)
          assert(
            Object.keys(p).sort().join() === "ageOnAsOf,firstName,grade,lastName",
            `a roster row has exactly the four coach fields, not ${Object.keys(p).join()}`,
          );
        const text = JSON.stringify(navy.body);
        assert(
          !/dateOfBirth|outsideRange|Outside range|guardian/i.test(text),
          "no birth date, mark or guardian in the team read",
        );
        assert(
          (await c.s.coach.get(`/v1/teams/${team(c, "Gold")}`)).status === 404,
          "another team's roster is refused",
        );
      },
    ],
  },

  // US5: Hal tries to archive and delete 3rd–4th White, which has two players: both are refused with OK, the team stays.
  "roster-010-us5-team-refusals": {
    seed: async (c) => {
      const w = await world(c);
      const lily = await kid(c, w, "Lily", "Tran", "3", 8, TH);
      const zoe = await kid(c, w, "Zoe", "Martinez", "3", 8, TH);
      await setTeam(c, lily, team(c, "White"));
      await setTeam(c, zoe, team(c, "White"));
    },
    checks: [
      async (c) => {
        const r = await c.s.ida.get<{
          divisions: { teams: { id: string; archived: unknown; playerCount: number | null }[] }[];
        }>(base(c));
        const t = r.body.divisions.flatMap((d) => d.teams).find((x) => x.id === team(c, "White"));
        assert(t !== undefined, "3rd–4th White still exists");
        assert(t?.archived === null, "and is not archived");
        assert(t?.playerCount === 2, "with its two players");
      },
    ],
  },
};
