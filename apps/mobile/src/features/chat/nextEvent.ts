import type { ScheduleEvent } from "@sm/contracts";
import { timeLabel } from "@sm/domain";
import { nextUpDay } from "@/features/home/homeEvents";
import { kindWord } from "@/features/home/wording";
import { type Where, where } from "@/features/schedules/routes";
import type { GuardianStack } from "@/features/schedules/scheduleApi";
import type { RoomContext } from "./lostAccess";
import { fromRoomHref, overRoomHref } from "./roomBelow";
import type { TeamKid } from "./useTeamKids";
import { NEXT } from "./wording";

/** The team's next event as the strip needs it. `childId`: the parent's child whose event page opens; null for the team's staff. */
export type NextEvent = Pick<ScheduleEvent, "id" | "kind" | "date" | "startTime" | "location"> & {
  cancelled: boolean;
  orgToday: string;
  childId: string | null;
};

/** A parent's next event of this team, from their children on it (the server gives the first that has not ended, cancelled or not). */
export function nextForFamily(kids: readonly TeamKid[], today: string): NextEvent | null {
  for (const { id, next } of kids)
    if (next && !next.ended) return { ...pick(next), orgToday: today, childId: id };
  return null;
}

/** The same for the team's staff, from the team's own schedule (start order). */
export function nextForStaff(
  schedule: { today: string; upcoming: readonly ScheduleEvent[] } | undefined,
): NextEvent | null {
  const e = schedule?.upcoming.find((x) => !x.ended);
  return schedule && e ? { ...pick(e), orgToday: schedule.today, childId: null } : null;
}

const pick = (e: ScheduleEvent) => ({
  id: e.id,
  kind: e.kind,
  date: e.date,
  startTime: e.startTime,
  location: e.location,
  cancelled: e.cancelled !== null,
});

/** "Tomorrow 6:00 PM · Practice · Field 3"; at large text only what fits one line: the day and time, or "Cancelled · Tomorrow". */
export function nextLine(e: NextEvent, compact: boolean): string {
  const day = nextUpDay({ date: e.date, orgToday: e.orgToday });
  const when = `${day} ${timeLabel(e.startTime)}`;
  if (compact) return e.cancelled ? `${NEXT.cancelled} · ${day}` : when;
  return [...(e.cancelled ? [NEXT.cancelled] : []), when, kindWord(e), e.location].join(" · ");
}

/** The stack a parent's event sheet opens in, for a room in each place; null where that stack has none (Teams, admin): then it opens in Home. */
const SHEET_STACK: Record<RoomContext, GuardianStack | null> = {
  chat: "chat",
  home: "home",
  activity: "home",
  schedule: "schedule",
  family: "kids",
  manage: null,
  admin: null,
};

/**
 * Where the strip and a message's event card lead (035 A5, 036 A5): a parent's event sheet over the room, in the room's own stack; a coach's event page, which lives in
 * the Teams tab (038: so a room in the admin stack leads to another tab too). `otherTab`: the page is not on top of this room, so it does not say it is.
 */
export function nextTarget(
  e: Pick<NextEvent, "id" | "childId">,
  teamId: string,
  context: RoomContext,
): { href: Where; otherTab: boolean } {
  if (e.childId === null) {
    const href = where.event({ kind: "teams", teamId }, e.id);
    return context === "manage"
      ? { href: overRoomHref(href), otherTab: false }
      : { href: fromRoomHref(href), otherTab: true };
  }
  const stack = SHEET_STACK[context];
  const href = where.event(
    { kind: "guardian", childId: e.childId, teamId, stack: stack ?? "home" },
    e.id,
  );
  return stack ? { href: overRoomHref(href), otherTab: false } : { href, otherTab: true };
}
