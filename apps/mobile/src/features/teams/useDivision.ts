import type { Division, SeasonDetail } from "@sm/contracts";
import { router } from "expo-router";
import { type MutableRefObject, useEffect, useRef } from "react";
import { announce } from "@/a11y/announce";
import { useIsScreenFocused } from "@/features/common/useIsFocused";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { DIVISION_PAGE } from "./wording";

/**
 * The division page's data (research R11): `useSeason` narrowed to one division. When the season loaded and the
 * division is not in it, and the page is not leaving on its own write (`leaving.current`, set before its own
 * Remove), it announces "This division was removed." once and `dismissTo` the season page. Only the focused screen acts (stacked
 * screens of the same division all see the refetch).
 */
export function useDivision(
  orgId: string,
  seasonId: string,
  divisionId: string,
): {
  query: ReturnType<typeof useSeason>;
  season: SeasonDetail | undefined;
  division: Division | undefined;
  /** The season loaded and the division is not in it. */
  missing: boolean;
  /** Set to true just before this page's own Remove, so its success isn't announced as someone else's. */
  leaving: MutableRefObject<boolean>;
} {
  const query = useSeason(orgId, seasonId);
  const season = query.data;
  const division = season?.divisions.find((d) => d.id === divisionId);
  const missing = season !== undefined && division === undefined;
  const focused = useIsScreenFocused();
  const leaving = useRef(false);
  const handled = useRef(false);
  useEffect(() => {
    if (!missing || !focused || leaving.current || handled.current) return;
    handled.current = true;
    announce(DIVISION_PAGE.removed);
    router.dismissTo({
      pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
      params: { orgId, seasonId },
    });
  }, [missing, focused, orgId, seasonId]);
  return { query, season, division, missing, leaving };
}
