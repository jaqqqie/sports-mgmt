import type { ChatRoomHeader } from "@sm/contracts";
import { View } from "react-native";
import { IconButton, makeStyles, Tappable, Text } from "@/ui";
import type { ChatPeopleData } from "./chatApi";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.xs,
    backgroundColor: t.color.surface,
    borderBottomWidth: t.size.hairline,
    borderBottomColor: t.color.border,
  },
  names: { flex: 1 },
  titleLine: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  title: { flexShrink: 1 },
}));

/** "Team chat · 14 people": the room's coaches, admins who posted and family adults (today's people read); "Team chat" until it answers. */
export const subtitleOf = (people: ChatPeopleData | undefined): string =>
  people
    ? ROOM.people(people.coaches.length + people.admins.length + people.families.length)
    : ROOM.teamChat;

/** The header before the room has answered: the team's name, when the app already has it from the list. */
export function RoomHeaderLoading({ name }: { name: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.names}>
        <Text variant="heading" numberOfLines={1} testID="chat-room-loading-title">
          {name}
        </Text>
        <Text variant="caption" tone="muted">
          {ROOM.teamChat}
        </Text>
      </View>
    </View>
  );
}

/**
 * The room's header (019 US1 AS-1, AS-2): the team name (opens Room info, as before 019), "Team chat · N people" under it, and a bell that
 * mutes or unmutes the room in one tap when the adult may mute it. The bell's spoken name carries its state (IconButton has no state prop).
 */
export function RoomHeader({
  header,
  people,
  muted,
  titleRef,
  onInfo,
  onMute,
}: {
  header: ChatRoomHeader;
  people: ChatPeopleData | undefined;
  muted: boolean;
  titleRef: (node: unknown) => void;
  onInfo: () => void;
  onMute: (next: boolean) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <View style={styles.names}>
        <View style={styles.titleLine}>
          <View style={styles.title}>
            <Tappable
              ref={titleRef}
              label={header.team.name}
              hint={ROOM.roomInfo}
              onPress={onInfo}
              testID="chat-room-title"
            >
              <Text variant="heading" numberOfLines={1}>
                {header.team.name}
              </Text>
            </Tappable>
          </View>
          <Text variant="heading" tone="muted" importantForAccessibility="no" accessible={false}>
            {"›"}
          </Text>
        </View>
        <Text variant="caption" tone="muted" testID="chat-room-subtitle">
          {subtitleOf(people)}
        </Text>
      </View>
      {header.can.mute ? (
        <IconButton
          icon={muted ? "bell-off" : "bell"}
          label={muted ? ROOM.notificationsMuted : ROOM.notificationsOn}
          onPress={() => onMute(!muted)}
          testID="chat-room-mute"
        />
      ) : null}
    </View>
  );
}
