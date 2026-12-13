import { dayLabel, eventTitle, timeLabel } from "@sm/domain";
import { View } from "react-native";
import { CANCELLED_WORD, cancelledLine } from "@/features/schedules/wording";
import { makeStyles, StatusLabel, StruckText, Tappable, Text } from "@/ui";
import type { FamilyEvent } from "./familyApi";
import {
  arriveLine,
  cardPosition,
  cardTeamLine,
  changedLine,
  childNames,
  HOME,
  kindWord,
} from "./wording";

/** Card text stops growing at 2x, like row text (the canvas rule): the card grows taller instead. */
const CARD_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.color.emphasis,
    borderRadius: t.radius.lg,
    padding: t.space.lg,
    gap: t.space.xs,
    minHeight: t.size.minTapTarget,
  },
  // A cancelled event is not the day's focal block: the emphasis goes, so the strike (muted grey) reads.
  cancelled: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.lg,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    padding: t.space.lg,
    gap: t.space.xs,
    minHeight: t.size.minTapTarget,
  },
  top: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
}));

/** What a screen reader hears: the child, team, title, (day), time, place, arrive time, the words, and the card's position. */
export function cardLabel(e: FamilyEvent, index: number, count: number, showDay: boolean): string {
  return [
    childNames(e),
    e.team.name,
    eventTitle(e),
    showDay ? dayLabel(e.date) : null,
    timeLabel(e.startTime),
    e.location,
    e.arriveTime ? `arrive ${timeLabel(e.arriveTime)}` : null,
    e.cancelled ? cancelledLine(e.cancelled) : null,
    changedLine(e),
    cardPosition(index, count),
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
}

/**
 * One banner card (R3, R6; 023): the emphasised block (`emphasis`) with the kind, the child's name, the start time in `emphasisTime`,
 * the team line ("Hawks 10U vs Riverside"; a practice: the team), the place and, when set, the arrive time. The whole card is one button with its position spoken; the text inside is hidden from the reader.
 * A cancelled card's time is struck through and says "Cancelled · <Reason>"; a changed card says "Changed: was …".
 */
export function BannerCard({
  event,
  index,
  count,
  width,
  showDay,
  onPress,
  testID,
  ref,
}: {
  event: FamilyEvent;
  index: number;
  count: number;
  width: number;
  /** The "next event" card on a day with nothing on: it names its day. */
  showDay: boolean;
  onPress: () => void;
  testID: string;
  ref?: (node: unknown) => void;
}) {
  const styles = useStyles();
  // A cancelled card is a plain card in the page's colours; otherwise the emphasised block's roles (023 D6).
  const on = (role: "onEmphasis" | "onEmphasisMuted" | "emphasisTime") =>
    event.cancelled ? {} : { color: role };
  const hide = {
    importantForAccessibility: "no",
    maxFontSizeMultiplier: CARD_MAX_FONT_SCALE,
  } as const;
  const time = timeLabel(event.startTime);
  const changed = changedLine(event);
  return (
    <Tappable
      {...(ref ? { ref } : null)}
      label={cardLabel(event, index, count, showDay)}
      onPress={onPress}
      testID={testID}
    >
      <View style={[event.cancelled ? styles.cancelled : styles.card, { width }]}>
        <View style={styles.top}>
          <Text variant="label" {...on("onEmphasisMuted")} {...hide}>
            {kindWord(event)}
          </Text>
          {event.cancelled ? (
            <StatusLabel tone="danger" text={CANCELLED_WORD} />
          ) : event.changed ? (
            <StatusLabel tone="warning" text={HOME.changed} />
          ) : null}
        </View>
        <Text variant="label" {...on("onEmphasisMuted")} {...hide}>
          {childNames(event)}
        </Text>
        {showDay ? (
          <Text variant="body" {...on("onEmphasisMuted")} {...hide}>
            {dayLabel(event.date)}
          </Text>
        ) : null}
        {event.cancelled ? (
          // A cancelled card is not emphasised: its struck time keeps the title size, as the child's card does.
          <StruckText variant="title" {...hide}>
            {time}
          </StruckText>
        ) : (
          <Text variant="time" {...on("emphasisTime")} {...hide}>
            {time}
          </Text>
        )}
        <Text variant="body" {...on("onEmphasis")} {...hide}>
          {cardTeamLine(event)}
        </Text>
        <Text variant="body" {...on("onEmphasisMuted")} {...hide}>
          {event.location}
        </Text>
        {event.arriveTime ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {arriveLine(event.arriveTime)}
          </Text>
        ) : null}
        {event.cancelled ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {cancelledLine(event.cancelled)}
          </Text>
        ) : null}
        {changed ? (
          <Text variant="caption" {...on("onEmphasisMuted")} {...hide}>
            {changed}
          </Text>
        ) : null}
      </View>
    </Tappable>
  );
}
