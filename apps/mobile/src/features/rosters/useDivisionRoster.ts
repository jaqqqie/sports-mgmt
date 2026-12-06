import type { DivisionRoster, EditConflict } from "@sm/contracts";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { rosterApi } from "./rosterApi";

/**
 * A division's roster (`GET …/divisions/{id}/roster`): the one source of every count on the team page, Add players and the
 * division page. A 404 (no `registrations.read`) is not escalated here: the team and division pages hide their roster parts,
 * Add players says the access is gone (`AddPlayersPage`).
 */
export function useDivisionRoster(
  orgId: string,
  seasonId: string,
  divisionId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.divisionRoster(orgId, seasonId, divisionId),
    queryFn: () => rosterApi.division(orgId, seasonId, divisionId),
    enabled: enabled && orgId !== "" && seasonId !== "" && divisionId !== "",
    retry: retryTransient,
  });
}

/** A 409 that carried no body: who is unknown, so the banner says "Another admin changed this a moment ago." */
export const unknownConflict = (): Pick<EditConflict, "changedBy" | "changedAt"> => ({
  changedBy: null,
  changedAt: new Date().toISOString(),
});

/**
 * Cache surgery after a roster write. The roster of the division is the truth for the three roster views; the season (its
 * `playerCount` and `noTeamCount`), the Registrations list and the touched registrations' details are refetched.
 */
export function refreshAfterRosterWrite(
  queryClient: QueryClient,
  orgId: string,
  seasonId: string,
  registrationIds: readonly string[] = [],
): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId), exact: true }),
    queryClient.invalidateQueries({
      queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
      exact: true,
    }),
    ...registrationIds.map((id) =>
      queryClient.invalidateQueries({ queryKey: queryKeys.registration(orgId, seasonId, id) }),
    ),
  ]);
}

/** The roster cache entry's setter, for a write that answered the whole `DivisionRoster`. */
export function useRosterCache(orgId: string, seasonId: string) {
  const queryClient = useQueryClient();
  return useMemo(
    () => ({
      set: (divisionId: string, roster: DivisionRoster) =>
        queryClient.setQueryData(queryKeys.divisionRoster(orgId, seasonId, divisionId), roster),
      invalidate: (divisionId: string) =>
        queryClient.invalidateQueries({
          queryKey: queryKeys.divisionRoster(orgId, seasonId, divisionId),
          exact: true,
        }),
    }),
    [queryClient, orgId, seasonId],
  );
}
