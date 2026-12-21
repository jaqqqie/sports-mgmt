import type { ChatRoomRow } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useRef } from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError, retryTransient } from "@/features/common/errors";
import { EmptyState, Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";
import { ChatRoomRowView } from "./ChatRoomRowView";
import { chatApi } from "./chatApi";
import { useChatNotice } from "./lostAccess";
import { useChatRooms } from "./useChatRooms";
import { useTeamKids } from "./useTeamKids";
import { CHAT } from "./wording";

const useStyles = makeStyles((t) => ({
  list: { gap: t.space.lg },
  block: {
    borderRadius: t.radius.card,
    backgroundColor: t.color.surface,
    overflow: "hidden" as const,
  },
}));

/**
 * The Chat tab's list (spec US1-1, US1-2, US5-5; CH1): one row per room, most recent post first, then "Archived". Focus starts on the
 * "Chat" heading; coming back from a room focuses the row that was opened. The list and the badge are read again when the tab is focused.
 * An admin with no rooms sees the empty sentence; a room the adult just lost shows its sentence once.
 */
export function ChatListScreen() {
  const styles = useStyles();
  const router = useRouter();
  const rooms = useChatRooms();
  const badge = useQuery({
    queryKey: queryKeys.chatBadge,
    queryFn: chatApi.badge,
    retry: retryTransient,
  });
  const { refetch: refetchRooms } = rooms;
  const { refetch: refetchBadge } = badge;
  const refresh = useCallback(() => {
    void refetchRooms();
    void refetchBadge();
  }, [refetchRooms, refetchBadge]);
  useRefreshOnFocus(refresh);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(headingRef, true);
  const remember = useReturnFocus(headingRef);
  const rowRefs = useRef(new Map<string, { current: unknown }>());
  const notice = useChatNotice();

  const data = rooms.data;
  const open = (teamId: string) => {
    const holder = rowRefs.current.get(teamId);
    if (holder) remember(holder);
    router.push({ pathname: "/(tabs)/chat/[teamId]", params: { teamId } });
  };
  const rowRef = (teamId: string) => (node: unknown) => {
    let holder = rowRefs.current.get(teamId);
    if (!holder) {
      holder = { current: null };
      rowRefs.current.set(teamId, holder);
    }
    holder.current = node;
  };
  // After the rooms, so the list never waits for it (034).
  const { kids } = useTeamKids(data !== undefined);
  const block = (list: ChatRoomRow[]) => (
    <View style={styles.block}>
      {list.map((room, i) => (
        <ChatRoomRowView
          key={room.teamId}
          room={room}
          kids={kids.get(room.teamId) ?? []}
          last={i === list.length - 1}
          rowRef={rowRef(room.teamId)}
          onPress={() => open(room.teamId)}
        />
      ))}
    </View>
  );
  const failed = rooms.isError && !isApiError(rooms.error, "not_found");

  return (
    <Screen scroll scrollRef={scrollRef} headerless>
      <Heading ref={headingRef} level="display" testID="chat-heading">
        {CHAT.heading}
      </Heading>
      {notice ? <Text testID="chat-notice">{notice}</Text> : null}
      {failed ? (
        <View testID="chat-error">
          <LoadError error={rooms.error} onRetry={() => void rooms.refetch()} />
        </View>
      ) : null}
      {data && data.active.length + data.archived.length === 0 ? (
        <EmptyState testID="chat-empty" title={CHAT.empty} />
      ) : null}
      {rooms.isPending ? <Placeholder /> : null}
      {data ? (
        <View style={styles.list} testID="chat-list">
          {data.active.length > 0 ? block(data.active) : null}
          {data.archived.length > 0 ? (
            <Heading level="heading" testID="chat-archived-heading">
              {CHAT.archived}
            </Heading>
          ) : null}
          {data.archived.length > 0 ? block(data.archived) : null}
        </View>
      ) : null}
    </Screen>
  );
}
