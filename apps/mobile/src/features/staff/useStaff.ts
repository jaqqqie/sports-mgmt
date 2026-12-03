import type { SeasonDetail } from "@sm/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { retryTransient } from "@/features/common/errors";
import { useSeasonCache } from "@/features/seasons/useSeasonQueries";
import { staffApi } from "./staffApi";

/**
 * The Staff page (`GET …/staff?seasonId=`). `seasonId` undefined asks for the service's choice (FR-015). A `404` is 002's
 * "no longer an admin" (handled here); a `410` (the chosen season is gone or archived) is left to the screen, which
 * drops its choice and refetches the default.
 */
export function useStaffPage(orgId: string, seasonId?: string) {
  const query = useQuery({
    queryKey: queryKeys.staff(orgId, seasonId),
    queryFn: () => staffApi.page(orgId, seasonId),
    enabled: orgId !== "",
    retry: retryTransient,
  });
  const onFailure = useAdminFailure(orgId);
  useEffect(() => {
    if (query.error && !isApiError(query.error, "gone")) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}

/**
 * One person's page (`GET …/people/{adultId}`). A `410` means they have left staff: the screen says so; `404` is
 * handled here.
 */
export function usePerson(orgId: string, adultId: string) {
  const query = useQuery({
    queryKey: queryKeys.person(orgId, adultId),
    queryFn: () => staffApi.person(orgId, adultId),
    enabled: orgId !== "" && adultId !== "",
    retry: retryTransient,
  });
  const onFailure = useAdminFailure(orgId);
  useEffect(() => {
    if (query.error && !isApiError(query.error, "gone")) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}

/** Cache surgery after a staff change (contracts/api.md "Cache rules"). */
export function useStaffCache(orgId: string) {
  const queryClient = useQueryClient();
  const seasons = useSeasonCache(orgId);
  return useMemo(() => {
    const staleStaff = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.staffAll(orgId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.personAll(orgId) }),
      ]);
    return {
      /** A team-staff write answered with the season as it is now: that is the season's cache entry; staff views are stale. */
      changed: (season: SeasonDetail) => Promise.all([seasons.changed(season), staleStaff()]),
      /** `409 edit_conflict` on a team-staff write: `current` is the truth. */
      conflicted: seasons.conflicted,
      /** An invite was created, revoked or confirmed: the Staff page, the invite's team's season and the org row change. */
      inviteChanged: (seasonId?: string) =>
        Promise.all([
          staleStaff(),
          seasonId
            ? queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) })
            : undefined,
          queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true }),
        ]),
      /** Someone was removed from staff: everything under the org is stale (staff, people, seasons, the org page). */
      removedFromStaff: () => queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId) }),
      staleStaff,
    };
  }, [queryClient, seasons, orgId]);
}
