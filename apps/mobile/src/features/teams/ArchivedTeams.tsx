import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useRef } from "react";
import type { View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Heading, Placeholder, Row, Screen } from "@/ui";
import { useDivision } from "./useDivision";
import { ARCHIVED_TEAMS } from "./wording";

type RowRef = RefObject<ComponentRef<typeof View> | null>;

/**
 * A division's archived teams (US2-5): name order, the team's name only on each row; a row opens the team page
 * (read-only: no Add a coach; Edit team leads to Restore team). Focus: the title, and back from a view focuses the row that opened it (research R7). A division that
 * is not in the season is `useDivision`'s: "This division was removed." and the season page.
 */
export function ArchivedTeams({
  orgId,
  seasonId,
  divisionId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
}) {
  const router = useRouter();
  const { query, division } = useDivision(orgId, seasonId, divisionId);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const rows = useRef(new Map<string, RowRef>());
  useFocusWhenReady(titleRef, division !== undefined);
  const remember = useReturnFocus(titleRef);
  useRefreshOnFocus(query.refetch);
  const rowRef = (id: string): RowRef => {
    let ref = rows.current.get(id);
    if (!ref) {
      ref = createRef();
      rows.current.set(id, ref);
    }
    return ref;
  };
  const items = (division?.teams ?? []).filter((t) => t.archived !== null);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: ARCHIVED_TEAMS.title }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {division ? (
        <>
          <Heading ref={titleRef} testID="archived-teams-title">
            {ARCHIVED_TEAMS.title}
          </Heading>
          {items.map((t) => (
            <Row
              key={t.id}
              ref={rowRef(t.id)}
              testID="archived-team-row"
              chevron={false}
              title={t.name}
              onPress={() => {
                remember(rowRef(t.id));
                router.push({
                  pathname:
                    "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]",
                  params: { orgId, seasonId, divisionId, teamId: t.id },
                });
              }}
            />
          ))}
        </>
      ) : null}
    </Screen>
  );
}
