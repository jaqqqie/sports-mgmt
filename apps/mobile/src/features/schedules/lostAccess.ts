import { router } from "expo-router";
import { announce } from "@/a11y/announce";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { setChatNotice } from "@/features/chat/lostAccess";
import { postTeamsNotice } from "@/features/coach/teamsNotice";
import { COACH_TEAM } from "@/features/coach/wording";
import { postSeasonNotice } from "@/features/seasons/seasonNotice";
import { postTeamNotice } from "@/features/staff/teamNotice";
import { where } from "./routes";
import type { Scope } from "./scheduleApi";
import { EVENT, LOST } from "./wording";

/** The root of the stack a guardian's page was opened in (015, FR-002): Family, Home or Schedule. */
const GUARDIAN_ROOT = {
  kids: "/(tabs)/kids",
  home: "/(tabs)/home",
  schedule: "/(tabs)/schedule",
  chat: "/(tabs)/chat",
} as const;

/** Names from the last good load (the 404 itself carries none). */
export type Names = {
  org?: string | undefined;
  team?: string | undefined;
  child?: string | undefined;
};

/**
 * A 404 on a schedule view on its next load: the caller can't see this any more (spec "Leaving controls").
 *  - coach: 006's "You're no longer a coach of <team>.", shown on the Manage root (My teams);
 *  - guardian: "<child> is no longer on <team>.", shown on the root of the stack the page was opened in (Family, Home or Schedule);
 *  - admin: "You no longer have access to schedules for <org>." on the team page.
 * Said to the screen reader as well. `how`: a view goes to the stack's root (`"root"`: Manage or the guardian's stack; an admin goes `back()`), a form
 * closes itself with `back()` to the page that opened it (which finds out for itself).
 */
export function lostAccess(scope: Scope, names: Names, how: "root" | "back"): void {
  switch (scope.kind) {
    case "teams": {
      const message = names.team ? COACH_TEAM.goneLast("Coach", names.team) : COACH_TEAM.gone;
      postTeamsNotice(message);
      announce(message);
      if (how === "root") router.dismissTo("/(tabs)/admin");
      else router.back();
      return;
    }
    case "guardian": {
      const message = LOST.guardian(names.child ?? "This child", names.team ?? "this team");
      if (scope.stack === "chat") setChatNotice(message);
      else setGoneNotice(message);
      announce(message);
      router.dismissTo(GUARDIAN_ROOT[scope.stack ?? "kids"]);
      return;
    }
    case "admin": {
      const message = LOST.admin(names.org ?? "this organization");
      postTeamNotice(scope.teamId, message);
      announce(message);
      router.back();
      return;
    }
  }
}

/**
 * A 410 `gone` on an event (deleted, or no longer visible to this caller) from its page, its edit form or the cancel sheet: the
 * team is still the caller's, so this is not lost access. "This event was removed from the schedule." is announced and the team's
 * schedule is shown: `dismissTo` pops back to it when it is in the stack, and takes the event's place when the page was opened from
 * a notice (spec navigation table).
 */
export function eventRemoved(scope: Scope, overRoom = false): void {
  announce(EVENT.removed);
  // Opened over a chat room: back to it, not to a schedule nobody opened (035). The Chat stack has no schedule page at all.
  if (overRoom || (scope.kind === "guardian" && scope.stack === "chat")) {
    router.back();
    return;
  }
  router.dismissTo(where.schedule(scope) as never);
}

/** The season schedule's 404 (no `schedules.read` any more): announced, and shown on the season page it goes back to. */
export function seasonScheduleLost(seasonId: string, org: string | undefined): void {
  const message = LOST.admin(org ?? "this organization");
  postSeasonNotice(seasonId, message);
  announce(message);
  router.back();
}
