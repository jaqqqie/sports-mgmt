import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { LoadError } from "@/features/common/errors";
import { SCHEDULE_EMPTY_BODY } from "@/features/schedules/wording";
import { EmptyState, makeStyles, Placeholder, Text, useTheme } from "@/ui";
import { BannerCard } from "./BannerCard";
import type { FamilyEvent, FamilyEventsResponse } from "./familyApi";
import { NoChildren } from "./NoChildren";
import type { KidsCount } from "./useKidsCount";
import { counter, HOME } from "./wording";

/** Up to this many cards the position is dots; above it, "3 of 9" (the dots would overflow the screen). */
const MAX_DOTS = 7;

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.space.md },
  track: { gap: t.space.md },
  dots: {
    flexDirection: "row" as const,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
  },
  // Shape, not colour, tells the current card: filled for it, an outline for the others (research R6).
  dot: {
    width: t.space.sm,
    height: t.space.sm,
    borderRadius: t.radius.full,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.accent,
  },
  dotOn: { backgroundColor: t.color.accent },
}));

function Dots({ count, index }: { count: number; index: number }) {
  const styles = useStyles();
  return (
    <View
      testID="home-banner-dots"
      accessible={false}
      importantForAccessibility="no"
      style={styles.dots}
    >
      {Array.from({ length: count }, (_, i) => (
        // The dots are identical and never reorder.
        // biome-ignore lint/suspicious/noArrayIndexKey: static list of identical shapes
        <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
      ))}
    </View>
  );
}

/** The phone's reduce-motion setting, live (false until it is read). */
function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (alive) setOn(v);
    });
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/**
 * The swipe between today's cards (research R3): one card per event, the next peeking in from the right, snapping one card per swipe.
 * With one card it is full width and has no dots; with more than 7, "3 of 9" replaces the dots. With reduce motion on, swiping still
 * works but nothing snaps (spec edge case): a plain scroll, and the dots follow the offset as it moves.
 */
function Cards({
  cards,
  showDay,
  onOpen,
  refFor,
}: {
  cards: FamilyEvent[];
  showDay: boolean;
  onOpen: (e: FamilyEvent) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  const t = useTheme();
  const window = useWindowDimensions();
  // Until the first layout, the column a phone gives (`Screen`): the window up to the content width, less the side padding.
  const [width, setWidth] = useState(
    Math.min(window.width, t.layout.maxContentWidth) - 2 * t.space.lg,
  );
  const reduceMotion = useReduceMotion();
  const [shown, setShown] = useState(0);
  const count = cards.length;
  const index = Math.min(shown, count - 1);
  const cardWidth = count > 1 ? width - t.space.xl - t.space.md : width;
  const interval = cardWidth + t.space.md;
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setWidth(w);
  }, []);
  const onEnd = useCallback(
    (e: { nativeEvent: NativeScrollEvent }) =>
      setShown(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / interval))),
    [interval],
  );
  const snap = reduceMotion
    ? { scrollEventThrottle: 16, onScroll: onEnd }
    : {
        snapToInterval: interval,
        snapToAlignment: "start" as const,
        decelerationRate: "fast" as const,
        disableIntervalMomentum: true,
      };
  return (
    <View onLayout={onLayout} style={styles.wrap}>
      <ScrollView
        horizontal
        testID="home-banner-list"
        contentContainerStyle={styles.track}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onEnd}
        {...snap}
      >
        {cards.map((item, i) => (
          <BannerCard
            key={item.id}
            ref={refFor(`home-card-${item.id}`)}
            event={item}
            index={i}
            count={count}
            width={cardWidth}
            showDay={showDay}
            onPress={() => onOpen(item)}
            testID={`home-card-${item.id}`}
          />
        ))}
      </ScrollView>
      {count > MAX_DOTS ? (
        <Text variant="caption" tone="muted" align="center">
          {counter(index, count)}
        </Text>
      ) : count > 1 ? (
        <Dots count={count} index={index} />
      ) : null}
    </View>
  );
}

/**
 * Home's banner (FR-004): today's events as cards; "Nothing on today" with the next event as one card; the empty box when nothing is
 * scheduled; "No children yet" for an adult with none. Its own placeholder (one card) and its own error box with Try again.
 */
export function HomeBanner({
  query,
  cards,
  next,
  kids,
  onOpen,
  refFor,
}: {
  query: UseInfiniteQueryResult<InfiniteData<FamilyEventsResponse>, unknown>;
  /** The events whose date is their org's today. */
  cards: FamilyEvent[];
  /** The first event after today, shown as the card when nothing is on today. */
  next: FamilyEvent | undefined;
  /** The Kids list's read, asked only when there are no events at all. */
  kids: KidsCount;
  onOpen: (e: FamilyEvent) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  const loaded = query.data !== undefined;
  const none = loaded && cards.length === 0 && !next;
  return (
    <View testID="home-banner" style={styles.wrap}>
      {query.isError ? (
        <LoadError
          error={query.error}
          onRetry={() =>
            void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
          }
        />
      ) : null}
      {!loaded && !query.isError ? <Placeholder kind="card" /> : null}
      {cards.length > 0 ? (
        <Cards cards={cards} showDay={false} onOpen={onOpen} refFor={refFor} />
      ) : null}
      {loaded && cards.length === 0 && next ? (
        <>
          <Text variant="heading">{HOME.nothingToday}</Text>
          <Cards cards={[next]} showDay onOpen={onOpen} refFor={refFor} />
        </>
      ) : null}
      {none && kids.loading ? <Placeholder kind="card" /> : null}
      {none && !kids.loading && kids.error ? (
        <LoadError error={kids.error} onRetry={kids.retry} />
      ) : null}
      {none && !kids.loading && !kids.error && kids.count === 0 ? <NoChildren /> : null}
      {none && !kids.loading && !kids.error && kids.count > 0 ? (
        <EmptyState
          testID="home-banner-empty"
          title={HOME.nothingScheduled}
          body={SCHEDULE_EMPTY_BODY}
        />
      ) : null}
    </View>
  );
}
