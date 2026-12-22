import type { PermissionKey } from "@sm/contracts";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminOrgs } from "@/features/admin/useAdminQueries";
import { useAdminLeagues } from "@/features/admin/useLeagueQueries";
import { retryTransient } from "@/features/common/errors";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useRoles } from "@/features/staff/useRoles";
import { type Club, resolveChoice, useChosen } from "./choice";
import { tabCounts } from "./sortOut";
import { tabsFor } from "./tabs";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * What every part of admin mode shares (038): the clubs and leagues, the season it shows, its tabs and their counts. Only today's
 * reads, with today's query keys, so the bar and the pages read each thing once. `enabled` false: nothing is read (family mode).
 */
export function useAdminData({ enabled = true }: { enabled?: boolean } = {}) {
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  const hasClubs = (me.data?.admin.orgCount ?? 0) > 0;
  const hasLeagues = (me.data?.admin.leagueCount ?? 0) > 0;
  const orgs = useAdminOrgs({ enabled: enabled && hasClubs });
  const leagues = useAdminLeagues({ enabled: enabled && hasLeagues });
  const orgList = hasClubs ? [...(orgs.data?.orgs ?? [])].sort(byName) : [];
  const details = useQueries({
    queries: orgList.map((o) => ({
      queryKey: queryKeys.org(o.id),
      queryFn: () => adminApi.org(o.id),
      enabled,
      retry: retryTransient,
    })),
  });
  const clubs: Club[] = orgList.map((org, i) => ({
    org,
    seasons: details[i]?.data?.seasons.items,
  }));
  const wanted = useChosen();
  // The first season is picked across all clubs, so it waits for every club to answer (or fail).
  const waiting =
    (hasClubs && orgs.isPending) || (wanted === null && details.some((d) => d.isPending));
  const choice = waiting ? null : resolveChoice(clubs, wanted);
  const at = choice ? orgList.findIndex((o) => o.id === choice.orgId) : -1;
  const org = orgList[at];
  const detail = details[at];
  const permissions: readonly PermissionKey[] = detail?.data?.permissions ?? org?.permissions ?? [];
  const can = (p: PermissionKey) => permissions.includes(p);
  const seasonId = choice?.seasonId ?? "";
  const orgId = choice?.orgId ?? "";
  // Never `useSeason`: its "season deleted" exit would replace the root it is read on. Here a deleted season drops out of the
  // choice once the club is read again.
  const season = useQuery({
    queryKey: queryKeys.season(orgId, seasonId),
    queryFn: () => seasonsApi.season(orgId, seasonId),
    enabled: enabled && seasonId !== "" && can("season_setup.read"),
    retry: retryTransient,
  });
  const { roles, query: rolesRead } = useRoles({ enabled: enabled && hasClubs });
  const teamRole = roles.find((r) => !r.isAdmin && !r.retired && r.scope === "team");
  return {
    me,
    hasClubs,
    hasLeagues,
    orgs,
    leagues,
    leagueList: hasLeagues ? [...(leagues.data?.leagues ?? [])].sort(byName) : [],
    clubs,
    details,
    waiting,
    choice,
    org,
    detail,
    card: detail?.data?.seasons.items.find((s) => s.id === choice?.seasonId),
    can,
    season,
    teamRole,
    rolesRead,
    tabs: tabsFor(permissions, choice),
    counts: tabCounts(season.data, teamRole?.key),
  };
}
export type AdminData = ReturnType<typeof useAdminData>;
