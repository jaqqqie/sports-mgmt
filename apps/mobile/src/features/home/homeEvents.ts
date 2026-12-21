import type { ChatRoomRow } from "@sm/contracts";
import { addDays, dayLabel } from "@sm/domain";
import { CHAT } from "@/features/chat/wording";
import type { FamilyEvent } from "./familyApi";

/** How many days after the org's today "This week" reaches. */
export const WEEK_DAYS = 7;

/** The events of one child (all of them when `childId` is null). A sibling event stays under either child. */
export function forChild(events: readonly FamilyEvent[], childId: string | null): FamilyEvent[] {
  return childId === null
    ? [...events]
    : events.filter((e) => e.children.some((c) => c.id === childId));
}

/** Next up: the first event that has not ended. A cancelled one counts: the card says so. */
export function nextUpOf(events: readonly FamilyEvent[]): FamilyEvent | undefined {
  return events.find((e) => !e.ended);
}

/** This week: the other events that have not ended, up to 7 days after their org's today. */
export function thisWeekOf(
  events: readonly FamilyEvent[],
  next: FamilyEvent | undefined,
): FamilyEvent[] {
  return events.filter(
    (e) => !e.ended && e.id !== next?.id && e.date <= addDays(e.orgToday, WEEK_DAYS),
  );
}

/** The last day the loaded pages must reach for "This week" to be whole: 7 days after the latest org today seen. */
export function weekEnd(events: readonly FamilyEvent[]): string | null {
  let latest: string | null = null;
  for (const e of events) if (latest === null || e.orgToday > latest) latest = e.orgToday;
  return latest === null ? null : addDays(latest, WEEK_DAYS);
}

/** "Today", "Tomorrow", or "Sat, Sep 11". */
export function nextUpDay(e: Pick<FamilyEvent, "date" | "orgToday">): string {
  if (e.date === e.orgToday) return "Today";
  if (e.date === addDays(e.orgToday, 1)) return "Tomorrow";
  return dayLabel(e.date);
}

/** The team chat's latest line for Next up: "Tanya Brooks: Do they need cleats…"; null with no room for the team or no post in it. */
export function chatLineFor(
  rooms: readonly ChatRoomRow[] | undefined,
  teamId: string,
): string | null {
  const last = rooms?.find((r) => r.teamId === teamId)?.lastPost;
  if (!last) return null;
  return CHAT.lastPost(
    last.senderName,
    last.removed || last.preview === null ? CHAT.removedPreview : last.preview,
  );
}

/**
 * How far the loaded pages must reach: 7 days past the latest org today, or, with a child picked who has no event that has not ended
 * in the pages so far, the last loaded date (so the next page is read while there is one; the hook stops on a failed page).
 */
export function fillTarget(events: readonly FamilyEvent[], childId: string | null): string | null {
  const last = events.at(-1)?.date ?? null;
  if (childId !== null && last !== null && nextUpOf(forChild(events, childId)) === undefined)
    return last;
  return weekEnd(events);
}
