import type { SeasonDetail, Team } from "@sm/contracts";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { announce } from "@/a11y/announce";
import { useIsScreenFocused } from "@/features/common/useIsFocused";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { TEAM_GONE } from "./wording";

const SEASON_PAGE = "/(tabs)/admin/[orgId]/seasons/[seasonId]" as const;
const DIVISION_PAGE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]" as const;

/**
 * Where a screen of a removed team goes (006 plan "Conflicts and gone"): the team page itself (`"back"`) is the one on
 * top of the division page, so `back()` lands there; Edit team and the read-only view sit above the team page, which
 * is gone too, so they `dismissTo` the division page (SI-14). A division that is gone too always means the season page.
 */
export type LeaveTo = "back" | "division";

function leave(
  router: ReturnType<typeof useRouter>,
  to: LeaveTo,
  divisionStillThere: boolean,
  orgId: string,
  seasonId: string,
  divisionId: string,
): void {
  if (!divisionStillThere) router.dismissTo({ pathname: SEASON_PAGE, params: { orgId, seasonId } });
  else if (to === "back") router.back();
  else router.dismissTo({ pathname: DIVISION_PAGE, params: { orgId, seasonId, divisionId } });
}

export function findTeam(season: SeasonDetail, teamId: string): Team | undefined {
  for (const d of season.divisions) {
    const t = d.teams.find((x) => x.id === teamId);
    if (t) return t;
  }
  return undefined;
}

/**
 * `410 gone` on a team request that is not about a target division: the season refetch says what is gone. The
 * season itself (its own 410 is `useSeasonFailure`'s); else the team: "This team was removed." and back, or
 * `dismissTo` the season page when its division is gone too. `markSaved` lets a form with typing leave quietly.
 * Answers null once it has left, or the error of a season read that failed: the caller is still on its page and says so.
 */
export function useTeamGone(
  orgId: string,
  seasonId: string,
  divisionId: string,
  markSaved?: () => void,
  leaving?: { current: boolean },
  to: LeaveTo = "division",
): () => Promise<unknown> {
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  return async () => {
    try {
      const fresh = await seasonsApi.season(orgId, seasonId);
      markSaved?.();
      if (leaving) leaving.current = true; // the vanished-team watcher must not announce it a second time
      void cache.changed(fresh);
      announce(TEAM_GONE);
      leave(
        router,
        to,
        fresh.divisions.some((d) => d.id === divisionId),
        orgId,
        seasonId,
        divisionId,
      );
      return null;
    } catch (error) {
      markSaved?.();
      onFailure(error);
      return error;
    }
  };
}

/**
 * A team that vanished from the season while its screen was open (seen on a refetch, not on our own request):
 * "This team was removed." once, then leave as `useTeamGone` does. Only the focused screen acts. `markSaved` lets
 * a form with typing leave quietly. Pass `present` = the team is still in the loaded season, `loaded` = the season
 * has loaded.
 */
export function useTeamVanished(args: {
  loaded: boolean;
  present: boolean;
  divisionStillThere: boolean;
  orgId: string;
  seasonId: string;
  /** The route's division (the division page under the team page). */
  divisionId: string;
  markSaved?: () => void;
  leaving?: { current: boolean };
  to?: LeaveTo;
}): void {
  const { loaded, present, divisionStillThere, orgId, seasonId, divisionId, markSaved, leaving } =
    args;
  const to = args.to ?? "division";
  const router = useRouter();
  const focused = useIsScreenFocused();
  const handled = useRef(false);
  useEffect(() => {
    if (!loaded || present || !focused || handled.current || leaving?.current) return;
    handled.current = true;
    markSaved?.();
    announce(TEAM_GONE);
    leave(router, to, divisionStillThere, orgId, seasonId, divisionId);
  }, [
    loaded,
    present,
    focused,
    divisionStillThere,
    orgId,
    seasonId,
    divisionId,
    markSaved,
    leaving,
    router,
    to,
  ]);
}
