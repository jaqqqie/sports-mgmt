import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { type FamilyEvent, familyEvents } from "./familyApi";

/** The page size Home and Schedule ask for (contracts: default 50, at most 100). */
export const FAMILY_PAGE_SIZE = 50;

/** How many events after today Home's Next up lists. */
export const NEXT_UP_COUNT = 2;

/**
 * The family's events, page after page (research R5). `keepFillingToday`: Home's banner has no cap and Next up wants two events after
 * today, so while the pages loaded so far hold fewer than that (three when nothing is on today: the first becomes the banner's one
 * card) and there is another page, the next page is read too. A failed page stops that (no loop); the screen's Try again asks again.
 */
export function useFamilyEvents({ keepFillingToday = false }: { keepFillingToday?: boolean } = {}) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.familyEvents,
    queryFn: ({ pageParam }) => familyEvents(pageParam, FAMILY_PAGE_SIZE),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: retryTransient,
  });
  const events: FamilyEvent[] = query.data?.pages.flatMap((p) => p.items) ?? [];
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, isFetching, fetchNextPage } =
    query;
  // A new page is a new reason to look again, even when every flag is back where it was before the page was asked for.
  const pageCount = query.data?.pages.length ?? 0;
  const todayCount = events.filter((e) => e.date === e.orgToday).length;
  const needMore =
    events.length - todayCount < (todayCount === 0 ? NEXT_UP_COUNT + 1 : NEXT_UP_COUNT);
  useEffect(() => {
    if (
      keepFillingToday &&
      pageCount > 0 &&
      needMore &&
      hasNextPage &&
      !isFetchingNextPage &&
      !isFetching &&
      !isFetchNextPageError
    )
      void fetchNextPage();
  }, [
    keepFillingToday,
    pageCount,
    needMore,
    hasNextPage,
    isFetchingNextPage,
    isFetching,
    isFetchNextPageError,
    fetchNextPage,
  ]);
  return { query, events };
}
