import type { ColorRole } from "@sm/theme";
import { useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Icon, makeStyles, StruckText, Tappable, Text, useTheme } from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import {
  type CardEvent,
  type CardLine,
  cardCompact,
  cardDay,
  cardLine,
  cardSpoken,
  cardTitle,
  isFull,
} from "./eventCard";
import { STRIP_COMPACT_ABOVE } from "./NextStrip";
import { EVENT_CARD } from "./wording";

const useStyles = makeStyles((t) => ({
  card: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    paddingHorizontal: t.space.sm,
    borderRadius: t.radius.md,
    backgroundColor: t.color.background,
    overflow: "hidden" as const,
  },
  day: {
    minWidth: t.size.minTapTarget,
    minHeight: t.size.minTapTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    borderRadius: t.radius.sm,
    backgroundColor: t.color.surface,
  },
  text: { flex: 1 },
  line: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
  grow: { flex: 1 },
}));

const LOOK: Record<CardLine["state"], { color: ColorRole; icon?: "cancelled" | "changed" }> = {
  cancelled: { color: "onStatusDanger", icon: "cancelled" },
  changed: { color: "onStatusWarning", icon: "changed" },
  ended: { color: "textMuted" },
  place: { color: "textMuted" },
};

/** `event` with "Ended" turned on when its end passes while the room is open: nothing else would tell the room (036 A1). */
export function useEnding<E extends CardEvent>(event: E | null): E | null {
  const endsAt = event && isFull(event) && !event.ended ? Date.parse(event.endsAt) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt === null) return;
    const left = endsAt - Date.now();
    if (left > MAX_TIMER_MS) return;
    const timer = setTimeout(() => setNow(Math.max(Date.now(), endsAt)), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [endsAt]);
  return event && endsAt !== null && endsAt <= now ? { ...event, ended: true } : event;
}
/** The longest wait `setTimeout` takes (about 24 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** One height for every state at this text size, so a card that changes while someone reads moves nothing (036 A4). */
function useCard(): { compact: boolean; height: number; titleHeight: number; lineHeight: number } {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const compact = fontScale > STRIP_COMPACT_ABOVE;
  const scale = Math.min(fontScale, ROW_MAX_FONT_SCALE);
  const lineHeight = Math.max(t.size.icon, Math.ceil(t.type.caption.lineHeight * scale));
  const titleHeight = Math.max(t.size.icon, Math.ceil(t.type.label.lineHeight * scale));
  return {
    compact,
    titleHeight,
    lineHeight,
    height: compact
      ? Math.max(t.size.minTapTarget, lineHeight)
      : titleHeight + lineHeight + t.space.sm * 2,
  };
}

/**
 * The event a message is about (036, G-3 layout A): its day, kind and time, then its place or what happened to it. Above 1.3x text it is
 * one line. It sits inside the labelled post, which says all of it and has an "Open the event" action (`accessible={false}` here, like
 * the quote). No `onPress`: a reader with no page for it, who sees no arrow.
 */
export function EventCard({
  postId,
  event,
  onPress,
  onLongPress,
}: {
  postId: string;
  event: CardEvent;
  onPress?: (() => void) | undefined;
  onLongPress?: (() => void) | undefined;
}) {
  const styles = useStyles();
  const { compact, height, titleHeight, lineHeight } = useCard();
  const line = isFull(event) ? cardLine(event) : null;
  const look = LOOK[line?.state ?? "place"];
  const quiet = line?.state === "ended";
  const day = cardDay(event.date);
  const testID = `chat-event-card-${postId}`;
  const status = look.icon ? <Icon name={look.icon} color={look.color} /> : null;

  const content = compact ? (
    <>
      {status}
      <View style={styles.grow}>
        <Text
          variant="caption"
          strong
          color={look.icon ? look.color : quiet ? "textMuted" : "text"}
          numberOfLines={1}
        >
          {cardCompact(event)}
        </Text>
      </View>
    </>
  ) : (
    <>
      <View style={styles.day}>
        <Text variant="caption" strong tone="muted">
          {day.weekday}
        </Text>
        <Text variant="label" tone={quiet ? "muted" : "default"}>
          {day.day}
        </Text>
      </View>
      <View style={styles.text}>
        <View style={[styles.line, { height: titleHeight }]}>
          <View style={styles.grow}>
            {line?.state === "cancelled" ? (
              <StruckText variant="label" numberOfLines={1}>
                {cardTitle(event)}
              </StruckText>
            ) : (
              <Text variant="label" tone={quiet ? "muted" : "default"} numberOfLines={1}>
                {cardTitle(event)}
              </Text>
            )}
          </View>
          {/* On the title's line, so the line under it has room for "Since cancelled · Field closed" on an iPhone SE. */}
          {onPress ? <Icon name="chevron" tone="muted" /> : null}
        </View>
        <View style={[styles.line, { height: lineHeight }]}>
          {status}
          <View style={styles.grow}>
            <Text
              variant="caption"
              strong={look.icon !== undefined}
              color={look.color}
              numberOfLines={1}
            >
              {line?.text ?? ""}
            </Text>
          </View>
        </View>
      </View>
    </>
  );
  const box = [styles.card, { height }];
  if (!onPress)
    return (
      <View style={box} testID={testID}>
        {content}
      </View>
    );
  return (
    <Tappable
      label={cardSpoken(event)}
      accessible={false}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
    >
      <View style={box}>{content}</View>
    </Tappable>
  );
}

/** Where a card was, when its event is deleted while the room is open: the same height, so nothing moves (036 A2). */
export function EventGone({ postId, text }: { postId: string; text: string }) {
  const styles = useStyles();
  const { compact, height } = useCard();
  return (
    <View style={[styles.card, { height }]} testID={`chat-event-gone-${postId}`}>
      <View style={styles.grow}>
        <Text variant="caption" tone="muted" numberOfLines={compact ? 1 : 2}>
          {compact ? EVENT_CARD.goneShort : text}
        </Text>
      </View>
    </View>
  );
}
