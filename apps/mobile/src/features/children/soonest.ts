import type { ChildSchedulesResponse } from "@/features/schedules/scheduleApi";

export type ChildScheduleItem = ChildSchedulesResponse["items"][number];

/** An item whose `next` is set: the soonest event of one of the child's teams. */
export type WithNext = ChildScheduleItem & { next: NonNullable<ChildScheduleItem["next"]> };

const hasNext = (i: ChildScheduleItem): i is WithNext => i.next !== null;

/**
 * The child page's Next up (018 FR-004): the soonest `next` over the child's teams, by date, then start time, then team name. A
 * cancelled `next` stays (the card strikes it through and says what comes then). Null when no team has anything to come.
 */
export function soonest(items: readonly ChildScheduleItem[]): WithNext | null {
  const withNext = items.filter(hasNext);
  if (withNext.length === 0) return null;
  return [...withNext].sort(
    (a, b) =>
      a.next.date.localeCompare(b.next.date) ||
      a.next.startTime.localeCompare(b.next.startTime) ||
      a.team.name.localeCompare(b.team.name),
  )[0] as WithNext;
}

/**
 * The team the quick actions follow: the soonest event's team, else the first team the server sent (a team with nothing to come
 * still has a schedule and a chat). Null when the child is on no team.
 */
export function quickTeam(items: readonly ChildScheduleItem[]): ChildScheduleItem["team"] | null {
  return soonest(items)?.team ?? items[0]?.team ?? null;
}
