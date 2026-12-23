/** 046: the public club reads and the listing setting, over `world.clubs`. */
import type { ClubPage, ClubSummary, LeagueClubsPage, Listing } from "@sm/contracts";
import { fail, ok, type RouteTable } from "./engine";

export interface ClubsWorld {
  /** Search answers by the query sent. */
  search?: Record<string, { items: ClubSummary[]; more: boolean }>;
  orgs?: Record<string, ClubPage>;
  leagues?: Record<string, LeagueClubsPage>;
  /** By org or league id; a saved setting replaces the entry. */
  listings?: Record<string, Listing>;
}

export function installClubs(t: RouteTable): void {
  const found = <T>(value: T | undefined) => (value ? ok(value) : fail(404, "not_found"));
  t.route("POST", "/v1/clubs/search", ({ world, body }) =>
    ok(world.clubs?.search?.[(body as { query: string }).query] ?? { items: [], more: false }),
  );
  t.route("GET", "/v1/clubs/orgs/:id", ({ world, params }) =>
    found(world.clubs?.orgs?.[params.id as string]),
  );
  t.route("GET", "/v1/clubs/leagues/:id", ({ world, params }) =>
    found(world.clubs?.leagues?.[params.id as string]),
  );
  for (const scope of ["orgs", "leagues"]) {
    const path = `/v1/admin/${scope}/:id/listing`;
    t.route("GET", path, ({ world, params }) =>
      found(world.clubs?.listings?.[params.id as string]),
    );
    t.route("PUT", path, ({ world, params, body }) => {
      const now = world.clubs?.listings?.[params.id as string];
      if (!now) return fail(404, "not_found");
      const { expectedVersion, ...sent } = body as Record<string, unknown>;
      if (expectedVersion !== now.version) return fail(409, "edit_conflict");
      const saved = { ...now, ...sent, version: (now.version ?? 0) + 1 } as Listing;
      Object.assign(world.clubs?.listings ?? {}, { [params.id as string]: saved });
      return ok(saved);
    });
  }
}
