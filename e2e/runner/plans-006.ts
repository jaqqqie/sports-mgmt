/**
 * Runner plans for the 006 flows (staff and coaches). Same cast as 005 (plans-005.ts): Ida (harness, MFA-checked) seeds
 * and acts through the admin API; Hal (EMAIL, a co-admin without a second step) is on the phone as the admin. The people
 * of the spec's examples are harness adults with a profile: Luis Ortega, Kendra Price, Ray Dawson, Marcus Reyes, Ashley
 * Moore. The coach on the phone is `c.s.coach` (EMAIL2, or EMAIL in the coach-only flows). Team names carry their
 * division ("3rd–4th Navy") because a name is unique within the whole season. Nothing here names the coach role in the app:
 * the harness (`COACH_ROLE`) passes the role key because it speaks to the API.
 */
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { fall2027, seasonsOrg } from "./plans-004.ts";

export const TH = "3rd–4th";
export const K2 = "K–2nd";

const NAMES = {
  luis: { first: "Luis", last: "Ortega" },
  kendra: { first: "Kendra", last: "Price" },
  ray: { first: "Ray", last: "Dawson" },
  marcus: { first: "Marcus", last: "Reyes" },
  ashley: { first: "Ashley", last: "Moore" },
} as const;
type Who = keyof typeof NAMES;

export const seasonId = (c: Ctx) => c.s.seasons["Fall 2027"] as string;
export const team = (c: Ctx, name: string) => c.s.teams[name] as string;

/** A harness adult with a profile and no role, kept in `c.s.people[who]`. */
async function person(c: Ctx, who: Who): Promise<Persona> {
  const p = await c.h.adult(c.h.email(who), NAMES[who]);
  c.s.people[who] = p;
  return p;
}

/**
 * League HCYFL, org Chargers, Ida (EMAIL2, MFA set up) and Hal (EMAIL, co-admin) as `seasonsOrg`, then Fall 2027 with
 * the spec's eight teams: K–2nd Navy and Gold, 3rd–4th Navy, Gold and White, 5th Navy and Gold, 6th Navy. No coaches.
 */
export async function staffWorld(c: Ctx): Promise<void> {
  const today = await seasonsOrg(c);
  c.s.teams = {};
  c.s.people = {};
  await fall2027(c, today);
  const spec: [string, string[]][] = [
    [K2, [`${K2} Navy`, `${K2} Gold`]],
    [TH, [`${TH} Navy`, `${TH} Gold`, `${TH} White`]],
    ["5th", ["5th Navy", "5th Gold"]],
    ["6th", ["6th Navy"]],
  ];
  for (const [division, names] of spec)
    for (const n of names)
      c.s.teams[n] = (
        await c.h.addTeam(c.s.ida, c.s.orgId, seasonId(c), c.s.divisions[division] as string, n)
      ).id;
}

/** `who` becomes an active coach, on `teamName` in `position` when given (invite and accept through the API; 025: no confirm step). */
async function coach(
  c: Ctx,
  who: Who,
  teamName?: string,
  position?: "head" | "assistant",
): Promise<Persona> {
  const p = await person(c, who);
  await c.h.addCoach(c.s.orgId, c.s.ida, p, {
    ...(teamName ? { teamId: team(c, teamName) } : {}),
    ...(position ? { position } : {}),
  });
  return p;
}

/** Puts the existing coach `who` on one more team. */
async function assign(
  c: Ctx,
  who: Who,
  teamName: string,
  position: "head" | "assistant",
): Promise<void> {
  await c.h.assignStaffAs(
    c.s.ida,
    c.s.orgId,
    seasonId(c),
    team(c, teamName),
    c.s.people[who] as Persona,
    position,
  );
}

/** Makes `who` the coach on the phone: EMAIL2 (Hal stays EMAIL), or EMAIL when `only` (flows with no admin on the phone). */
function onPhone(c: Ctx, who: Who, only = false): void {
  const p = c.s.people[who] as Persona;
  c.s.coach = p;
  c.env[only ? "EMAIL" : "EMAIL2"] = p.email;
}

