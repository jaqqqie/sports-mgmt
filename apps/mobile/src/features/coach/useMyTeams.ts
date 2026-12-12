import type { MyTeamsResponse } from "@sm/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { coachApi } from "./coachApi";

/** The Teams root (`GET /v1/teams`): only the teams the caller is on now, grouped by org and season. `enabled`: the Manage root skips it for an admin with no team (020). */
export function useMyTeams(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.myTeams,
    queryFn: coachApi.teams,
    enabled: options.enabled ?? true,
    retry: retryTransient,
  });
}

/**
 * One team as a coach sees it (`GET /v1/teams/{teamId}`). A `404` means it is no longer theirs; the screen reads the
 * Teams list to say which of the two "gone" messages applies. Not retried on 4xx.
 */
export function useMyTeam(teamId: string) {
  return useQuery({
    queryKey: queryKeys.myTeam(teamId),
    queryFn: () => coachApi.team(teamId),
    enabled: teamId !== "",
    retry: retryTransient,
  });
}

/** Cache surgery after a step down (contracts/api.md "Cache rules"). */
export function useCoachCache() {
  const queryClient = useQueryClient();
  return useMemo(
    () => ({
      /**
       * The step down answered with the new Teams list: set it and drop the team. `me` is not refetched, so the Teams tab
       * stays until `me` next loads (spec "Navigation").
       */
      steppedDown: (teamId: string, teams: MyTeamsResponse) => {
        queryClient.removeQueries({ queryKey: queryKeys.myTeam(teamId) });
        queryClient.setQueryData(queryKeys.myTeams, teams);
      },
      /** `409 edit_conflict` or a 404: what is current is on the server. */
      refetch: (teamId: string) =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.myTeams }),
          queryClient.invalidateQueries({ queryKey: queryKeys.myTeam(teamId) }),
        ]),
    }),
    [queryClient],
  );
}
