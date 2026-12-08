import { CHAT_UNREAD_CAP, type ChatRoomRow } from "@sm/contracts";
import { chatListTime } from "@sm/domain";
import { View } from "react-native";
import { makeStyles, PressableRow, Text } from "@/ui";
import { CHAT } from "./wording";

const useStyles = makeStyles((t) => ({
  top: { flexDirection: "row" as const, alignItems: "baseline" as const, gap: t.space.sm },
  grow: { flex: 1 },
  bottom: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
}));

/** The unread count as shown: the number, `99+` from the server's cap. */
export const unreadText = (n: number): string => (n >= CHAT_UNREAD_CAP ? "99+" : String(n));

/**
 * One room in the Chat list (spec US1-2, CH1): the team, the season, the newest post as "<sender>: <preview>" (or "<sender>: Message
 * removed"), its time, the unread count (grey for a muted room, which also shows a muted mark) and "@" for an unread mention. The spoken
 * label starts with the team and names the unread, muted and mention states.
 */
export function ChatRoomRowView({
  room,
  onPress,
  rowRef,
}: {
  room: ChatRoomRow;
  onPress: () => void;
  rowRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  const id = room.teamId;
  const last = room.lastPost;
  const line = last
    ? CHAT.lastPost(
        last.senderName,
        last.removed || last.preview === null ? CHAT.removedPreview : last.preview,
      )
    : null;
  const time = last ? chatListTime(last.localDate, last.localTime, room.today) : null;
  const label = [
    room.teamName,
    room.seasonName,
    line,
    time,
    room.unread > 0 ? `${unreadText(room.unread)} unread` : null,
    room.muted ? CHAT.muted : null,
    room.mention ? CHAT.mention : null,
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
  return (
    <PressableRow ref={rowRef} label={label} onPress={onPress} testID={`chat-room-row-${id}`}>
      <View style={styles.top}>
        <View style={styles.grow}>
          <Text variant="label" numberOfLines={1}>
            {room.teamName}
          </Text>
        </View>
        {time ? (
          <Text variant="caption" tone="muted" testID={`chat-row-time-${id}`}>
            {time}
          </Text>
        ) : null}
      </View>
      <Text variant="caption" tone="muted">
        {room.seasonName}
      </Text>
      <View style={styles.bottom}>
        <View style={styles.grow}>
          {line ? (
            <Text tone="muted" numberOfLines={1}>
              {line}
            </Text>
          ) : null}
        </View>
        {room.mention ? (
          <Text variant="label" tone="accent" testID={`chat-row-mention-${id}`}>
            @
          </Text>
        ) : null}
        {room.muted ? (
          <Text
            variant="caption"
            tone="muted"
            importantForAccessibility="no"
            testID={`chat-row-muted-${id}`}
          >
            {"🔕"}
          </Text>
        ) : null}
        {room.unread > 0 ? (
          <Text
            variant="label"
            tone={room.muted ? "muted" : "accent"}
            testID={`chat-row-unread-${id}`}
          >
            {unreadText(room.unread)}
          </Text>
        ) : null}
      </View>
    </PressableRow>
  );
}
