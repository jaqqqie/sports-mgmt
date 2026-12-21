import { dayLabel, eventTitle, timeLabel } from "@sm/domain";
import { View } from "react-native";
import { CANCELLED_WORD, cancelledLine } from "@/features/schedules/wording";
import { Icon, makeStyles, StatusLabel, StruckText, Tappable, Text, useTheme } from "@/ui";
import { ChildMarks } from "./ChildMarks";
import type { FamilyEvent } from "./familyApi";
import { nextUpDay } from "./homeEvents";
import { arriveLine, cardTeamLine, changedLine, childNames, HOME, kindWord } from "./wording";

/** Card text stops growing at 2x, like row text (the canvas rule): the card grows taller instead. */
const CARD_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.color.emphasis,
    borderRadius: t.radius.lg,
    padding: t.space.lg,
    gap: t.space.sm,
  },
  // A cancelled event is not the focal block: the emphasis goes, so the strike reads.
  cancelled: {
    backgroundColor: t.color.surface,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  top: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
  chat: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    padding: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
  },
  grow: { flex: 1 },
}));

/** What a screen reader hears: the day, children, team, title, time, place, arrive time, the words, the chat line. */
export function nextUpLabel(e: FamilyEvent, chat: string | null): string {
  return [
    `${HOME.nextUp} ${nextUpDay(e)}`,
    dayLabel(e.date),
    childNames(e),
    e.team.name,
    eventTitle(e),
    timeLabel(e.startTime),
    e.location,
    e.arriveTime ? arriveLine(e.arriveTime) : null,
    e.cancelled ? cancelledLine(e.cancelled) : null,
    changedLine(e),
    chat,
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
}

/**
 * Home's one big card (G-1): "Next up · Tomorrow", the children's marks, the start time, kind and place, and the team chat's latest
 * line. Cancelled and changed say so in words with an icon. The whole card is one button; its text is hidden from the reader, which
 * hears `nextUpLabel`.
 */
export function NextUpCard({
  event,
  chat,
  slots,
  onPress,
  ref,
}: {
  event: FamilyEvent;
  chat: string | null;
  slots: ReadonlyMap<string, number>;
  onPress: () => void;
  ref?: (node: unknown) => void;
}) {
  const styles = useStyles();
  const t = useTheme();
  const cancelled = event.cancelled !== null;
  // A cancelled card is a plain card in the page's colours; otherwise the emphasised block's roles.
  const on = (role: "onEmphasis" | "onEmphasisMuted" | "emphasisTime") =>
    cancelled ? {} : { color: role };
  const hide = {
    importantForAccessibility: "no",
    maxFontSizeMultiplier: CARD_MAX_FONT_SCALE,
  } as const;
  const time = timeLabel(event.startTime);
  const changed = changedLine(event);
  return (
    <Tappable
      {...(ref ? { ref } : null)}
      label={nextUpLabel(event, chat)}
      onPress={onPress}
      testID="home-next-card"
    >
      <View style={[styles.card, cancelled && styles.cancelled]}>
        <View style={styles.top}>
          <Text variant="label" {...on("onEmphasisMuted")} {...hide}>
            {`${HOME.nextUp} · ${nextUpDay(event)}`}
          </Text>
          <ChildMarks
            event={event}
            slots={slots}
            size={30}
            ringColor={cancelled ? t.color.surface : t.color.emphasis}
          />
        </View>
        {cancelled ? (
          <StatusLabel tone="danger" text={CANCELLED_WORD} icon="cancelled" />
        ) : event.changed ? (
          <StatusLabel tone="warning" text={HOME.changed} icon="changed" />
        ) : null}
        {cancelled ? (
          <StruckText variant="title" {...hide}>
            {time}
          </StruckText>
        ) : (
          <Text variant="time" {...on("emphasisTime")} {...hide}>
            {time}
          </Text>
        )}
        <Text variant="body" {...on("onEmphasis")} {...hide}>
          {`${kindWord(event)} · ${event.location}`}
        </Text>
        <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
          {[cardTeamLine(event), event.arriveTime ? arriveLine(event.arriveTime) : null]
            .filter((x): x is string => x !== null)
            .join(" · ")}
        </Text>
        {cancelled && event.cancelled ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {cancelledLine(event.cancelled)}
          </Text>
        ) : null}
        {changed ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {changed}
          </Text>
        ) : null}
        {chat ? (
          <View
            style={[
              styles.chat,
              { borderColor: cancelled ? t.color.border : t.color.onEmphasisMuted },
            ]}
            testID="home-next-chat"
          >
            <Icon name="chat" color={cancelled ? "text" : "onEmphasis"} />
            <View style={styles.grow}>
              <Text variant="caption" {...on("onEmphasis")} {...hide}>
                {chat}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    </Tappable>
  );
}
