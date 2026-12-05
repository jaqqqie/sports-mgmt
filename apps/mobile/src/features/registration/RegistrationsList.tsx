import type { RegistrationRow } from "@sm/contracts";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Button, Heading, ListItem, makeStyles, Screen, Text } from "@/ui";
import { useSeasonRegistrations } from "./useRegistrationQueries";
import { LIST } from "./wording";

const SHOWN = 5;
const useStyles = makeStyles((t) => ({ group: { gap: t.space.sm } }));

type Group = { key: string; title: string; rows: readonly RegistrationRow[] };
type RowRef = RefObject<ComponentRef<typeof ListItem> | null>;

/**
 * Registrations by division (O2; US2-2, FR-013): "Needs a division" first when it has any, then every division of the season in
 * the season page's order (empty ones say so), each headed "<division> · N", newest first, the first 5 rows and "Show all N"
 * (which expands in place). A row opens the registration (and gets focus back on Back). Focus: the season name; after a
 * Remove the view is replaced here with `focusGroup` (a division id or "none"): that group's heading is focused and the
 * list refetched. A 404 is the permission gone: `useSeasonRegistrations` says so and goes to the org page.
 */
export function RegistrationsList({
  orgId,
  seasonId,
  focusGroup,
}: {
  orgId: string;
  seasonId: string;
  focusGroup: string;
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

  const groups: Group[] = data
    ? [
        ...(data.needsDivision.length > 0
          ? [
              {
                key: "none",
                title: LIST.needsDivision(data.needsDivision.length),
                rows: data.needsDivision,
              },
            ]
          : []),
        ...data.divisions.map((d) => ({
          key: d.division.id,
          title: LIST.group(d.division.name, d.rows.length),
          rows: d.rows,
        })),
      ]
    : [];

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Registrations" }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {data ? (
        <>
          <Heading ref={headingRef} testID="registrations-season-heading">
            {data.season.name}
          </Heading>
          <Text tone="muted" testID="registrations-total">
            {LIST.total(data.total)}
          </Text>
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
                  <Text tone="muted" testID="registrations-group-empty">
                    {LIST.empty}
                  </Text>
                ) : null}
                {visible.map((r) => {
                  const ref = rowRef(r.id);
                  return (
                    <ListItem
                      key={r.id}
                      ref={ref}
                      testID="registrations-row"
                      chevron={false}
                      title={LIST.rowTitle(
                        `${r.child.firstName} ${r.child.lastName}`,
                        r.grade,
                        r.outsideRange,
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
