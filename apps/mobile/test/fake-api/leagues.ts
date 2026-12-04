/**
 * /v1/admin/leagues* handlers for the fake API (contracts/api.md, 008b). The world part is `world.admin.leagues`: the
 * leagues the caller administers, as the service shows them. Absent or empty: the caller has none (`{ leagues: [] }`,
 * and 404 for any league id). The fake does not model the MFA gate: a test makes a route answer 403 `mfa_required`
 * through `api.fail(...)`. Stage-4 tests that need richer league worlds use `leagues-fixtures.ts`.
 */
import type { LeagueSummary } from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { fail, ok, type RouteTable } from "./engine";

const leaguesOf = (world: FakeWorld) => world.admin?.leagues ?? [];

export function installLeagues(t: RouteTable): void {
  t.route("GET", "/v1/admin/leagues", ({ world }) => {
    const leagues: LeagueSummary[] = [...leaguesOf(world)]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((l) => ({
        id: l.id,
        name: l.name,
        memberOrgCount: l.members.length,
        roleLabels: ["League admin"],
      }));
    return ok({ leagues });
  });

  t.route("GET", "/v1/admin/leagues/:leagueId", ({ world, params }) => {
    const league = leaguesOf(world).find((l) => l.id === params.leagueId);
    if (!league) return fail(404, "not_found");
    return ok({ ...league, memberOrgCount: league.members.length });
  });

  t.route("GET", "/v1/admin/leagues/:leagueId/activity", ({ world, params }) => {
    const league = leaguesOf(world).find((l) => l.id === params.leagueId);
    if (!league) return fail(404, "not_found");
    return ok({ items: league.activity, nextCursor: null });
  });
}
