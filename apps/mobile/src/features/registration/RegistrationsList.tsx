import type { RegistrationRow } from "@sm/contracts";
import { Stack, useRouter } from "expo-router";
import {
  type ComponentRef,
  createRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import {
  Button,
  EmptyState,
  FilterButton,
  Heading,
  makeStyles,
  Placeholder,
  Row,
  Screen,
  Text,
} from "@/ui";
import { useSeasonRegistrations } from "./useRegistrationQueries";
import { LIST } from "./wording";

const SHOWN = 5;
const useStyles = makeStyles((t) => ({
  group: { gap: t.space.sm },
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

type Group = {
  key: string;
  title: string;
  rows: readonly RegistrationRow[];
  /** The rows still need a division: no team part in their title. */
  needsDivision: boolean;
};
type RowRef = RefObject<ComponentRef<typeof Row> | null>;

/**
 * Registrations by division (O2; US2-2, FR-013): the heading line "38 registered · 9 have no team", the filters All and No team (010; the
 * choice is screen state, kept across a push and pop), "Needs a division" first when it has any, then every division of the season in
 * the season page's order (empty ones say so), each headed "<division> · N", newest first, the first 5 rows and "Show all N"
 * (which expands in place). A row opens the registration (and gets focus back on Back). Focus: the season name; after a
 * Remove the view is replaced here with `focusGroup` (a division id or "none"): that group's heading is focused and the
 * list refetched. A 404 is the permission gone: `useSeasonRegistrations` says so and goes to the org page.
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
  /** 038: as admin mode's Sign-ups tab: its own top row (season, search), and the search results in place of the list. */
  tab?: { top: ReactNode; results: ReactNode };
}) {
  const styles = useStyles();
  const router = useRouter();
  const query = useSeasonRegistrations(orgId, seasonId);
  const data = query.data;
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);
  const rows = useRef(new Map<string, RowRef>());
  const groupHeadings = useRef(new Map<string, RefObject<ComponentRef<typeof Text> | null>>());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Screen state, so it survives a push to a registration and the pop back (this view stays mounted underneath).
  const [filter, setFilter] = useState<"all" | "none">(initialFilter);
  useFocusWhenReady(headingRef, query.isSuccess);
  useRefreshOnFocus(query.refetch);

  const rowRef = (id: string): RowRef => {
    let ref = rows.current.get(id);
    if (!ref) {
      ref = createRef();
      rows.current.set(id, ref);
    }
    return ref;
  };
  const headingRefOf = (key: string) => {
    let ref = groupHeadings.current.get(key);
    if (!ref) {
      ref = createRef();
      groupHeadings.current.set(key, ref);
    }
    return ref;
  };

  // After Remove: focus the group the registration was in once the refetched list is shown, then drop the param.
  const settled = query.isSuccess && !query.isFetching;
  useEffect(() => {
    if (focusGroup === "" || !settled) return;
    focusNode(groupHeadings.current.get(focusGroup)?.current ?? headingRef.current);
    router.setParams({ focusGroup: undefined });
  }, [focusGroup, settled, router]);

  const noTeam = filter === "none";
  const groups: Group[] = data
    ? [
        ...(data.needsDivision.length > 0
          ? [
              {
                key: "none",
                title: LIST.needsDivision(data.needsDivision.length),
                rows: data.needsDivision,
                needsDivision: true,
              },
            ]
          : []),
        ...data.divisions.flatMap((d) => {
          if (!noTeam)
            return [
              {
                key: d.division.id,
                title: LIST.group(d.division.name, d.rows.length),
                rows: d.rows,
                needsDivision: false,
              },
            ];
          // Only the children on no team; a division where every child has a team is hidden.
          const waiting = d.rows.filter((r) => r.team === null);
          return d.noTeamCount === 0
            ? []
            : [
                {
                  key: d.division.id,
                  title: LIST.groupNoTeam(d.division.name, d.noTeamCount, d.rows.length),
                  rows: waiting,
                  needsDivision: false,
                },
              ];
        }),
      ]
    : [];

  return (
    <Screen scroll headerless={tab !== undefined}>
      <Stack.Screen options={{ title: "Registrations" }} />
      {tab?.top}
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {tab?.results}
      {data && !tab?.results ? (
        <>
          <Heading ref={headingRef} testID="registrations-season-heading">
            {data.season.name}
          </Heading>
          <Text tone="muted" testID="registrations-total">
            {LIST.total(data.total, data.noTeamTotal)}
          </Text>
          <View style={styles.filters}>
            <FilterButton
              testID="registrations-filter-all"
              label={LIST.filterAll(data.total)}
              selected={!noTeam}
              onPress={() => setFilter("all")}
            />
            <FilterButton
              testID="registrations-filter-none"
              label={LIST.filterNone(data.noTeamTotal)}
              selected={noTeam}
              onPress={() => setFilter("none")}
            />
          </View>
          {noTeam && groups.length === 0 ? (
            <Text tone="muted" testID="registrations-none-left">
              {LIST.noneLeft}
            </Text>
          ) : null}
          {groups.map((g) => {
            const all = expanded.has(g.key);
            const visible = all ? g.rows : g.rows.slice(0, SHOWN);
            return (
              <View key={g.key} style={styles.group}>
                <Heading
                  ref={headingRefOf(g.key)}
                  level="heading"
                  testID="registrations-group-heading"
                >
                  {g.title}
                </Heading>
                {g.rows.length === 0 ? (
                  <EmptyState
                    testID="registrations-group-empty"
                    title={LIST.empty}
                    body="Families who sign up show up here."
                  />
                ) : null}
                {visible.map((r) => {
                  const ref = rowRef(r.id);
                  return (
                    <Row
                      key={r.id}
                      ref={ref}
                      testID="registrations-row"
                      chevron={false}
                      title={LIST.rowTitle(
                        `${r.child.firstName} ${r.child.lastName}`,
                        r.grade,
                        r.outsideRange,
                        g.needsDivision ? undefined : (r.team?.name ?? null),
                      )}
                      subtitle={LIST.rowSubtitle(r.guardianNames, r.registeredAt)}
                      onPress={() => {
                        rememberOpener(ref as RefObject<unknown>);
                        router.push({
                          pathname:
                            "/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]",
                          params: { orgId, seasonId, registrationId: r.id },
                        });
                      }}
                    />
                  );
                })}
                {!all && g.rows.length > SHOWN ? (
                  <Button
                    variant="secondary"
                    label={LIST.showAll(g.rows.length)}
                    testID="registrations-show-all"
                    onPress={() => setExpanded(new Set([...expanded, g.key]))}
                  />
                ) : null}
              </View>
            );
          })}
        </>
      ) : null}
    </Screen>
  );
}
