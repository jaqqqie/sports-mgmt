import { dayLabel } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import {
  EmptyState,
  FilterButton,
  Heading,
  makeStyles,
  Placeholder,
  SwitchRow,
  Text,
  useFrameInsets,
  useTheme,
} from "@/ui";
import { EventRow } from "./EventRow";
import { seasonScheduleLost } from "./lostAccess";
import type { SeasonScheduleRow } from "./scheduleApi";
import { useListReturn } from "./scheduleNotice";
import { useSeasonSchedule } from "./useSeasonSchedule";
import { SCHEDULE_EMPTY_BODY, SEASON_PAGE, seasonCounts } from "./wording";

const ADMIN_TEAM = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.color.background },
  list: { flex: 1, backgroundColor: t.color.background },
  content: {
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.lg,
    gap: t.space.sm,
  },
  head: { gap: t.space.sm, paddingBottom: t.space.sm },
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

type Item = { id: string; day: string } | { id: string; row: SeasonScheduleRow };

/** Day headings between the rows, in the server's order (start, team name, id: never re-sorted here). */
function itemsOf(rows: readonly SeasonScheduleRow[]): Item[] {
  const out: Item[] = [];
  let last = "";
  for (const row of rows) {
    if (row.date !== last) {
      out.push({ id: `day-${row.date}`, day: row.date });
      last = row.date;
    }
    out.push({ id: row.id, row });
  }
  return out;
}

/**
 * The season's schedule (US2-2..4; FR-006, FR-017): every team's events by day, the server's counts for what is filtered, the
 * filters All divisions + each (then All N teams + each of that division) and Show past. The filters are screen state: they survive a
 * push to an event and the pop back. The next page is read when the list reaches its end. A row opens the event on its own team.
 * Focus: the title; back from an event, the row (the title after a Delete, announced "Deleted."). A 404 (no `schedules.read`) is lost
 * access: announced, then `back()`.
 */
export function SeasonSchedulePage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const styles = useStyles();
  const insets = useFrameInsets();
  const t = useTheme();
  const router = useRouter();
  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [past, setPast] = useState(false);
  const query = useSeasonSchedule(orgId, seasonId, { divisionId, teamId, past });
  const first = query.data?.pages[0];
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const remember = useListReturn(titleRef);
  const rows = useRef(new Map<string, RefObject<ComponentRef<typeof EventRow> | null>>());
  useFocusWhenReady(titleRef, first !== undefined);
  useRefreshOnFocus(query.refetch);

  const org = useRef<string | undefined>(undefined);
  if (first) org.current = first.org.name;
  const leaving = useRef(false);
  useEffect(() => {
    if (isApiError(query.error) && query.error.status === 404 && !leaving.current) {
      leaving.current = true;
      seasonScheduleLost(seasonId, org.current);
    }
  }, [query.error, seasonId]);

  const rowRef = (id: string) => {
    let r = rows.current.get(id);
    if (!r) {
      r = createRef<ComponentRef<typeof EventRow>>();
      rows.current.set(id, r);
    }
    return r;
  };

  const all = query.data?.pages.flatMap((p) => p.items) ?? [];
  const divisions = first?.divisions ?? [];
  const chosen = divisions.find((d) => d.id === divisionId);

  const header = first ? (
    <View style={styles.head}>
      <Heading ref={titleRef} testID="season-schedule-title">
        {SEASON_PAGE.title(first.season.name)}
      </Heading>
      <Text tone="muted" testID="season-schedule-counts">
        {seasonCounts(first.counts.toCome, first.counts.cancelledToCome)}
      </Text>
      <View style={styles.filters}>
        <FilterButton
          testID="season-schedule-division-all"
          label={SEASON_PAGE.allDivisions}
          selected={divisionId === null}
          onPress={() => {
            setDivisionId(null);
            setTeamId(null);
          }}
        />
        {divisions.map((d) => (
          <FilterButton
            key={d.id}
            testID={`season-schedule-division-${d.id}`}
            label={d.name}
            selected={divisionId === d.id}
            onPress={() => {
              setDivisionId(d.id);
              setTeamId(null);
            }}
          />
        ))}
      </View>
      {chosen ? (
        <View style={styles.filters}>
          <FilterButton
            testID="season-schedule-team-all"
            label={SEASON_PAGE.allTeams(chosen.teams.length)}
            selected={teamId === null}
            onPress={() => setTeamId(null)}
          />
          {chosen.teams.map((t) => (
            <FilterButton
              key={t.id}
              testID={`season-schedule-team-${t.id}`}
              label={t.name}
              selected={teamId === t.id}
              onPress={() => setTeamId(t.id)}
            />
          ))}
        </View>
      ) : null}
      <SwitchRow
        label={SEASON_PAGE.showPast}
        value={past}
        onValueChange={setPast}
        testID="season-schedule-past"
      />
    </View>
  ) : null;

  return (
    <View style={[styles.root, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ title: first ? SEASON_PAGE.title(first.season.name) : "" }} />
      <FlatList
        testID="season-schedule-list"
        data={itemsOf(all)}
        keyExtractor={(i) => i.id}
        initialNumToRender={40}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: t.space.lg + insets.contentBottom },
        ]}
        style={styles.list}
        contentInsetAdjustmentBehavior="never"
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          <View>
            {query.isError && !(isApiError(query.error) && query.error.status === 404) ? (
              <View testID="season-schedule-error">
                <LoadError error={query.error} onRetry={() => void query.refetch()} />
              </View>
            ) : null}
            {header}
          </View>
        }
        {...(first
          ? {
              ListEmptyComponent: (
                <EmptyState
                  testID="season-schedule-empty"
                  title={SEASON_PAGE.empty}
                  body={SCHEDULE_EMPTY_BODY}
                />
              ),
            }
          : query.isPending
            ? { ListEmptyComponent: <Placeholder /> }
            : null)}
        renderItem={({ item }) =>
          "day" in item ? (
            <Heading level="heading" testID={`season-schedule-day-${item.day}`}>
              {dayLabel(item.day)}
            </Heading>
          ) : (
            <EventRow
              ref={rowRef(item.row.id)}
              event={item.row}
              mode="season"
              teamName={item.row.team.name}
              testID={`season-schedule-row-${item.row.id}`}
              onPress={() => {
                remember(rowRef(item.row.id));
                router.push({
                  pathname: `${ADMIN_TEAM}/events/[eventId]`,
                  params: {
                    orgId,
                    seasonId,
                    divisionId: item.row.division.id,
                    teamId: item.row.team.id,
                    eventId: item.row.id,
                  },
                } as never);
              }}
            />
          )
        }
      />
    </View>
  );
}
