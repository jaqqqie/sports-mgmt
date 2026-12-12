import type { ScheduleEvent } from "@sm/contracts";
import { dayLabel, eventTitle, timeLabel, timeRange } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { retryTransient } from "@/features/common/errors";
import { scheduleApi } from "./scheduleApi";

/**
 * The child's teams and each one's next event (`GET /v1/children/{id}/schedules`), read again when the page comes back into view.
 * The child page's Next up card and quick actions draw from it (018; 011's per-row Next box is gone). A 404 leaves the page as it was.
 */
export function useChildSchedules(childId: string) {
  const query = useQuery({
    queryKey: queryKeys.childSchedules(childId),
    queryFn: () => scheduleApi.childSchedules(childId),
    enabled: childId !== "",
    retry: retryTransient,
  });
  useRefreshOnFocus(query.refetch);
  return query;
}

/** "Practice · Tue, Sep 7 · 6:00–7:30 PM" / "Game vs Helotes Hawks · Sat, Sep 11 · 9:00 AM": the event line with its day. */
export function nextLine(e: ScheduleEvent): string {
  const when = e.kind === "game" ? timeLabel(e.startTime) : timeRange(e.startTime, e.endTime);
  return `${eventTitle(e)} · ${dayLabel(e.date)} · ${when}`;
}
