import type { RegistrationRow } from "@sm/contracts";
import { divisionSummary } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import {
  type ComponentRef,
  createRef,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { adminApi } from "@/features/admin/adminApi";
import { AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import {
  useSeasonWaitlist,
  WaitlistSection,
  waitingCount,
} from "@/features/waitlist/WaitlistSection";
import { LINE } from "@/features/waitlist/wording";
import {
  type Button,
  FilterTile,
  Heading,
  makeStyles,
  Placeholder,
  Screen,
  Tappable,
  Text,
} from "@/ui";
import { PlaceSheet } from "./PlaceSheet";
import { SignUpRow } from "./SignUpRow";
import { useSeasonRegistrations } from "./useRegistrationQueries";
import { LIST, PLACE, windowLine } from "./wording";

const SHOWN = 5;
const useStyles = makeStyles((t) => ({
  title: { gap: t.space.xs },
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
  group: { gap: t.space.sm },
  groupHead: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "baseline" as const,
    justifyContent: "space-between" as const,
    columnGap: t.space.sm,
    paddingHorizontal: t.space.xs,
  },
  card: {
    borderRadius: t.radius.card,
    backgroundColor: t.color.surface,
    overflow: "hidden" as const,
  },
  empty: { padding: t.space.lg },
  showAll: {
    minHeight: t.size.minTapTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    borderTopWidth: t.size.hairline,
    borderTopColor: t.color.statusNeutral,
  },
}));

type Filter = "all" | "division" | "none";
type Group = {
  key: string;
  title: string;
  meta: string;
  rows: readonly RegistrationRow[];
  /** The rows still need a division. */
  needsDivision: boolean;
};
type OpenRef = RefObject<ComponentRef<typeof Tappable> | null>;
type PlaceRef = RefObject<ComponentRef<typeof Button> | null>;

/** The ref kept for `id`, made the first time it is asked for. */
function refOf<T>(map: Map<string, RefObject<T | null>>, id: string): RefObject<T | null> {
  let ref = map.get(id);
  if (!ref) {
    ref = createRef<T>();
    map.set(id, ref);
  }
  return ref;
}

/** Children with no team first, so "Show all" never hides one; otherwise as the API sends them (newest first). */
const waitingFirst = (rows: readonly RegistrationRow[]): RegistrationRow[] => [
  ...rows.filter((r) => r.team === null),
  ...rows.filter((r) => r.team !== null),
];

/**
 * Sign-ups by division (009, 010; the look of 039, H-3): whether sign-ups are open, three filters with counts (All, No division, No team;
 * the choice is screen state, kept across a push and pop), "Needs a division" first when it has any, then every division in the season
 * page's order (empty ones say so), the first 5 rows and "Show all N" (which expands in place). A row opens the registration (and gets
 * focus back on Back). "Place" opens the sheet that puts the child on a team; it shows only to an adult who may, never in an archived
 * season. Focus: the page's title; after a Remove the view is replaced here with `focusGroup` (a division id or "none"): that group's
 * heading is focused and the list refetched. A 404 is the permission gone: `useSeasonRegistrations` says so and goes to the org page.
 */
export function RegistrationsList({
  orgId,
  seasonId,
  focusGroup,
  initialFilter = "all",
  tab,
}: {
  orgId: string;
  seasonId: string;
  focusGroup: string;
  initialFilter?: "all" | "none";
  /** 038: as admin mode's Sign-ups tab: its top row, its search field, and the search results in place of the list (`clear` ends the search). */
  tab?: { top: ReactNode; search: ReactNode; results: ReactNode; clear: () => void };
}) {
  const styles = useStyles();
  const router = useRouter();
  const query = useSeasonRegistrations(orgId, seasonId);
  const data = query.data;
  // The window, the coaches and the caller's permissions: extras of this list, so their failures never navigate or hide it; they get their own Try again.
  const season = useQuery({
    queryKey: queryKeys.season(orgId, seasonId),
    queryFn: () => seasonsApi.season(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
  const org = useQuery({
    queryKey: queryKeys.org(orgId),
    queryFn: () => adminApi.org(orgId),
    enabled: orgId !== "",
    retry: retryTransient,
  });
  const waitlist = useSeasonWaitlist(orgId, seasonId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const focusTitle = useCallback(() => focusNode(headingRef.current), []);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);
  const rowRefs = useRef(new Map<string, OpenRef>()).current;
  const placeRefs = useRef(new Map<string, PlaceRef>()).current;
  const groupHeadings = useRef(
    new Map<string, RefObject<ComponentRef<typeof Text> | null>>(),
  ).current;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Screen state, so it survives a push to a registration and the pop back (this view stays mounted underneath).
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const openings = useRef(0);
  const [placing, setPlacing] = useState<{ row: RegistrationRow; opening: number } | null>(null);
  const [notSaved, setNotSaved] = useState<string | null>(null);
  const place = (row: RegistrationRow) => {
    openings.current += 1;
    setNotSaved(null);
    setPlacing({ row, opening: openings.current });
  };
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  useFocusWhenReady(headingRef, query.isSuccess);
  useRefreshOnFocus(query.refetch);
  useRefreshOnFocus(season.refetch);
  useRefreshOnFocus(org.refetch);

  const settled = query.isSuccess && !query.isFetching;
  // After Remove: focus the group the registration was in once the refetched list is shown, then drop the param.
  useEffect(() => {
    if (focusGroup === "" || !settled) return;
    focusNode(groupHeadings.get(focusGroup)?.current ?? headingRef.current);
    router.setParams({ focusGroup: undefined });
  }, [focusGroup, settled, router, groupHeadings]);
  // After the sheet: back on the child's Place, or their row once placed, or the title when the filter no longer shows them.
  useEffect(() => {
    if (focusAfter === null) return;
    setFocusAfter(null);
    focusNode(
      placeRefs.get(focusAfter)?.current ?? rowRefs.get(focusAfter)?.current ?? headingRef.current,
    );
  }, [focusAfter, placeRefs, rowRefs]);

  const live = season.data !== undefined && season.data.archived === null;
  const permissions = org.data?.permissions ?? [];
  const mayPlace = (needsDivision: boolean) =>
    live && permissions.includes(needsDivision ? "registrations.manage" : "rosters.manage");

  const groups: Group[] = [];
  if (data) {
    if (data.needsDivision.length > 0)
      groups.push({
        key: "none",
        title: LIST.needsDivision,
        meta: String(data.needsDivision.length),
        rows: data.needsDivision,
        needsDivision: true,
      });
    for (const d of filter === "division" ? [] : data.divisions) {
      const none = filter === "none";
      if (none && d.noTeamCount === 0) continue;
      groups.push({
        key: d.division.id,
        title: d.division.name,
        meta: none
          ? LIST.groupNoTeam(d.noTeamCount, d.rows.length)
          : LIST.groupMeta(divisionSummary(d.division, data.season.ageAsOf), d.rows.length),
        rows: none ? d.rows.filter((r) => r.team === null) : waitingFirst(d.rows),
        needsDivision: false,
      });
    }
  }
  const extraFailed = [season, org].filter((q) => q.isError && !q.data);
  const line = [
    tab ? null : data?.season.name,
    season.data?.registration ? windowLine(season.data.registration) : null,
    waitingCount(waitlist.data) > 0 ? LINE.waiting(waitingCount(waitlist.data)) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const tile = (value: Filter, label: string, count: number) => (
    <FilterTile
      testID={`registrations-filter-${value}`}
      label={label}
      count={count}
      attention={value !== "all"}
      selected={filter === value && !tab?.results}
      onPress={() => {
        tab?.clear();
        setFilter(value);
      }}
    />
  );

  return (
    <Screen scroll keyboardPersistTaps headerless={tab !== undefined}>
      <Stack.Screen options={{ title: LIST.title }} />
      {tab?.top}
      <View style={styles.title}>
        <Heading
          ref={headingRef}
          {...(tab ? { level: "display" as const } : null)}
          testID="registrations-heading"
        >
          {LIST.title}
        </Heading>
        {line ? (
          <Text tone="muted" testID="registrations-window">
            {line}
          </Text>
        ) : null}
      </View>
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {data && extraFailed[0] ? (
        <LoadError
          error={extraFailed[0].error}
          onRetry={() => {
            for (const q of extraFailed) void q.refetch();
          }}
        />
      ) : null}
      {notSaved ? (
        <AlertText message={PLACE.notSaved(notSaved)} testID="registrations-not-saved" />
      ) : null}
      {data ? (
        <View style={styles.filters}>
          {tile("all", LIST.filterAll, data.total)}
          {tile("division", LIST.filterDivision, data.needsDivision.length)}
          {tile("none", LIST.filterNone, data.noTeamTotal)}
        </View>
      ) : null}
      {tab?.search}
      {query.isPending ? <Placeholder /> : null}
      {tab?.results}
      {data && !tab?.results ? (
        <>
          {filter === "all" ? (
            <WaitlistSection
              orgId={orgId}
              seasonId={seasonId}
              query={waitlist}
              onGone={focusTitle}
            />
          ) : null}
          {filter !== "all" && groups.length === 0 ? (
            <Text tone="muted" testID="registrations-none-left">
              {filter === "none" ? LIST.noneLeft : LIST.allPlaced}
            </Text>
          ) : null}
          {groups.map((g) => {
            const all = expanded.has(g.key) || g.rows.length <= SHOWN;
            return (
              <View key={g.key} style={styles.group} testID={`registrations-group-${g.key}`}>
                <View style={styles.groupHead}>
                  <Heading
                    ref={refOf(groupHeadings, g.key)}
                    level="heading"
                    testID="registrations-group-heading"
                  >
                    {g.title}
                  </Heading>
                  <Text variant="caption" tone="muted" testID="registrations-group-meta">
                    {g.meta}
                  </Text>
                </View>
                <View style={styles.card}>
                  {g.rows.length === 0 ? (
                    <View style={styles.empty}>
                      <Text tone="muted" testID="registrations-group-empty">
                        {LIST.empty}
                      </Text>
                    </View>
                  ) : null}
                  {(all ? g.rows : g.rows.slice(0, SHOWN)).map((r, i) => {
                    const ref = refOf(rowRefs, r.id);
                    return (
                      <SignUpRow
                        key={r.id}
                        ref={ref}
                        placeRef={refOf(placeRefs, r.id)}
                        row={r}
                        first={i === 0}
                        needsDivision={g.needsDivision}
                        onOpen={() => {
                          rememberOpener(ref as RefObject<unknown>);
                          router.push({
                            pathname:
                              "/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]",
                            params: { orgId, seasonId, registrationId: r.id },
                          });
                        }}
                        onPlace={
                          r.team === null && mayPlace(g.needsDivision) ? () => place(r) : undefined
                        }
                      />
                    );
                  })}
                  {all ? null : (
                    <Tappable
                      label={LIST.showAll(g.rows.length)}
                      testID="registrations-show-all"
                      onPress={() => setExpanded(new Set([...expanded, g.key]))}
                    >
                      <View style={styles.showAll}>
                        <Text variant="label">{LIST.showAll(g.rows.length)}</Text>
                      </View>
                    </Tappable>
                  )}
                </View>
              </View>
            );
          })}
        </>
      ) : null}
      {placing ? (
        <PlaceSheet
          key={placing.opening}
          orgId={orgId}
          seasonId={seasonId}
          row={placing.row}
          season={season.data}
          onClose={() => {
            // A save that ends after its sheet was closed must not close one opened since.
            if (openings.current !== placing.opening) return;
            setPlacing(null);
            setFocusAfter(placing.row.id);
          }}
          onLateFailure={(name) => {
            setNotSaved(name);
            announce(PLACE.notSaved(name));
          }}
        />
      ) : null}
    </Screen>
  );
}
