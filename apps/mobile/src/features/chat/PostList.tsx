import { daySeparator } from "@sm/domain";
import { type ComponentRef, type ReactNode, useEffect, useRef } from "react";
import { type LayoutChangeEvent, ScrollView, View } from "react-native";
import { Button, makeStyles, Text } from "@/ui";
import { ROOM } from "./wording";

const useStyles = makeStyles((t) => ({
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.md,
    gap: t.space.xs,
  },
  day: {
    alignSelf: "center" as const,
    marginVertical: t.space.sm,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.xs,
    borderRadius: t.radius.full,
    backgroundColor: t.color.statusNeutral,
  },
  // Ink, not a child's blue: colour here belongs to the children (035).
  divider: {
    alignSelf: "center" as const,
    marginVertical: t.space.sm,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.xs,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  empty: { paddingVertical: t.space.xl },
  below: { position: "absolute" as const, bottom: t.space.md, alignSelf: "center" as const },
  frame: { flex: 1 },
}));

/**
 * One thing in the list, oldest first: a day separator, the new-posts divider ("3 new", or "New messages" when `count` is null: the
 * first page didn't reach the newest post, 019 FR-004), or a post (rendered by the room).
 */
export type ListRow =
  | { kind: "day"; date: string }
  | { kind: "divider"; count: number | null }
  | { kind: "post"; id: string; node: ReactNode };

/** The user is "at the bottom" within this many points (a new post then scrolls into view by itself). */
const NEAR_END = 120;
/** Reaching the top within this many points reads earlier posts. */
const NEAR_TOP = 80;

/**
 * The room's posts, oldest at the top (a scroll view, not a virtualised list: the window is one contiguous page set the room holds,
 * and rows have no fixed height, so jumping to the first unread post, to a quoted post or to the end needs real row positions).
 * Opens at `initialId` (the first unread post's row, so the divider is just above it) or at the end; follows new posts only while the
 * reader is at the bottom; reads earlier posts when scrolled to the top and later ones with the "New messages ↓" button.
 */
export function PostList({
  rows,
  today,
  initialId,
  scrollRequest,
  hasOlder,
  loadingOlder,
  onOlder,
  hasNewer,
  onNewer,
  empty,
  emptyRef,
  topInset = 0,
}: {
  rows: ListRow[];
  today: string;
  /** Where the list opens: a post id (its row), or `null` for the end. */
  initialId: string | null;
  /** A request to scroll a post into view (a quote jump): a new object for each request, so jumping to the same post again works. */
  scrollRequest: { id: string } | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  onOlder: () => void;
  hasNewer: boolean;
  onNewer: () => void;
  empty: boolean;
  /** The empty sentence's node: the focus target of a room with no posts. */
  emptyRef: (node: unknown) => void;
  /** Kept clear at the top for what is pinned over the list (the Next strip, 035). */
  topInset?: number;
}) {
  const styles = useStyles();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const ys = useRef(new Map<string, number>());
  const placed = useRef(false);
  const nearEnd = useRef(true);
  const lastCount = useRef(0);

  const place = () => {
    if (placed.current || rows.length === 0) return;
    placed.current = true;
    const y = initialId === null ? undefined : ys.current.get(`post:${initialId}`);
    // The row's own y is under the divider (which is a sibling above it): scroll to the divider when there is one.
    const target = y === undefined ? undefined : (ys.current.get("divider") ?? y);
    if (target === undefined) scroll.current?.scrollToEnd({ animated: false });
    else scroll.current?.scrollTo({ y: Math.max(0, target - topInset), animated: false });
  };

  const inset = useRef(topInset);
  inset.current = topInset;
  useEffect(() => {
    if (!scrollRequest) return;
    const y = ys.current.get(`post:${scrollRequest.id}`);
    if (y !== undefined)
      scroll.current?.scrollTo({ y: Math.max(0, y - inset.current), animated: true });
  }, [scrollRequest]);

  const layout = (key: string) => (e: LayoutChangeEvent) => {
    ys.current.set(key, e.nativeEvent.layout.y);
  };

  return (
    <View style={styles.frame}>
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        testID="chat-posts"
        contentContainerStyle={[styles.content, topInset > 0 && { paddingTop: topInset }]}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          nearEnd.current =
            contentOffset.y + layoutMeasurement.height >= contentSize.height - NEAR_END;
          if (contentOffset.y <= NEAR_TOP && hasOlder && !loadingOlder) onOlder();
        }}
        onContentSizeChange={() => {
          if (!placed.current) place();
          else if (rows.length > lastCount.current && nearEnd.current && !hasNewer)
            scroll.current?.scrollToEnd({ animated: true });
          lastCount.current = rows.length;
        }}
      >
        {hasOlder ? (
          <Button
            variant="secondary"
            label={ROOM.older}
            loading={loadingOlder}
            onPress={onOlder}
            testID="chat-older"
          />
        ) : null}
        {empty ? (
          <Text ref={emptyRef} tone="muted" testID="chat-room-empty">
            {ROOM.empty}
          </Text>
        ) : null}
        {rows.map((r) => {
          if (r.kind === "day")
            return (
              <View key={`day:${r.date}`} style={styles.day}>
                <Text
                  variant="caption"
                  strong
                  color="onStatusNeutral"
                  accessibilityRole="header"
                  testID={`chat-day-${r.date}`}
                >
                  {daySeparator(r.date, today)}
                </Text>
              </View>
            );
          if (r.kind === "divider")
            return (
              <View key="divider" style={styles.divider} onLayout={layout("divider")}>
                <Text
                  variant="caption"
                  strong
                  tone="onAccent"
                  testID="chat-new-divider"
                  {...(r.count === null
                    ? null
                    : { accessibilityLabel: ROOM.newCountSpoken(r.count) })}
                >
                  {r.count === null ? ROOM.newMessages : ROOM.newCount(r.count)}
                </Text>
              </View>
            );
          return (
            <View key={`post:${r.id}`} onLayout={layout(`post:${r.id}`)}>
              {r.node}
            </View>
          );
        })}
      </ScrollView>
      {hasNewer ? (
        <View style={styles.below}>
          <Button label={ROOM.newBelow} onPress={onNewer} testID="chat-new-below" />
        </View>
      ) : null}
    </View>
  );
}
