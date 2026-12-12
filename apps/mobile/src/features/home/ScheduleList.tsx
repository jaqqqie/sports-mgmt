import { dayLabel } from "@sm/domain";
import { useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useMemo, useRef } from "react";
import { SectionList, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { setGoneNotice, useGoneNotice } from "@/features/admin/goneNotice";
import { LoadError } from "@/features/common/errors";
import { SCHEDULE_EMPTY_BODY } from "@/features/schedules/wording";
import { EmptyState, Heading, makeStyles, Banner as NoticeBanner, Placeholder, Screen } from "@/ui";
import { FamilyEventRow } from "./FamilyEventRow";
import type { FamilyEvent } from "./familyApi";
import { NoChildren } from "./NoChildren";
import { eventTarget } from "./openEvent";
import { useFamilyEvents } from "./useFamilyEvents";
import { useKidsCount } from "./useKidsCount";
import { useOpeners } from "./useOpeners";
import { HOME } from "./wording";

type DaySection = { date: string; data: FamilyEvent[] };

/** Rows grouped under their own date (an event's org's date), earliest day first; within a day the server's order (start, then id). */
function byDay(events: readonly FamilyEvent[]): DaySection[] {
  const days = new Map<string, FamilyEvent[]>();
  for (const e of events) {
    const day = days.get(e.date);
    if (day) day.push(e);
    else days.set(e.date, [e]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, data]) => ({ date, data }));
}

/** A page of the server is 50 events: render that many cells at once, so a first page needs no second pass (a list cell is a day heading or a row). */
const FIRST_RENDER = 100;

const useStyles = makeStyles((t) => ({
  root: { flex: 1 },
  list: { flex: 1 },
  content: {
    flexGrow: 1,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.lg,
  },
  head: { gap: t.space.lg, paddingBottom: t.space.md },
  day: { paddingTop: t.space.md, paddingBottom: t.space.sm },
  cell: { paddingBottom: t.space.sm },
  foot: { gap: t.space.md },
}));

/**
 * The Schedule tab (spec US2; FR-006, FR-008): every upcoming event of the adult's children under day headings, earliest first, more
 * loading as you scroll to the end. No switch, filter or calendar button (slice b3). A row opens the event page over this tab; Back
 * returns to the same list instance, so the scroll stays, and focus goes to the row.
 */
export function ScheduleList() {
  const styles = useStyles();
  const router = useRouter();
  const listRef = useRef<ComponentRef<typeof SectionList<FamilyEvent, DaySection>>>(null);
  // react-navigation's `useScrollToTop` has no typing for a RN 0.88 SectionList ref, but it drives any `{ scrollTo }`: this hands it the
  // list's own scroll responder, so a second press of the Schedule tab scrolls the list to the top.
  const topRef = useMemo(
    () => ({
      current: {
        scrollTo: (o: { x?: number; y?: number; animated?: boolean }) =>
          listRef.current?.getScrollResponder()?.scrollTo(o),
      },
    }),
    [],
  );
  useScrollToTop(topRef);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, true);
  const { refFor, opened } = useOpeners(titleRef);
  const { query, events } = useFamilyEvents();
  const { refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = query;
  useRefreshOnFocus(refetch);
  const goneNotice = useGoneNotice();
  useFocusEffect(useCallback(() => () => setGoneNotice(null), []));

  const sections = useMemo(() => byDay(events), [events]);
  const loaded = query.data !== undefined;
  const kids = useKidsCount(loaded && events.length === 0);

  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const none = loaded && events.length === 0;
  const footer = (
    <View style={styles.foot}>
      {isFetchNextPageError ? (
        <LoadError error={query.error} onRetry={() => void fetchNextPage()} />
      ) : null}
      {(!loaded && !query.isError) || isFetchingNextPage ? <Placeholder rows={3} /> : null}
      {none && kids.loading ? <Placeholder rows={3} /> : null}
      {none && !kids.loading && kids.error ? (
        <LoadError error={kids.error} onRetry={kids.retry} />
      ) : null}
      {none && !kids.loading && !kids.error && kids.count === 0 ? <NoChildren /> : null}
      {none && !kids.loading && !kids.error && kids.count > 0 ? (
        <EmptyState
          testID="schedule-empty"
          title={HOME.nothingScheduled}
          body={SCHEDULE_EMPTY_BODY}
        />
      ) : null}
    </View>
  );

  return (
    <Screen testID="schedule" clearStatusBar>
      <SectionList<FamilyEvent, DaySection>
        ref={listRef}
        style={styles.list}
        contentContainerStyle={styles.content}
        sections={sections}
        keyExtractor={(e) => e.id}
        stickySectionHeadersEnabled={false}
        initialNumToRender={FIRST_RENDER}
        onEndReachedThreshold={0.5}
        onEndReached={onEndReached}
        ListHeaderComponent={
          <View style={styles.head}>
            <Heading ref={titleRef} level="display" testID="schedule-title">
              {HOME.scheduleHeading}
            </Heading>
            {goneNotice ? <NoticeBanner kind="info" message={goneNotice} /> : null}
            {/* A failed first read or refresh: above the list, so cached rows stay under it (014); a failed next page shows at the end. */}
            {query.isError && !isFetchNextPageError ? (
              <LoadError error={query.error} onRetry={() => void refetch()} />
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.day}>
            <Heading level="heading" testID={`schedule-day-${section.date}`}>
              {dayLabel(section.date)}
            </Heading>
          </View>
        )}
        renderItem={({ item }) => (
          <View style={styles.cell}>
            <FamilyEventRow
              ref={refFor(`schedule-row-${item.id}`)}
              event={item}
              showDay={false}
              onPress={() => {
                opened(`schedule-row-${item.id}`);
                router.push(eventTarget(item, "schedule") as never);
              }}
              testID={`schedule-row-${item.id}`}
            />
          </View>
        )}
        ListFooterComponent={footer}
      />
    </Screen>
  );
}
