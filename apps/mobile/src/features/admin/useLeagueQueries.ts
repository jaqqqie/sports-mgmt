import type { LeagueDetail, LeaguesResponse } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { adminApi } from "./adminApi";
import { handleGone } from "./handleGone";

/** The league's name from anything already cached, before it is dropped. */
function knownLeagueName(queryClient: QueryClient, leagueId: string): string | undefined {
  return (
    queryClient.getQueryData<LeagueDetail>(queryKeys.league(leagueId))?.name ??
    queryClient
      .getQueryData<LeaguesResponse>(queryKeys.adminLeagues)
      ?.leagues.find((l) => l.id === leagueId)?.name
  );
}

/**
 * A 404 on a league route means the caller can't read that league (any more); handled as `handleOrgGone` does for an
 * org. A link to a league that was never readable has no cached name and reads "this league".
 */
export function handleLeagueGone(queryClient: QueryClient, leagueId: string): void {
  handleGone(queryClient, {
    id: leagueId,
    knownName: knownLeagueName(queryClient, leagueId),
    message: (name) => `You no longer have access to ${name ?? "this league"}.`,
    dropKey: queryKeys.league(leagueId),
    refresh: [queryKeys.adminLeagues, queryKeys.adminOrgs],
  });
}

/** `403 mfa_required` shows the gate again; `404` on a league route is "no access" (when a league is known). */
export function useLeagueFailure(leagueId?: string): (error: unknown) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (error: unknown) => {
      if (!isApiError(error)) return;
      if (error.code === "mfa_required") {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mfa });
      } else if (error.status === 404 && leagueId) {
        handleLeagueGone(queryClient, leagueId);
      }
    },
    [queryClient, leagueId],
  );
}

/** Runs `useLeagueFailure` for a query's error once per new error. */
export function useLeagueQueryFailure(error: unknown, leagueId?: string): void {
  const onFailure = useLeagueFailure(leagueId);
  useEffect(() => {
    if (error) onFailure(error);
  }, [error, onFailure]);
}

/** The caller's leagues (`GET /v1/admin/leagues`). `enabled`: the Manage root reads it only once the check is fresh (020). */
export function useAdminLeagues(options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.adminLeagues,
    queryFn: adminApi.leagues,
    enabled: options.enabled ?? true,
    retry: retryTransient,
  });
  useLeagueQueryFailure(query.error);
  return query;
}

/** One league (`GET /v1/admin/leagues/{leagueId}`): the page, the member list and the activity page's title. */
export function useLeague(leagueId: string, options: { enabled?: boolean } = {}) {
  const query = useQuery({
    queryKey: queryKeys.league(leagueId),
    queryFn: () => adminApi.league(leagueId),
    enabled: leagueId !== "" && (options.enabled ?? true),
    retry: retryTransient,
  });
  useLeagueQueryFailure(query.error, leagueId);
  return query;
}
