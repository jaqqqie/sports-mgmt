import type {
  OrgDetail,
  OrgSummary,
  SeasonDetail,
  SeasonRegistrationsResponse,
  StaffPage,
} from "@sm/contracts";
import { type UseQueryResult, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { handleOrgGone, useAdminOrgs } from "@/features/admin/useAdminQueries";
import { useAdminLeagues } from "@/features/admin/useLeagueQueries";
import { retryTransient } from "@/features/common/errors";
import { registrationApi } from "@/features/registration/registrationApi";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { staffApi } from "@/features/staff/staffApi";
import type { SearchSource } from "./searchResults";
import type { OrgReads } from "./todoRows";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const live = (s: OrgDetail["seasons"]["items"][number]) =>
  s.status === "current" || s.status === "upcoming";

/** One org with its reads, for the org card and To do. */
export type ManageOrg = {
  summary: OrgSummary;
  detail: UseQueryResult<OrgDetail>;
  /** Undefined without `staff.read`. */
  staff: UseQueryResult<StaffPage> | undefined;
  /** Current and upcoming seasons (`season_setup.read`). */
  seasons: UseQueryResult<SeasonDetail>[];
};

/**
 * What the Manage root reads (020 plan "Contracts"): only today's reads, with today's query keys, so the pages its rows open are
 * already cached. Admin reads are made only for an adult who holds an admin role. Registrations are read only once search is used (D4).
 */
export function useManageData({ searchOn }: { searchOn: boolean }) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me, retry: retryTransient });
  const isCoach = (me.data?.teams.count ?? 0) > 0;
  const isAdmin = (me.data?.admin.orgCount ?? 0) + (me.data?.admin.leagueCount ?? 0) > 0;
  const orgs = useAdminOrgs({ enabled: isAdmin });
  const leagues = useAdminLeagues({ enabled: isAdmin });
  const orgList = isAdmin ? [...(orgs.data?.orgs ?? [])].sort(byName) : [];
  const leagueList = isAdmin ? [...(leagues.data?.leagues ?? [])].sort(byName) : [];
  const has = (o: OrgSummary, p: OrgSummary["permissions"][number]) => o.permissions.includes(p);

  const details = useQueries({
    queries: orgList.map((o) => ({
      queryKey: queryKeys.org(o.id),
      queryFn: () => adminApi.org(o.id),
      enabled: isAdmin,
      retry: retryTransient,
    })),
  });
  const staffOrgs = orgList.filter((o) => has(o, "staff.read"));
  const staffPages = useQueries({
    queries: staffOrgs.map((o) => ({
      queryKey: queryKeys.staff(o.id),
      queryFn: () => staffApi.page(o.id),
      enabled: isAdmin,
      retry: retryTransient,
    })),
  });
  const seasonKeys = orgList.flatMap((o, i) => {
    const detail = details[i]?.data;
    if (!detail?.permissions.includes("season_setup.read")) return [];
    return detail.seasons.items.filter(live).map((s) => ({ orgId: o.id, seasonId: s.id }));
  });
  const seasons = useQueries({
    queries: seasonKeys.map((k) => ({
      queryKey: queryKeys.season(k.orgId, k.seasonId),
      queryFn: () => seasonsApi.season(k.orgId, k.seasonId),
      enabled: isAdmin,
      retry: retryTransient,
    })),
  });
  const registrationKeys = seasonKeys.filter((_, i) => {
    const s = seasons[i]?.data;
    return s?.registration?.can.seeRegistrations === true;
  });
  const registrations = useQueries({
    queries: registrationKeys.map((k) => ({
      queryKey: queryKeys.seasonRegistrations(k.orgId, k.seasonId),
      queryFn: () => registrationApi.list(k.orgId, k.seasonId),
      enabled: searchOn,
      retry: retryTransient,
    })),
  });

  // What a failed admin read means beyond its own box (002): a 404 on an org's own read
  // is "no longer an admin" (today's handling). Never `handleSeasonGone`: a season deleted elsewhere just drops out of To do.
  const errors = [...details, ...staffPages, ...seasons, ...registrations].map((q) => q.error);
  const errorKey = errors.map((e) => (e ? "x" : "-")).join("");
  const latest = useRef({ errors, details, orgList });
  latest.current = { errors, details, orgList };
  // Runs once per change in which reads failed (`errorKey`), with this render's reads.
  useEffect(() => {
    if (errorKey === "") return;
    const now = latest.current;
    now.details.forEach((d, i) => {
      const org = now.orgList[i];
      if (org && isApiError(d.error) && d.error.status === 404) handleOrgGone(queryClient, org.id);
    });
  }, [errorKey, queryClient]);

  const byOrg: ManageOrg[] = orgList.map((summary, i) => ({
    summary,
    detail: details[i] as UseQueryResult<OrgDetail>,
    staff: staffPages[staffOrgs.indexOf(summary)],
    seasons: seasons.filter((_, j) => seasonKeys[j]?.orgId === summary.id),
  }));
  const reads: OrgReads[] = byOrg.map((o) => ({
    orgId: o.summary.id,
    orgName: o.summary.name,
    permissions: o.summary.permissions,
    detail: o.detail.data,
    staff: o.staff?.data,
    seasons: o.seasons.flatMap((s) => (s.data ? [s.data] : [])),
  }));
  const searchSource: Omit<SearchSource, "myTeams"> = {
    seasons: seasons.flatMap((s, i) => {
      const k = seasonKeys[i];
      return s.data && k ? [{ orgId: k.orgId, season: s.data }] : [];
    }),
    registrations: registrations.flatMap((r, i) => {
      const k = registrationKeys[i];
      return r.data && k
        ? [{ orgId: k.orgId, seasonId: k.seasonId, list: r.data as SeasonRegistrationsResponse }]
        : [];
    }),
  };
  const listsPending = isAdmin && (orgs.isPending || leagues.isPending);
  const todoPending =
    listsPending ||
    details.some((d) => d.isPending) ||
    staffPages.some((s) => s.isPending) ||
    seasons.some((s) => s.isPending);
  // A 404 is "no longer an admin" (handled above) and a 410 a season deleted elsewhere (it drops out when the org is read again): neither
  // is a box with Try again (D15).
  const todoFailed = [...details, ...staffPages, ...seasons].filter(
    (q) =>
      q.isError && !(isApiError(q.error) && (q.error.status === 404 || q.error.status === 410)),
  );

  return {
    me,
    isCoach,
    isAdmin,
    orgs,
    leagues,
    orgList,
    leagueList,
    byOrg,
    reads,
    searchSource,
    searchPending: searchOn && registrations.some((r) => r.isPending),
    listsPending,
    todoPending,
    todoFailed,
    retryTodo: () => {
      for (const q of todoFailed) void q.refetch();
    },
    refetchAll: () => {
      if (!isAdmin) return;
      void orgs.refetch();
      void leagues.refetch();
      for (const q of [...details, ...staffPages, ...seasons]) void q.refetch();
    },
  };
}
