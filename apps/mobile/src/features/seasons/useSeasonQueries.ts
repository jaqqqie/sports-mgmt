import type { EditConflict, OrgsResponse, SeasonDetail } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { retryTransient } from "@/features/common/errors";
import { seasonsApi } from "./seasonsApi";
import { PAGE } from "./wording";

/**
 * `410 gone` on a season request: another admin deleted it (contracts/api.md; plan "Conflicts and gone").
 * Not an access change. Says so, drops the season from the cache, refreshes what lists it, and unwinds to the org
 * page without pushing a second one: `dismissTo` the Admin root when the admin has one org (its page is the root),
 * else `[orgId]`. It can fire from the season page, the edit form or the division form.
 */
export function handleSeasonGone(queryClient: QueryClient, orgId: string, seasonId: string): void {
  queryClient.removeQueries({ queryKey: queryKeys.season(orgId, seasonId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
  void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSeasons(orgId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.copySources(orgId) });
  announce(PAGE.deleted);
  if (isOnlyOrg(queryClient, orgId)) router.dismissTo("/(tabs)/admin");
  else router.dismissTo({ pathname: "/(tabs)/admin/[orgId]", params: { orgId } });
}

/** A single-org admin's org page is the Admin root (`admin/index.tsx`); the orgs list is loaded before it shows. */
export function isOnlyOrg(queryClient: QueryClient, orgId: string): boolean {
  const orgs = queryClient.getQueryData<OrgsResponse>(queryKeys.adminOrgs)?.orgs;
  return orgs?.length === 1 && orgs[0]?.id === orgId;
}

/**
 * What a failed season request means beyond its own message: `410` is `handleSeasonGone`, `403 mfa_required`
 * and `404` are 002's (`useAdminFailure`). Pass it to a mutation's `onError` or an effect. A 410 that came from a
 * division id is the division form's to interpret first (it can't tell the two apart; the season refetch can).
 */
export function useSeasonFailure(orgId: string, seasonId: string): (error: unknown) => void {
  const queryClient = useQueryClient();
  const adminFailure = useAdminFailure(orgId);
  return useCallback(
    (error: unknown) => {
      if (isApiError(error, "gone")) handleSeasonGone(queryClient, orgId, seasonId);
      else adminFailure(error);
    },
    [queryClient, orgId, seasonId, adminFailure],
  );
}

/** Cache surgery after a season or division change (plan "Mobile client"). */
export function useSeasonCache(orgId: string) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const refreshLists = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true }),
        queryClient.invalidateQueries({ queryKey: queryKeys.archivedSeasons(orgId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.copySources(orgId) }),
      ]);
    return {
      /** A write answered with the season as it is now: that is the cache entry; the lists are stale. */
      changed: (season: SeasonDetail) => {
        queryClient.setQueryData(queryKeys.season(orgId, season.id), season);
        return refreshLists();
      },
      /** `409 edit_conflict`: the body's `current` is the truth. */
      conflicted: (conflict: EditConflict) => {
        queryClient.setQueryData(queryKeys.season(orgId, conflict.current.id), conflict.current);
      },
      /** The season is gone (deleted by this admin): drop its entry, refresh the lists. */
      removed: (seasonId: string) => {
        queryClient.removeQueries({ queryKey: queryKeys.season(orgId, seasonId) });
        return refreshLists();
      },
    };
  }, [queryClient, orgId]);
}

/** One season (`GET …/seasons/{seasonId}`; archived ones too). A 410 or 404 is handled here. */
export function useSeason(orgId: string, seasonId: string) {
  const query = useQuery({
    queryKey: queryKeys.season(orgId, seasonId),
    queryFn: () => seasonsApi.season(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  const onFailure = useSeasonFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}

/** The archived seasons list (`GET …/seasons/archived`). */
export function useArchivedSeasons(orgId: string) {
  const query = useQuery({
    queryKey: queryKeys.archivedSeasons(orgId),
    queryFn: () => seasonsApi.archived(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
  });
  const onFailure = useAdminFailure(orgId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}

/** Wizard step 2's sources (`GET …/seasons/copy-sources`); `enabled` is true once step 2 opens. */
export function useCopySources(orgId: string, options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.copySources(orgId),
    queryFn: () => seasonsApi.copySources(orgId),
    enabled: orgId !== "" && (options.enabled ?? true),
    retry: retryTransient,
  });
  const onFailure = useAdminFailure(orgId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  return query;
}
