import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { type SeasonFilters, scheduleApi } from "./scheduleApi";

/**
 * The season's schedule (`GET …/schedule`), one page at a time; the next page is read when the list reaches its end, with the cursor
 * as the server sent it (research R23). The filters are part of the key, so each choice is its own list and the previous one stays up
 * while the next loads.
 */
export function useSeasonSchedule(orgId: string, seasonId: string, filters: SeasonFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.adminSeasonSchedule(orgId, seasonId, filters),
    queryFn: ({ pageParam }) => scheduleApi.season(orgId, seasonId, filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: retryTransient,
    placeholderData: keepPreviousData,
  });
}

/** The season page's Schedule card (`GET …/schedule/summary`): "12 events to come · 2 cancelled". A 404 hides the card. */
export function useScheduleSummary(orgId: string, seasonId: string) {
  return useQuery({
    queryKey: queryKeys.adminScheduleSummary(orgId, seasonId),
    queryFn: () => scheduleApi.summary(orgId, seasonId),
    retry: retryTransient,
  });
}
