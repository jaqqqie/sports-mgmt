import { useWindowDimensions, View } from "react-native";
import { Icon, makeStyles, Tappable, Text, useTheme } from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import { type NextEvent, nextLine } from "./nextEvent";
import { NEXT } from "./wording";

const useStyles = makeStyles((t) => ({
  strip: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    minHeight: t.size.minTapTarget,
    paddingLeft: t.space.md,
    paddingRight: t.space.sm,
    borderRadius: t.radius.card,
    backgroundColor: t.color.emphasis,
  },
  line: { flex: 1 },
}));

/** Above this text size the strip says only what fits on its one line; the event itself is one tap away. */
export const STRIP_COMPACT_ABOVE = 1.3;

/** How tall the strip is at this text size (one line, never under the tap target): the list keeps this much clear at its top. */
export function useStripHeight(): number {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const line = t.type.label.lineHeight * Math.min(fontScale, ROW_MAX_FONT_SCALE);
  return Math.max(t.size.minTapTarget, Math.ceil(line));
}

/** The team's next event, pinned over the top of the messages (035 A4, G-3). It is always one line; the spoken name says all of it. */
export function NextStrip({ event, onPress }: { event: NextEvent; onPress: () => void }) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const compact = fontScale > STRIP_COMPACT_ABOVE;
  return (
    <Tappable
      label={`${NEXT.spoken}: ${nextLine(event, false)}`}
      onPress={onPress}
      testID="chat-next-strip"
    >
      <View style={styles.strip}>
        {event.cancelled ? <Icon name="cancelled" color="onEmphasis" /> : null}
        {compact ? null : (
          <Text variant="caption" strong color="onEmphasisMuted" importantForAccessibility="no">
            {NEXT.label}
          </Text>
        )}
        <View style={styles.line}>
          <Text
            variant="label"
            color="onEmphasis"
            numberOfLines={1}
            importantForAccessibility="no"
            testID="chat-next-line"
          >
            {nextLine(event, compact)}
          </Text>
        </View>
        <Icon name="chevron" color="onEmphasis" />
      </View>
    </Tappable>
  );
}
