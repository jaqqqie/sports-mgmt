import { useNavigation, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { chooseSeason } from "./choice";
import { useTabPage } from "./tabPage";
import { useAdminData } from "./useAdminData";

/**
 * Keeps a tab's first page and the chosen season on the same season (038 A5), whichever moves:
 *  - the page opens for another season (a link, a notice): that season becomes the choice;
 *  - the choice moves while the page is open or under another one (New season made from the season button, the season archived by
 *    someone else): the page moves to it, or closes when the new club doesn't let this adult read it.
 * A link to an archived season never was the choice (the list holds unarchived ones), so its page stays; its header names its season.
 */
export function useFollowRoute(orgId: string, seasonId?: string): void {
  const tab = useTabPage();
  const router = useRouter();
  const navigation = useNavigation();
  const { choice, card, tabs } = useAdminData();
  const page = useRef<string | null>(null);
  const agreed = useRef(false);
  const to = choice?.orgId ?? "";
  const toSeason = choice?.seasonId ?? "";
  const listed = card !== undefined;
  const allowed = tabs.some((t) => t.tab === tab);
  useEffect(() => {
    if (tab === null || orgId === "") return;
    const here = `${orgId}/${seasonId ?? ""}`;
    const moved = page.current !== here;
    page.current = here;
    if (to === orgId && (seasonId === undefined || toSeason === seasonId)) {
      agreed.current = seasonId === undefined || listed;
      return;
    }
    if (moved) {
      agreed.current = false;
      chooseSeason(orgId, seasonId ?? null);
    } else if (agreed.current && to !== "") {
      if (allowed)
        navigation.setParams(
          (seasonId === undefined ? { orgId: to } : { orgId: to, seasonId: toSeason }) as never,
        );
      else if (navigation.isFocused() && router.canDismiss()) router.dismissAll();
    }
  }, [tab, orgId, seasonId, to, toSeason, listed, allowed, navigation, router]);
}
