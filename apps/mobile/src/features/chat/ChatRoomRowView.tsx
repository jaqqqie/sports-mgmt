import { CHAT_UNREAD_CAP, type ChatRoomRow } from "@sm/contracts";
import { chatListTime, listAnd } from "@sm/domain";
import { useWindowDimensions, View } from "react-native";
import { makeStyles, StatusLabel, Tappable, Text } from "@/ui";
import { ROW_MAX_FONT_SCALE, TRAILING_BELOW_FONT_SCALE } from "@/ui/Row";
import { MaxFontScaleContext } from "@/ui/Text";
import { RoomMark } from "./RoomMark";
import type { TeamKid } from "./useTeamKids";
import { CHAT } from "./wording";

const MARK = 44;

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    gap: t.space.md,
    paddingVertical: t.space.md,
    paddingHorizontal: t.space.lg,
  },
  divider: { borderBottomWidth: t.size.hairline, borderBottomColor: t.color.statusNeutral },
  text: { flex: 1, gap: t.space.xs / 2 },
  top: { flexDirection: "row" as const, alignItems: "baseline" as const, gap: t.space.sm },
  grow: { flex: 1 },
  bottom: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  muted: { alignSelf: "flex-start" as const },
  pill: {
    minWidth: t.space.xl,
    alignItems: "center" as const,
    paddingHorizontal: t.space.sm,
    paddingVertical: t.space.xs / 2,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  pillMuted: { backgroundColor: t.color.statusNeutral },
}));

/** The unread count as shown: the number, `99+` from the server's cap. */
export const unreadText = (n: number): string => (n >= CHAT_UNREAD_CAP ? "99+" : String(n));

/**
 * One room in the Chat list's block (035, mockup A): the marks of the adult's children on the team (or a group icon), the team, the
 * children and the season, the newest post as "<sender>: <preview>" (or "<sender>: Message removed"), its time, the unread count (grey
 * for a muted room, which also shows a "Muted" label) and "@" for an unread mention. The spoken label starts with the team and names
 * the unread, muted and mention states.
 */
export function ChatRoomRowView({
  room,
  kids,
  last: lastRow,
  onPress,
  rowRef,
}: {
  room: ChatRoomRow;
  kids: readonly TeamKid[];
  /** The block's last row has no line under it. */
  last: boolean;
  onPress: () => void;
  rowRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const id = room.teamId;
  const last = room.lastPost;
  const line = last
    ? CHAT.lastPost(
        last.senderName,
        last.removed || last.preview === null ? CHAT.removedPreview : last.preview,
      )
    : null;
  const time = last ? chatListTime(last.localDate, last.localTime, room.today) : null;
  const names = kids.length > 0 ? listAnd(kids.map((k) => k.name)) : null;
  const label = [
    room.teamName,
    names,
    room.seasonName,
    line,
    time,
    room.unread > 0 ? `${unreadText(room.unread)} unread` : null,
    room.muted ? CHAT.muted : null,
    room.mention ? CHAT.mention : null,
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
  // At large text the time goes under the name, which keeps the whole line.
  const timeBelow = fontScale >= TRAILING_BELOW_FONT_SCALE;
  const timeText = time ? (
    <Text variant="caption" tone="muted" testID={`chat-row-time-${id}`}>
      {time}
    </Text>
  ) : null;
  const loud = room.unread > 0 && !room.muted;
  return (
    <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
      <Tappable ref={rowRef} label={label} onPress={onPress} testID={`chat-room-row-${id}`}>
        <View style={[styles.row, !lastRow && styles.divider]}>
          <RoomMark kids={kids} size={MARK} />
          <View style={styles.text}>
            <View style={styles.top}>
              <View style={styles.grow}>
                <Text variant="heading">{room.teamName}</Text>
              </View>
              {timeBelow ? null : timeText}
            </View>
            <Text variant="caption" tone="muted">
              {names ? `${names} · ${room.seasonName}` : room.seasonName}
            </Text>
            {timeBelow ? timeText : null}
            {room.muted ? (
              <View style={styles.muted} accessible={false} importantForAccessibility="no">
                <StatusLabel
                  tone="neutral"
                  text={CHAT.muted}
                  icon="bell-off"
                  testID={`chat-row-muted-${id}`}
                />
              </View>
            ) : null}
            {line || room.mention || room.unread > 0 ? (
              <View style={styles.bottom}>
                <View style={styles.grow}>
                  {line ? (
                    <Text
                      variant="body"
                      tone={loud ? "default" : "muted"}
                      strong={loud}
                      numberOfLines={1}
                    >
                      {line}
                    </Text>
                  ) : null}
                </View>
                {room.mention ? (
                  <Text variant="label" testID={`chat-row-mention-${id}`}>
                    @
                  </Text>
                ) : null}
                {room.unread > 0 ? (
                  <View style={[styles.pill, room.muted && styles.pillMuted]}>
                    <Text
                      variant="caption"
                      strong
                      color={room.muted ? "onStatusNeutral" : "onAccent"}
                      testID={`chat-row-unread-${id}`}
                    >
                      {unreadText(room.unread)}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </Tappable>
    </MaxFontScaleContext.Provider>
  );
}
