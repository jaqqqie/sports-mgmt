import { dayLabel } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SectionList, View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { setGoneNotice, useGoneNotice } from "@/features/admin/goneNotice";
import { LoadError } from "@/features/common/errors";
import { SCHEDULE_EMPTY_BODY } from "@/features/schedules/wording";
import {
  EmptyState,
  FilterButton,
  Heading,
  makeStyles,
  Banner as NoticeBanner,
  Placeholder,
  Screen,
  Text,
  useFrameInsets,
  useTheme,
} from "@/ui";
import { AddToCalendar } from "./AddToCalendar";
import { ChildChips } from "./ChildChips";
import { FamilyEventRow } from "./FamilyEventRow";
import type { FamilyEvent } from "./familyApi";
import { type DayMark, MonthView } from "./MonthView";
import { addMonths, lastDay, monthOf, monthTitle } from "./month";
import { NoChildren } from "./NoChildren";
import { eventTarget } from "./openEvent";
import { calendarSupported } from "./phoneCalendar";
import { useFamilyEvents } from "./useFamilyEvents";
import { useOpeners } from "./useOpeners";
import { useScheduleView } from "./useScheduleView";
import { HOME, isoOfDate, SCHEDULE_VIEW } from "./wording";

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

/** Each day of `month` from `today` on with events: how many, and whether all are cancelled. */
function marksOf(
  events: readonly FamilyEvent[],
  month: string,
  today: string,
): Map<string, DayMark> {
  const marks = new Map<string, DayMark>();
  for (const e of events) {
    // Days before the phone's today are not buttons: an event still dated on one (another zone's evening) gets no dot.
    if (monthOf(e.date) !== month || e.date < today) continue;
    const m = marks.get(e.date) ?? { n: 0, allCancelled: true };
    marks.set(e.date, { n: m.n + 1, allCancelled: m.allCancelled && e.cancelled !== null });
  }
  return marks;
}

/** A page of the server is 50 events: render that many cells at once, so a first page needs no second pass (a list cell is a day heading or a row). */
const FIRST_RENDER = 100;
/** › stops this many months after today's (spec US1 AS-5). */
const MONTHS_AHEAD = 12;
/** "Read every page": List narrowed to a child with nothing loaded yet keeps reading until one of theirs shows or the pages end. */
const ALL_PAGES = "9999-12-31";

const useStyles = makeStyles((t) => ({
  // The page colour on the list itself, so pulling past either end shows it (the frame, 027).
  list: { flex: 1, backgroundColor: t.color.background },
  content: {
    flexGrow: 1,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.lg,
  },
  head: { gap: t.space.lg, paddingBottom: t.space.md },
  modes: { flexDirection: "row" as const, gap: t.space.sm },
  day: { paddingTop: t.space.md, paddingBottom: t.space.sm },
  cell: { paddingBottom: t.space.sm },
  foot: { gap: t.space.md },
}));

/**
 * The Schedule tab (015 US2; 017 US1): the heading, a List / Month switch, child chips, then either every upcoming event under day
 * headings (more loading as you scroll) or a month grid with the chosen day's rows under it. One list serves both modes, so the
 * heading, switch, chips and grid stay mounted when a control changes them and focus stays on the control (017 plan D10). A row opens
 * the event page over this tab; Back returns to the same list instance with the same mode, month and day, and focus goes to the row.
 */
