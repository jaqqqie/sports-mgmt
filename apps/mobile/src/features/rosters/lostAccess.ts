import type { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { announce } from "@/a11y/announce";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { orgNameFor } from "@/features/registration/useRegistrationQueries";
import { LIST } from "@/features/registration/wording";
import { postTeamNotice } from "@/features/staff/teamNotice";

/**
 * Add players got a 404: the caller no longer holds `registrations.read` (spec "Leaving controls"). Says "You no longer have
 * access to registrations for <org>." as visible text (the team page's notice line, and 009's gone notice, which the org page
 * shows) and to the screen reader, then `back()` to the team page (which hides its Roster card on its next load). `back()`, not
 * `dismissTo`: the team page is the page directly under Add players.
 */
export async function lostRosterAccess(
  queryClient: QueryClient,
  orgId: string,
  teamId: string,
): Promise<void> {
  const name = await orgNameFor(queryClient, orgId);
  const message = LIST.lostAccess(name ?? "this organization");
  setGoneNotice(message);
  postTeamNotice(teamId, message);
  announce(message);
  router.back();
}
