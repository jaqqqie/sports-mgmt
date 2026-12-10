import { possessive } from "@sm/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActivityList } from "@/features/children/ActivityList";
import { useChild } from "@/features/children/useChild";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, EmptyState, Heading, Placeholder, Screen, type Text } from "@/ui";

/** Child activity, "See all" (FR-027): every audit entry for the child, newest first, plain language. */
export default function ChildActivity() {
  const childId = useStringParam("childId");
  const child = useChild(childId);
  const feed = useInfiniteQuery({
    queryKey: [...queryKeys.childActivity(childId), "all"] as const,
    queryFn: ({ pageParam }) => api.childActivity(childId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: childId !== "",
    retry: retryTransient,
  });
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(titleRef, feed.isSuccess);

  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Activity" }} />
      <Heading ref={titleRef} testID="child-activity-title">
        {child.data ? `${possessive(child.data.firstName)} activity` : "Activity"}
      </Heading>
      {feed.isError ? <LoadError error={feed.error} onRetry={() => void feed.refetch()} /> : null}
      {feed.isSuccess && items.length === 0 ? (
        <EmptyState
          testID="child-activity-empty"
          title="Nothing has changed yet."
          body="Changes made here show up in this list."
        />
      ) : null}
      {feed.isPending ? <Placeholder /> : null}
      <ActivityList items={items} childName={child.data?.firstName ?? ""} />
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          label="Show older activity"
          testID="child-activity-more"
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </Screen>
  );
}