export function ScheduleScreen() {
  const styles = useStyles();
  const t = useTheme();
  const insets = useFrameInsets();
  const router = useRouter();
  const today = isoOfDate(new Date());
  const view = useScheduleView(today);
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
  const goneNotice = useGoneNotice();
  useFocusEffect(useCallback(() => () => setGoneNotice(null), []));

  // The children, for the chips and "No children yet" (017 plan D11): the Family list's own read.
  const kidsQuery = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren });
  useRefreshOnFocus(kidsQuery.refetch);
  const kids = kidsQuery.data?.children;
  const chips = kids !== undefined && kids.length >= 2;
  // A chosen child no longer in the list (or chips gone): All (spec Edge cases).
  const childId = chips && kids.some((k) => k.id === view.childId) ? view.childId : null;
  const { setChild } = view;
  // "Add these to my phone's calendar" in List needs every page first (US2 AS-1).
  const [gathering, setGathering] = useState(false);
  useEffect(() => {
    if (kids !== undefined && view.childId !== null && childId === null) setChild(null);
  }, [kids, view.childId, childId, setChild]);

  // Month needs a child: with none (the last one removed), the screen falls back to List's "No children yet" (spec US1 AS-9).
  const month = view.mode === "month" && !(kids !== undefined && kids.length === 0);
  const matches = useCallback(
    (e: FamilyEvent) => childId === null || e.children.some((c) => c.id === childId),
    [childId],
  );
  // Month reads pages until the shown month is whole; List narrowed to a child reads on until one of theirs is loaded (or the end).
  const {
    query,
    events: all,
    filling,
    incomplete,
  } = useFamilyEvents({
    fillThrough: month
      ? lastDay(view.month)
      : (loadedEvents) =>
          (gathering && !month) || (childId !== null && !loadedEvents.some(matches))
            ? ALL_PAGES
            : null,
  });
  const mine = useMemo(() => all.filter(matches), [all, matches]);
  // US2 AS-1: List's "these" is every upcoming, not cancelled event matching the chip; Month's, the shown month's from today on.
  const toAdd = useMemo(
    () =>
      mine.filter(
        (e) =>
          e.cancelled === null && (!month || (monthOf(e.date) === view.month && e.date >= today)),
      ),
    [mine, month, view.month, today],
  );
  const { refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = query;
  useRefreshOnFocus(refetch);
  const loaded = query.data !== undefined;

  // Month: the shown month's marks, and the chosen day (null = the first day from today with an event, once loaded).
  const marks = useMemo(() => marksOf(mine, view.month, today), [mine, view.month, today]);
  const firstDay = useMemo(
    () => [...marks.keys()].filter((d) => d >= today).sort()[0] ?? null,
    [marks, today],
  );
  const chosenDay = view.day ?? (incomplete ? null : firstDay);
  const dayRows = useMemo(
    () => (chosenDay === null ? [] : mine.filter((e) => e.date === chosenDay)),
    [mine, chosenDay],
  );
  const thisMonth = monthOf(today);
  const lastMonth = addMonths(thisMonth, MONTHS_AHEAD);
  const goMonth = (n: number) => {
    const next = addMonths(view.month, n);
    view.setMonth(next);
    announce(monthTitle(next));
  };

  const sections = useMemo<DaySection[]>(() => {
    if (!month) return byDay(mine);
    return chosenDay !== null && dayRows.length > 0 ? [{ date: chosenDay, data: dayRows }] : [];
  }, [month, mine, chosenDay, dayRows]);

  const onEndReached = useCallback(() => {
    if (!month && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [month, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const kidsLoading = kidsQuery.isPending && !kidsQuery.isError;
  const noKids = kids !== undefined && kids.length === 0;
  const hasKids = (kids !== undefined && kids.length > 0) || all.length > 0;
  const none = loaded && mine.length === 0 && !incomplete;
  const noneAtAll = loaded && all.length === 0;

  const listFooter = (
    <>
      {(!loaded && !query.isError) || isFetchingNextPage || (filling && !month) ? (
        <Placeholder rows={3} />
      ) : null}
      {none && kidsLoading ? <Placeholder rows={3} /> : null}
      {noneAtAll && !kidsLoading && kidsQuery.isError ? (
        <LoadError error={kidsQuery.error} onRetry={() => void kidsQuery.refetch()} />
      ) : null}
      {noneAtAll && noKids ? <NoChildren /> : null}
      {none && !kidsLoading && !noKids && !(noneAtAll && kidsQuery.isError) ? (
        <EmptyState
          testID="schedule-empty"
          title={HOME.nothingScheduled}
          body={SCHEDULE_EMPTY_BODY}
        />
      ) : null}
    </>
  );
  const monthFooter = (
    <>
      {(!loaded && !query.isError) || (filling && !isFetchNextPageError) ? (
        <Placeholder rows={3} />
      ) : null}
      {loaded && !incomplete && (chosenDay === null || marks.size === 0) ? (
        <View testID="schedule-month-empty">
          <Text tone="muted">{SCHEDULE_VIEW.nothingThisMonth}</Text>
        </View>
      ) : null}
      {loaded && !incomplete && chosenDay !== null && marks.size > 0 && dayRows.length === 0 ? (
        <View testID="schedule-month-empty">
          <Text tone="muted">{SCHEDULE_VIEW.nothingThisDay}</Text>
        </View>
      ) : null}
    </>
  );
  const footer = (
    <View style={styles.foot}>
      {isFetchNextPageError ? (
        <LoadError error={query.error} onRetry={() => void fetchNextPage()} />
      ) : null}
      {month ? monthFooter : listFooter}
    </View>
  );

  const rowId = (e: FamilyEvent) => (month ? `schedule-month-row-${e.id}` : `schedule-row-${e.id}`);

  return (
    <Screen testID="schedule" headerless fill>
      <SectionList<FamilyEvent, DaySection>
        ref={listRef}
        style={styles.list}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: t.space.lg + insets.contentBottom },
        ]}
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
            {hasKids ? (
              <View style={styles.modes}>
                <FilterButton
                  label={SCHEDULE_VIEW.list}
                  selected={!month}
                  onPress={() => view.setMode("list")}
                  testID="schedule-mode-list"
                />
                <FilterButton
                  label={SCHEDULE_VIEW.month}
                  selected={month}
                  onPress={() => view.setMode("month")}
                  testID="schedule-mode-month"
                />
              </View>
            ) : null}
            {chips ? <ChildChips kids={kids} chosen={childId} onChoose={setChild} /> : null}
            {/* US2: iOS 17+ only (ADR 0022); in Month only once the month is whole (spec US2 AS-2). */}
            {hasKids && loaded && calendarSupported() && (!month || !incomplete) ? (
              <AddToCalendar
                events={toAdd}
                complete={month ? !incomplete : !hasNextPage}
                failed={isFetchNextPageError}
                {...(month ? null : { onNeedAll: setGathering })}
              />
            ) : null}
            {month ? (
              <MonthView
                month={view.month}
                today={today}
                day={chosenDay}
                marks={marks}
                canPrev={view.month > thisMonth}
                canNext={view.month < lastMonth}
                onPrev={() => goMonth(-1)}
                onNext={() => goMonth(1)}
                onDay={view.setDay}
              />
            ) : null}
            {month &&
            chosenDay !== null &&
            (dayRows.length > 0 || (!incomplete && marks.size > 0)) ? (
              <Heading level="heading" testID="schedule-month-day-heading">
                {dayLabel(chosenDay)}
              </Heading>
            ) : null}
          </View>
        }
        renderSectionHeader={({ section }) =>
          month ? null : (
            <View style={styles.day}>
              <Heading level="heading" testID={`schedule-day-${section.date}`}>
                {dayLabel(section.date)}
              </Heading>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={styles.cell}>
            <FamilyEventRow
              ref={refFor(rowId(item))}
              event={item}
              showDay={false}
              onPress={() => {
                opened(rowId(item));
                router.push(eventTarget(item, "schedule", childId) as never);
              }}
              testID={rowId(item)}
            />
          </View>
        )}
        ListFooterComponent={footer}
      />
    </Screen>
  );
}
