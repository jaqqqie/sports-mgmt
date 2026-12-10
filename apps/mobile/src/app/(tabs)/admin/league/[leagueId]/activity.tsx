import { useInfiniteQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { LeagueActivityList } from "@/features/admin/ActivityCard";
import { adminApi } from "@/features/admin/adminApi";
import { useLeague, useLeagueQueryFailure } from "@/features/admin/useLeagueQueries";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, EmptyState, Heading, Placeholder, Screen, type Text } from "@/ui";

/** League activity, "See all" (FR-012): every league activity entry, newest first, in plain language. */
export default function LeagueActivity() {
  const leagueId = useStringParam("leagueId");
  const league = useLeague(leagueId);
  const feed = useInfiniteQuery({
    queryKey: [...queryKeys.leagueActivity(leagueId), "all"] as const,
    queryFn: ({ pageParam }) => adminApi.leagueActivity(leagueId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: leagueId !== "",
    retry: retryTransient,
  });
  useLeagueQueryFailure(feed.error, leagueId);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(titleRef, feed.isSuccess);

  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Activity" }} />
      <Heading ref={titleRef} testID="league-activity-title">
        {league.data ? `${league.data.name} activity` : "Activity"}
      </Heading>
      {feed.isPending ? <Placeholder /> : null}
      {feed.isError ? <LoadError error={feed.error} onRetry={() => void feed.refetch()} /> : null}
      {feed.isSuccess && items.length === 0 ? (
        <EmptyState
          testID="league-activity-empty"
          title="Nothing has changed yet."
          body="Changes made here show up in this list."
        />
      ) : null}
      <LeagueActivityList items={items} leagueName={league.data?.name ?? ""} />
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          label="Show older activity"
          testID="league-activity-more"
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </Screen>
  );
}
