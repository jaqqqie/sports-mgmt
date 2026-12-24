/** 051 handlers for the fake API (specs/051-start-a-league, "Interfaces"): start, add a club, invite, correct the name, send again. */
import type { Approval, LeagueDetail, LeagueMember, OrgDetail } from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { emptyAdminWorld } from "./admin";
import { created, fail, noContent, ok, type RouteTable } from "./engine";

const WAITING: Approval = { state: "waiting", reason: null };
type Body = { id: string; name: string; iRunIt?: boolean; email?: string };

const adminOf = (world: FakeWorld) => {
  world.admin ??= emptyAdminWorld();
  world.admin.leagues ??= [];
  return world.admin as typeof world.admin & { leagues: LeagueDetail[] };
};
const bump = (world: FakeWorld, orgs: number, leagues: number) => {
  const a = world.me.admin;
  world.me = {
    ...world.me,
    admin: {
      orgCount: a.orgCount + orgs,
      leagueCount: a.leagueCount + leagues,
      receivesUpdates: true,
    },
  };
};

export const newClub = (id: string, name: string, over: Partial<OrgDetail> = {}): OrgDetail => ({
  id,
  name,
  league: null,
  admins: [],
  openInvites: [],
  limits: { maxAdminsAndInvites: 10, used: 0 },
  activity: [],
  can: { invite: true, leave: false },
  seasons: { today: "2027-08-10", items: [], archivedCount: 0 },
  permissions: ["season_setup.read", "season_setup.manage", "staff.read", "staff.manage"],
  staff: null,
  approval: WAITING,
  ...over,
});

export const newLeague = (
  id: string,
  name: string,
  over: Partial<LeagueDetail> = {},
): LeagueDetail => ({
  id,
  name,
  memberOrgCount: 0,
  members: [],
  admins: [],
  openInvites: [],
  activity: [],
  permissions: ["league.read", "league_clubs.manage"],
  approval: WAITING,
  ...over,
});

export function installStart(t: RouteTable): void {
  /** Invite ids already used: a second call with one is a replay, with no link. */
  const invites = new Set<string>();

  t.route("POST", "/v1/admin/orgs", ({ world, body }) => {
    const { id, name } = body as Body;
    const w = adminOf(world);
    if (w.orgs.some((o) => o.id === id)) return ok({ id });
    w.orgs = [...w.orgs, newClub(id, name)];
    bump(world, 1, 0);
    return created({ id });
  });

  t.route("POST", "/v1/admin/leagues", ({ world, body }) => {
    const { id, name } = body as Body;
    const w = adminOf(world);
    if (w.leagues.some((l) => l.id === id)) return ok({ id });
    w.leagues = [...w.leagues, newLeague(id, name)];
    bump(world, 0, 1);
    return created({ id });
  });

  t.route("POST", "/v1/admin/leagues/:leagueId/clubs", ({ world, params, body }) => {
    const { id, name, iRunIt } = body as Body;
    const w = adminOf(world);
    const league = w.leagues.find((l) => l.id === params.leagueId);
    if (!league) return fail(404, "not_found");
    if (league.members.some((m) => m.id === id)) return ok({ id });
    const member: LeagueMember = {
      id,
      name,
      admin: iRunIt ? null : { state: "none", inviteeName: null },
    };
    league.members = [...league.members, member];
    if (iRunIt) {
      w.orgs = [...w.orgs, newClub(id, name, { league: { id: league.id, name: league.name } })];
      bump(world, 1, 0);
    }
    return created({ id });
  });

  t.route("POST", "/v1/admin/leagues/:leagueId/clubs/:orgId/invite", ({ world, params, body }) => {
    const { id, name } = body as Body;
    const league = adminOf(world).leagues.find((l) => l.id === params.leagueId);
    const member = league?.members.find((m) => m.id === params.orgId);
    if (!member?.admin) return fail(404, "not_found");
    member.admin = { state: "invited", inviteeName: name };
    const replayed = invites.has(id);
    invites.add(id);
    const url = `https://links.example.invalid/a#t=${id}`;
    return (replayed ? ok : created)({
      invite: {
        inviteId: id,
        inviteeName: name,
        status: "pending",
        expiresAt: "2026-12-30T10:00:00.000Z",
        inviterName: "Alice Rivera",
        roleKey: "org_admin",
        team: null,
        position: null,
      },
      inviteUrl: replayed ? null : url,
      shareMessage: replayed ? null : `Open this link: ${url}`,
      replayed,
    });
  });

  for (const [kind, path] of [
    ["org", "/v1/admin/orgs/:id"],
    ["league", "/v1/admin/leagues/:id"],
  ] as const) {
    const found = (world: FakeWorld, id: string | undefined) => {
      const w = adminOf(world);
      return (kind === "org" ? w.orgs : w.leagues).find((x) => x.id === id);
    };
    t.route("PATCH", path, ({ world, params, body }) => {
      const it = found(world, params.id);
      if (!it) return fail(404, "not_found");
      if (it.approval?.state === "approved") return fail(409, "already_approved");
      it.name = (body as Body).name;
      return noContent();
    });
    t.route("POST", `${path}/send-again`, ({ world, params, body }) => {
      const it = found(world, params.id);
      if (!it) return fail(404, "not_found");
      it.name = (body as Body).name;
      it.approval = WAITING;
      return noContent();
    });
  }
}
