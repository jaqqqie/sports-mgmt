import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Heading, Placeholder, Row, Screen } from "@/ui";
import { useArchivedSeasons } from "./useSeasonQueries";
import { ARCHIVED, CARD, formatDateRange, SPORT_LABELS } from "./wording";

/**
 * The archived seasons list (US3-4, SI-12): newest start first, then name ignoring case (the API orders them; this
 * keeps the order if the cache is stale). Each row opens the read-only season page. Focus: the title.
 */
export function ArchivedSeasons({ orgId }: { orgId: string }) {
  const router = useRouter();
  const archived = useArchivedSeasons(orgId);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(titleRef, archived.isSuccess);
  useRefreshOnFocus(archived.refetch);
  const items = [...(archived.data?.items ?? [])].sort(
    (a, b) =>
      (a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0) ||
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: ARCHIVED.title }} />
      {archived.isError ? (
        <LoadError error={archived.error} onRetry={() => void archived.refetch()} />
      ) : null}
      {archived.isPending ? <Placeholder /> : null}
      {archived.isSuccess ? (
        <>
          <Heading ref={titleRef} testID="archived-seasons-title">
            {ARCHIVED.title}
          </Heading>
          {items.map((s) => (
            <Row
              key={s.id}
              testID="archived-season-row"
              title={s.name}
              subtitle={[
                SPORT_LABELS[s.sport],
                formatDateRange(s.startDate, s.endDate),
                CARD.divisionCount(s.divisionCount),
              ].join(" · ")}
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
                  params: { orgId, seasonId: s.id },
                })
              }
            />
          ))}
        </>
      ) : null}
    </Screen>
  );
}
