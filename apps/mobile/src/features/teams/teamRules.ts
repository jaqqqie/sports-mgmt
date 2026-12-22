import type { RoleDefinition, ScheduleCounts, SeasonDetail, Team } from "@sm/contracts";
import { isApiError } from "@/api/client";
import type { TeamEventsRefusal } from "./TeamHasEventsDialog";
import { TEAM_SETTINGS } from "./wording";

/** What a team still needs, most pressing first (040 A1). `waiting`: a head coach is invited and hasn't answered. */
export type TeamNeed =
  | { need: "staff" }
  | { need: "head" }
  | { need: "waiting"; inviteId: string; name: string }
  | { need: "nothing" };

type Counts = Pick<ScheduleCounts, "toCome" | "cancelledToCome" | "past">;
type TeamRole = Pick<RoleDefinition, "key" | "positions">;

/** A season that is over (or put away), or an archived team, has nothing left to staff. */
export const staffingOver = (season: Pick<SeasonDetail, "status" | "archived">): boolean =>
  season.status === "ended" || season.archived !== null;

/** Null: this adult can't read the staff, or there is nothing to say (an archived team, a season that is over). */
export function teamNeed(
  season: Pick<SeasonDetail, "status" | "archived">,
  team: Pick<Team, "staff" | "archived">,
  role: TeamRole | undefined,
): TeamNeed | null {
  if (role === undefined || team.staff === null || team.archived || staffingOver(season))
    return null;
  const held = team.staff.filter((e) => e.roleKey === role.key);
  if (held.length === 0) return { need: "staff" };
  if (role.positions === null || held.some((e) => e.kind === "member" && e.position === "head"))
    return { need: "nothing" };
  for (const e of held)
    if (e.kind === "invite" && e.position === "head")
      return { need: "waiting", inviteId: e.inviteId, name: e.inviteeName };
  return { need: "head" };
}

/**
 * Why a team can't be moved, archived or deleted now, in words; null: nothing known stands in the way. The same rules as the service's
 * (`app.update_team` and its neighbours). A count this adult can't read is left to the service, which refuses with its own.
 */
export function blockedReasons(
  team: Pick<Team, "playerCount" | "staff">,
  counts: Counts | undefined,
  staffPlural: string,
): { move: string | null; archive: string | null; delete: string | null } {
  const players = team.playerCount ?? 0;
  const toCome = counts?.toCome ?? 0;
  const anyEvent = counts !== undefined && toCome + counts.cancelledToCome + counts.past > 0;
  const staffed = (team.staff ?? []).length > 0;
  const held = players > 0 || toCome > 0 ? TEAM_SETTINGS.blocked(players, toCome) : null;
  return {
    move: held,
    archive: held,
    delete:
      players > 0 || staffed || anyEvent
        ? TEAM_SETTINGS.deleteBlocked(
            players,
            staffed ? staffPlural.toLowerCase() : null,
            anyEvent,
            held === null,
          )
        : null,
  };
}

/** The service's refusal of a move, archive or delete because of what the team holds. */
export type TeamRefusal =
  | { why: "players"; count: number }
  | { why: "staff" }
  | { why: "events"; events: TeamEventsRefusal };

export function refusalOf(error: unknown, op: "move" | "archive" | "delete"): TeamRefusal | null {
  if (isApiError(error, "team_has_players"))
    return { why: "players", count: error.playerCount ?? 1 };
  if (isApiError(error, "team_has_staff")) return { why: "staff" };
  if (isApiError(error, "team_has_events"))
    return {
      why: "events",
      events: op === "delete" ? { for: op } : { for: op, count: error.eventCount ?? 1 },
    };
  return null;
}
