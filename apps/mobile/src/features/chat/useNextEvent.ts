import type { ChatRoomHeader } from "@sm/contracts";
import { useCallback, useRef } from "react";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useIsScreenFocused } from "@/features/common/useIsFocused";
import { useTeamSchedule } from "@/features/schedules/useTeamSchedule";
import { type NextEvent, nextForFamily, nextForStaff } from "./nextEvent";
import { type TeamKid, useTeamKids } from "./useTeamKids";

/** How often an open room reads the next event again, so the strip doesn't keep one that has ended or changed. */
const REREAD_MS = 5 * 60_000;

/** Whether this adult's room can have a strip at all: the team's families and staff, not another admin, not an archived room. */
export const canHaveStrip = (header: ChatRoomHeader | undefined): boolean =>
  header !== undefined &&
  !header.readOnly &&
  (header.me.place === "family" || header.me.place === "team_staff");

/**
 * What the room takes from the schedule (035 A2, A4): the adult's children on the team, and the team's next event for the strip (from
 * their children's teams for a parent, from the team's schedule for its staff). Read after the room's messages (`ready`), so it never
 * holds them up; a failed read is no strip. Read again on focus, every few minutes while in front, and on a notice (`push/handlers`).
 */
export function useRoomSchedule(
  teamId: string,
  header: ChatRoomHeader | undefined,
  ready: boolean,
): { kids: readonly TeamKid[]; next: NextEvent | null } {
  const every = useIsScreenFocused() ? REREAD_MS : false;
  const staff = canHaveStrip(header) && header?.me.place === "team_staff";
  const family = canHaveStrip(header) && header?.me.place === "family";
  const own = useTeamKids(ready, every);
  const team = useTeamSchedule({ kind: "teams", teamId }, false, ready && staff, every);

  const again = useRef(() => {});
  again.current = () => {
    if (!ready) return;
    own.refetch();
    if (staff) void team.refetch();
  };
  useRefreshOnFocus(useCallback(() => again.current(), []));

  const kids = own.kids.get(teamId) ?? [];
  const next = family
    ? nextForFamily(kids, header?.today ?? "")
    : staff
      ? nextForStaff(team.data)
      : null;
  return { kids, next };
}
