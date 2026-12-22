/**
 * Runner plans for the 005 flows (teams). Same cast as 004 (plans-004.ts): Ida (harness) seeds and acts
 * through the admin API; Hal (EMAIL) is on the phone. Team names carry their division ("3rd–4th Navy") because a name
 * is unique within the whole season.
 */
import { assert, type Ctx, type Plan } from "./plans.ts";
import { fall2027, seasonsOrg, wizardDates } from "./plans-004.ts";

const TH = "3rd–4th";
const K2 = "K–2nd";

interface TeamView {
  name: string;
  archived: unknown;
  divisionId: string;
}
interface Detail {
  name: string;
  teamCount: number;
  archived: unknown;
  divisions: {
    id: string;
    name: string;
    rangeTo: number;
    teamCount: number;
    teams: TeamView[];
  }[];
}

async function detail(c: Ctx, seasonName: string): Promise<Detail> {
  const id = c.s.seasons[seasonName] as string;
  const r = await c.s.ida.get<Detail>(`/v1/admin/orgs/${c.s.orgId}/seasons/${id}`);
  assert(r.status === 200, `Ida reads ${seasonName}`);
  return r.body;
}

/** Names of the division's teams (active and archived), sorted. */
function teamNames(d: Detail, division: string, only?: "active" | "archived"): string {
  const div = d.divisions.find((x) => x.name === division);
  assert(div, `${division} exists`);
  return div.teams
    .filter((t) => (only === "active" ? !t.archived : only === "archived" ? !!t.archived : true))
    .map((t) => t.name)
    .sort()
    .join();
}

async function addTeams(c: Ctx, division: string, names: string[]): Promise<void> {
  for (const n of names) {
    c.s.teams[n] = (
      await c.h.addTeam(
        c.s.ida,
        c.s.orgId,
        c.s.seasons["Fall 2027"] as string,
        c.s.divisions[division] as string,
        n,
      )
    ).id;
  }
}

/** Fall 2027 (four divisions) with 3rd–4th Navy/Gold/White and, per `fifth`, the 5th's teams. K–2nd and 6th stay empty. */
async function teamsWorld(c: Ctx, fifth: string[] = ["5th Navy", "5th Gold"]): Promise<string> {
  const today = await seasonsOrg(c);
  c.s.teams = {};
  await fall2027(c, today);
  await addTeams(c, TH, [`${TH} Navy`, `${TH} Gold`, `${TH} White`]);
  await addTeams(c, "5th", fifth);
  return today;
}

const seasonId = (c: Ctx, name = "Fall 2027") => c.s.seasons[name] as string;

export const PLANS_005: Record<string, Plan> = {
  "admin-teams-us1-01-add": {
    seed: async (c) => {
      const today = await seasonsOrg(c);
      c.s.teams = {};
      await fall2027(c, today);
    },
    checks: [
      async (c) => {
        const d = await detail(c, "Fall 2027");
        assert(
          teamNames(d, TH) === `${TH} Navy,${TH} Silver`,
          `3rd–4th has Navy and Silver (${teamNames(d, TH)})`,
        );
        assert(d.teamCount === 2, "two teams in the season");
      },
    ],
  },
  "admin-teams-us2-01-edit-move": {
    seed: async (c) => {
      await teamsWorld(c);
    },
    checks: [
      async (c) => {
        const d = await detail(c, "Fall 2027");
        assert(
          teamNames(d, TH) === `${TH} Gold,${TH} Navy`,
          `3rd–4th lists two teams (${teamNames(d, TH)})`,
        );
        assert(
          teamNames(d, "5th") === "5th Gold,5th Navy,5th White",
          `5th lists three teams (${teamNames(d, "5th")})`,
        );
      },
    ],
  },
  "admin-teams-us2-02-archive-restore-delete": {
    seed: async (c) => {
      await teamsWorld(c, ["5th Navy", "5th Gold", "5th White"]);
    },
    checks: [
      async (c) => {
        const d = await detail(c, "Fall 2027");
        assert(
          teamNames(d, "5th") === "5th Gold,5th Navy",
          `5th Gold was restored and 5th White deleted (${teamNames(d, "5th")})`,
        );
        assert(teamNames(d, "5th", "archived") === "", "nothing is archived any more");
      },
    ],
  },
  "admin-teams-us3-01-remove-division": {
    seed: async (c) => {
      await teamsWorld(c);
    },
    checks: [
      async (c) => {
        const d = await detail(c, "Fall 2027");
        assert(
          d.divisions.map((x) => x.name).join() === `${K2},${TH},5th`,
          `the 6th is removed and 3rd–4th stays (${d.divisions.map((x) => x.name).join()})`,
        );
        const th = d.divisions.find((x) => x.name === TH);
        assert(th?.rangeTo === 5 && th.teamCount === 3, "3rd–4th is Grades 3–5 with its 3 teams");
      },
    ],
  },
  "admin-teams-us4-01-copy": {
    seed: async (c) => {
      const today = await teamsWorld(c);
      wizardDates(c, today);
      await addTeams(c, K2, [`${K2} Red`, `${K2} Blue`]);
      await addTeams(c, "6th", ["6th Navy"]);
      await addTeams(c, K2, [`${K2} Old`]);
      await c.h.teamCommandAs(
        c.s.ida,
        c.s.orgId,
        seasonId(c),
        c.s.teams[`${K2} Old`] as string,
        "archive",
      );
    },
    checks: [
      async (c) => {
        const a = await detail(c, "Fall 2027");
        assert(a.teamCount === 8, `Fall 2027 still has 8 active teams (${a.teamCount})`);
        assert(teamNames(a, "5th") === "5th Gold,5th Navy", "Fall 2027's 5th is unchanged");
        const r = await c.s.ida.get<{
          seasons: { items: { id: string; name: string }[] };
        }>(`/v1/admin/orgs/${c.s.orgId}`);
        const id = r.body.seasons.items.find((i) => i.name === "Fall 2028")?.id;
        assert(id, "Fall 2028 exists");
        const b = (await c.s.ida.get<Detail>(`/v1/admin/orgs/${c.s.orgId}/seasons/${id}`)).body;
        assert(b.teamCount === 8, `Fall 2028 has 8 teams (${b.teamCount})`);
        assert(
          teamNames(b, "5th") === "5th Gold Two,5th Navy",
          `the rename stayed in Fall 2028 (${teamNames(b, "5th")})`,
        );
        assert(teamNames(b, K2, "archived") === "", "the archived team was not copied");
      },
    ],
  },
  "a11y-04-teams-tour": {
    seed: async (c) => {
      await teamsWorld(c);
      await addTeams(c, TH, [`${TH} Old`]);
      await c.h.teamCommandAs(
        c.s.ida,
        c.s.orgId,
        seasonId(c),
        c.s.teams[`${TH} Old`] as string,
        "archive",
      );
    },
  },
};