async function staffOf(c: Ctx, teamName: string) {
  return c.h.teamStaff(c.s.ida, c.s.orgId, seasonId(c), team(c, teamName));
}

/** "Luis Ortega:head,Kendra Price:assistant" for the team's members (sorted by name), invites as "<name>:<position>:invite". */
async function roster(c: Ctx, teamName: string): Promise<string> {
  const entries = await staffOf(c, teamName);
  return entries
    .map((e) =>
      e.kind === "member"
        ? `${e.firstName} ${e.lastName}:${e.position}`
        : `${e.inviteeName}:${e.position}:invite`,
    )
    .sort()
    .join();
}

const status = async (p: Persona, path: string) => (await p.get(path)).status;

export const PLANS_006: Record<string, Plan> = {
  "admin-staff-us1-01-invite-coach": {
    seed: async (c) => {
      await staffWorld(c);
      await person(c, "ashley");
      onPhone(c, "ashley");
    },
    checks: [
      async (c) => {
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        const ashley = page.people.find((x) => x.firstName === "Ashley");
        assert(ashley, "Ashley is on staff");
        assert(
          ashley.assignments.map((a) => `${a.teamName}:${a.position}`).join() ===
            `${TH} White:head`,
          "Ashley is head coach of 3rd–4th White",
        );
        assert(
          !page.invites.some((i) => i.inviteeName === "Ashley Moore"),
          "the invite is closed once accepted",
        );
        const me = await c.s.coach.get<{ admin: { orgCount: number }; teams: { count: number } }>(
          "/v1/me",
        );
        assert(
          me.body.teams.count === 1 && me.body.admin.orgCount === 0,
          "Ashley has the Teams tab and no Admin tab",
        );
      },
    ],
  },
  "admin-staff-us1-02-head-taken": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "ray", `${TH} Gold`, "head");
      await person(c, "ashley");
      onPhone(c, "ashley");
    },
    checks: [
      async (c) => {
        // Ray is planted as head of 3rd–4th White (the API refuses it while Ashley's invite holds the slot; FR-014 covers
        // the race), then Ashley accepts the link Hal copied (head of 3rd–4th White): the place is taken, so she joins as
        // assistant at once (025, FR-010).
        await c.h.plantHead(
          c.s.orgId,
          team(c, `${TH} White`),
          c.s.people.ray as Persona,
          c.s.ida.userId,
        );
        const url = c.copied.ADMIN_INVITE_URL as string;
        const accepted = await c.h.acceptAdminInvite(c.s.coach, c.h.adminTokenOf(url));
        assert(
          accepted.state === "staff" && accepted.headTaken === true,
          `Ashley joins as assistant, head taken (${accepted.state})`,
        );
      },
      async (c) => {
        assert(
          (await roster(c, `${TH} White`)) === "Ashley Moore:assistant,Ray Dawson:head",
          `Ashley joined as assistant behind Ray (${await roster(c, `${TH} White`)})`,
        );
      },
    ],
  },
  "admin-staff-us2-01-assign": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      await coach(c, "ray", `${TH} Gold`, "head");
    },
    checks: [
      async (c) => {
        assert((await roster(c, "5th Navy")) === "Ray Dawson:head", "Ray is head of 5th Navy");
        assert(
          (await roster(c, `${TH} Gold`)) === "Ray Dawson:head",
          "Ray is still head of 3rd–4th Gold",
        );
        const ray = (c.s.people.ray as Persona).userId;
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(
          page.invites.length === 0 && page.people.some((x) => x.adultId === ray),
          "no invite or acceptance was needed",
        );
      },
    ],
  },
  "admin-staff-us2-02-swap-remove": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
    },
    checks: [
      async (c) => {
        assert(
          (await roster(c, `${TH} Navy`)) === "Kendra Price:head",
          `Kendra is head and Luis is off the team (${await roster(c, `${TH} Navy`)})`,
        );
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(
          page.people.some((x) => x.firstName === "Luis"),
          "Luis stays on staff",
        );
      },
    ],
  },
  "admin-staff-us2-03-remove-from-staff": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "ray", `${TH} Gold`, "head");
      await assign(c, "ray", "5th Navy", "head");
      onPhone(c, "ray");
    },
    checks: [
      async (c) => {
        // memberOrgCount (007): orgs where I hold an active non-admin role, team-scoped or org-wide. Ray has none left.
        const me = await c.s.coach.get<{ teams: { count: number; memberOrgCount: number } }>(
          "/v1/me",
        );
        assert(
          me.body.teams.count === 0 && me.body.teams.memberOrgCount === 0,
          "Ray has no teams and no coach membership",
        );
        assert((await roster(c, "5th Navy")) === "", "5th Navy has no coach");
        assert((await roster(c, `${TH} Gold`)) === "", "3rd–4th Gold has no coach");
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(!page.people.some((x) => x.firstName === "Ray"), "Ray is off the staff list");
      },
    ],
  },
  "admin-staff-us4-01-staff-page": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      await coach(c, "ray", `${TH} Gold`, "head");
      await assign(c, "ray", "5th Navy", "head");
      // Marcus is an admin who also coaches 6th Navy (SI-19: an admin picked as a coach).
      const marcus = await person(c, "marcus");
      await c.h.addCoAdmin(c.s.orgId, c.s.ida, marcus);
      await assign(c, "marcus", "6th Navy", "head");
      // Ashley has a pending invite to be head coach of 3rd–4th White. Uncoached: K–2nd Navy and Gold, 5th Gold.
      const ashley = await person(c, "ashley");
      await c.h.inviteStaff(c.s.ida, c.s.orgId, {
        name: "Ashley Moore",
        email: ashley.email,
        teamId: team(c, `${TH} White`),
        position: "head",
      });
    },
  },
  "coach-us3-01-teams-tab": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      await coach(c, "ray", `${TH} Gold`, "head");
      onPhone(c, "luis", true);
    },
    checks: [
      async (c) => {
        const org = c.s.orgId;
        const s = seasonId(c);
        const refused = [
          `/v1/admin/orgs/${org}`,
          `/v1/admin/orgs/${org}/staff`,
          `/v1/admin/orgs/${org}/activity`,
          `/v1/admin/orgs/${org}/seasons/${s}`,
        ];
        for (const path of refused)
          assert([403, 404].includes(await status(c.s.coach, path)), `Luis is refused ${path}`);
        assert(
          (await status(c.s.coach, `/v1/teams/${team(c, `${TH} Gold`)}`)) === 404,
          "Luis cannot read another coach's team",
        );
        assert(
          (await status(c.s.coach, `/v1/teams/${team(c, `${TH} Navy`)}`)) === 200,
          "Luis reads his own team",
        );
      },
    ],
  },
  "coach-us3-02-step-down": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      onPhone(c, "luis", true);
    },
    checks: [
      async (c) => {
        assert(
          (await roster(c, `${TH} Navy`)) === "Kendra Price:assistant",
          "Luis is off 3rd–4th Navy",
        );
        const me = await c.s.coach.get<{ teams: { count: number; memberOrgCount: number } }>(
          "/v1/me",
        );
        assert(
          me.body.teams.count === 0 && me.body.teams.memberOrgCount === 1,
          "Luis stays on staff with no team",
        );
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(
          page.people.some((x) => x.firstName === "Luis"),
          "Luis is still on the Staff page",
        );
        const a = await c.s.ida.get(`/v1/admin/orgs/${c.s.orgId}/activity`);
        assert(
          JSON.stringify(a.body).includes("staff.stepped_down"),
          "the org activity has Luis's step-down",
        );
      },
    ],
  },
  "coach-notices-01": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      // Ashley (EMAIL, on the phone) is invited by Ida to be an assistant on 3rd–4th Navy.
      const ashley = await person(c, "ashley");
      c.s.coach = ashley;
      c.env.EMAIL = ashley.email;
      const inv = await c.h.inviteStaff(c.s.ida, c.s.orgId, {
        name: "Ashley Moore",
        email: ashley.email,
        teamId: team(c, `${TH} Navy`),
        position: "assistant",
      });
      c.s.adminInvite = { inviteId: inv.inviteId, token: inv.token };
      c.env.INVITE_URL = `sportsmgmt://a#t=${inv.token}`;
    },
    checks: [
      async (c) => {
        // Ashley accepted on the phone and is on the team at once (025). Ida adds her to 5th Navy as head, then makes her
        // head of 3rd–4th Navy (a swap: Luis becomes the assistant). Each change is a notice for her.
        await assign(c, "ashley", "5th Navy", "head");
        await c.h.setPositionAs(
          c.s.ida,
          c.s.orgId,
          seasonId(c),
          team(c, `${TH} Navy`),
          c.s.coach,
          "head",
        );
        assert(
          (await roster(c, `${TH} Navy`)) === "Ashley Moore:head,Luis Ortega:assistant",
          `Ashley and Luis swapped (${await roster(c, `${TH} Navy`)})`,
        );
        assert((await roster(c, "5th Navy")) === "Ashley Moore:head", "Ashley is head of 5th Navy");
      },
    ],
  },
  "admin-staff-edge-delete-refused": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "ray", "5th Gold", "head");
      // 5th Gold is archived with its coach still recorded: its page is read-only (SI-14).
      await c.h.teamCommandAs(c.s.ida, c.s.orgId, seasonId(c), team(c, "5th Gold"), "archive");
    },
    checks: [
      async (c) => {
        assert(
          (await roster(c, `${TH} Navy`)) === "Luis Ortega:head",
          "3rd–4th Navy was not deleted and keeps its coach",
        );
      },
    ],
  },
  "admin-staff-nav-01-gone": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      await coach(c, "ray", `${TH} Gold`, "head");
      await assign(c, "ray", "5th Navy", "head");
      onPhone(c, "ray");
    },
    checks: [
      async (c) => {
        // Ray has 3rd–4th Gold open on his phone; he comes off that team but keeps 5th Navy.
        await c.h.unassignAs(c.s.ida, c.s.orgId, seasonId(c), team(c, `${TH} Gold`), c.s.coach);
      },
      async (c) => {
        // Ray has 5th Navy open on his phone; he is removed from staff.
        await c.h.removeFromStaffAs(c.s.ida, c.s.orgId, c.s.coach);
      },
      async (c) => {
        // Hal has Kendra's sheet open on 3rd–4th Navy; Ida makes Kendra head first (Luis becomes the assistant).
        await c.h.setPositionAs(
          c.s.ida,
          c.s.orgId,
          seasonId(c),
          team(c, `${TH} Navy`),
          c.s.people.kendra as Persona,
          "head",
        );
      },
      async (c) => {
        assert(
          (await roster(c, `${TH} Navy`)) === "Kendra Price:head,Luis Ortega:assistant",
          `Hal's stale swap changed nothing more (${await roster(c, `${TH} Navy`)})`,
        );
      },
    ],
  },
  "a11y-05-staff-tour": {
    seed: async (c) => {
      await staffWorld(c);
      await coach(c, "luis", `${TH} Navy`, "head");
      await coach(c, "kendra", `${TH} Navy`, "assistant");
      await coach(c, "ray", `${TH} Gold`, "head");
      const ashley = await person(c, "ashley");
      await c.h.inviteStaff(c.s.ida, c.s.orgId, {
        name: "Ashley Moore",
        email: ashley.email,
        teamId: team(c, `${TH} White`),
        position: "head",
      });
      // Luis is the coach for the Teams half of the tour (EMAIL2).
      onPhone(c, "luis");
    },
  },
};
