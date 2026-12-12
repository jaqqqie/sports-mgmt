import type { ChatRoomRow } from "@sm/contracts";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { unreadText } from "@/features/chat/ChatRoomRowView";
import { useChatBadge } from "@/features/chat/useChatBadge";
import { useChatRooms } from "@/features/chat/useChatRooms";
import { CHAT } from "@/features/chat/wording";
import { LoadError } from "@/features/common/errors";
import { Button, Heading, makeStyles, Placeholder, Row, Text } from "@/ui";
import { HOME } from "./wording";

const MAX_ROOMS = 3;

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  bottom: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  grow: { flex: 1 },
}));

function ChatRow({
  room,
  onPress,
  rowRef,
}: {
  room: ChatRoomRow;
  onPress: () => void;
  rowRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  const last = room.lastPost;
  const line = last
    ? CHAT.lastPost(
        last.senderName,
        last.removed || last.preview === null ? CHAT.removedPreview : last.preview,
      )
    : null;
  const label = [room.teamName, line, room.unread > 0 ? `${unreadText(room.unread)} unread` : null]
    .filter((x): x is string => x !== null)
    .join(", ");
  return (
    <Row
      ref={rowRef}
      accessibilityLabel={label}
      onPress={onPress}
      testID={`home-chat-row-${room.teamId}`}
    >
      <Text variant="label" numberOfLines={1} importantForAccessibility="no">
        {room.teamName}
      </Text>
      <View style={styles.bottom}>
        <View style={styles.grow}>
          {line ? (
            <Text tone="muted" numberOfLines={1} importantForAccessibility="no">
              {line}
            </Text>
          ) : null}
        </View>
        {room.unread > 0 ? (
          <Text variant="label" tone="accent" importantForAccessibility="no">
            {unreadText(room.unread)}
          </Text>
        ) : null}
      </View>
    </Row>
  );
}

/**
 * Home's Chat part (FR-009, US1 AS-7): up to three active rooms, most recent post first as the server sends them, each with its last
 * post and unread count; All chats opens the Chat tab. Shown by the Chat tab's own rule (`useChatBadge().showTab`); no new server read.
 */
export function HomeChat({
  onOpen,
  refFor,
}: {
  onOpen: (teamId: string) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const badge = useChatBadge();
  const rooms = useChatRooms();
  // Unread counts move while Home is out of sight (research R5): read the rooms again when it comes back.
  useRefreshOnFocus(rooms.refetch);
  if (!badge.showTab) return null;
  const failed = rooms.isError && !isApiError(rooms.error, "not_found");
  const active = rooms.data?.active.slice(0, MAX_ROOMS) ?? [];
  if (rooms.data && active.length === 0 && !failed) return null;
  return (
    <View testID="home-chat" style={styles.section}>
      <Heading level="heading">{HOME.chat}</Heading>
      {failed ? <LoadError error={rooms.error} onRetry={() => void rooms.refetch()} /> : null}
      {rooms.isPending ? <Placeholder rows={2} /> : null}
      {active.map((room) => (
        <ChatRow
          key={room.teamId}
          room={room}
          rowRef={refFor(`home-chat-row-${room.teamId}`)}
          onPress={() => onOpen(room.teamId)}
        />
      ))}
      <Button
        label={HOME.allChats}
        variant="secondary"
        onPress={() => {
          // As Full schedule: switch tabs, then pop the Chat stack to its root.
          router.navigate("/(tabs)/chat");
          router.dismissAll();
        }}
        testID="home-all-chats"
      />
    </View>
  );
}
