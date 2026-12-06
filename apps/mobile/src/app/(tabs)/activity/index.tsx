import type { NoticeItem } from "@sm/contracts";
import { listAnd, timeLabel } from "@sm/domain";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Stack, useScrollToTop } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError, retryTransient } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { noticeSentence } from "@/features/notices/noticeText";
import { useMarkRead, useNoticeRoutes } from "@/features/notices/openNotice";
import { Button, Heading, ListItem, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  list: { gap: t.space.sm },
  dot: {
    width: t.space.md,
    height: t.space.md,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
}));

/** "4:52 PM" in the phone's zone: the guardian's schedule subtitle names the children, then the time. */
function clockOf(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return timeLabel(`${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`);
}

function NoticeRow({ notice, onOpen }: { notice: NoticeItem; onOpen: () => void }) {
  const styles = useStyles();
  const sentence = noticeSentence(notice);
  const names = notice.params.childFirstNames;
  const guardianSchedule = notice.kind.startsWith("schedule_event_") && names && names.length > 0;
  const when = guardianSchedule
    ? `${listAnd(names)} · ${clockOf(notice.createdAt)}`
    : formatWhen(notice.createdAt);
  const unread = notice.readAt === null;
  const urgent = notice.urgent === true;
  return (
    <ListItem
      testID={`notice-row-${notice.id}`}
      eyebrow={urgent ? { text: "Urgent", testID: `notice-urgent-${notice.id}` } : undefined}
      title={sentence}
      subtitle={when}
      subtitleTestID={guardianSchedule ? `notice-subtitle-${notice.id}` : undefined}
      accessibilityLabel={`${urgent ? "Urgent. " : ""}${unread ? "Unread. " : ""}${sentence}, ${when}`}
      onPress={onOpen}
      trailing={
        unread ? (
          <View
            style={styles.dot}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : undefined
      }
    />
  );
}

/** Activity tab (FR-024): the user's own notices, newest first. A row opens what its `target` says. */
export default function ActivityTab() {
  const styles = useStyles();
  const feed = useInfiniteQuery({
    queryKey: [...queryKeys.notices, "list"] as const,
    queryFn: ({ pageParam }) => api.notices(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: retryTransient,
  });
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(feed.refetch);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, true);
  const routes = useNoticeRoutes();
  const markRead = useMarkRead();

  // `pinned` (unread urgent, newest first) is on the first page only; `items` never repeat those rows.
  // The server leaves them out of every page's `items`; a row already pinned is dropped here too (FR-015: a row shows once).
  const pinned = feed.data?.pages[0]?.pinned ?? [];
  const pinnedIds = new Set(pinned.map((n) => n.id));
  const items = (feed.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (n) => !pinnedIds.has(n.id),
  );
  const open = (n: NoticeItem) => {
    markRead(n);
    routes.open(n);
  };
  return (
    <Screen scroll scrollRef={scrollRef}>
      <Stack.Screen options={{ title: "Activity" }} />
      <Heading ref={titleRef} testID="activity-title">
        Activity
      </Heading>
      {feed.isError ? <LoadError error={feed.error} onRetry={() => void feed.refetch()} /> : null}
      {feed.isSuccess && items.length === 0 && pinned.length === 0 ? (
        <Text tone="muted" testID="activity-empty">
          Nothing yet. Updates about your children and their guardians show up here.
        </Text>
      ) : null}
      {pinned.length > 0 ? (
        <View style={styles.list} testID="activity-pinned">
          {pinned.map((n) => (
            <NoticeRow key={n.id} notice={n} onOpen={() => open(n)} />
          ))}
        </View>
      ) : null}
      <View style={styles.list}>
        {items.map((n) => (
          <NoticeRow key={n.id} notice={n} onOpen={() => open(n)} />
        ))}
      </View>
      {feed.hasNextPage ? (
        <Button
          variant="secondary"
          label="Show older"
          testID="activity-more"
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </Screen>
  );
}
