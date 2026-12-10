import { useInfiniteQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { OrgActivityList } from "@/features/admin/ActivityCard";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminQueryFailure, useOrg } from "@/features/admin/useAdminQueries";
import { LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, EmptyState, Heading, Placeholder, Screen, type Text } from "@/ui";

/** Org activity, "See all" (FR-022): every audit entry for the org, newest first, in plain language. */
export default function OrgActivity() {
  const orgId = useStringParam("orgId");
  const org = useOrg(orgId);
  const feed = useInfiniteQuery({
    queryKey: [...queryKeys.orgActivity(orgId), "all"] as const,
    queryFn: ({ pageParam }) => adminApi.orgActivity(orgId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: orgId !== "",
    retry: retryTransient,
  });
  useAdminQueryFailure(feed.error, orgId);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(titleRef, feed.isSuccess);

  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Activity" }} />
      <Heading ref={titleRef} testID="org-activity-title">
        {org.data ? `${org.data.name} activity` : "Activity"}
      </Heading>
      {feed.isPending ? <Placeholder /> : null}
      {feed.isError ? <LoadError error={feed.error} onRetry={() => void feed.refetch()} /> : null}
      {feed.isSuccess && items.length === 0 ? (
        <EmptyState
          testID="org-activity-empty"
          title="Nothing has changed yet."
          body="Changes made here show up in this list."
        />
      ) : null}
      <OrgActivityList items={items} orgName={org.data?.name ?? ""} />
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          label="Show older activity"
          testID="org-activity-more"
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </Screen>
  );
}
