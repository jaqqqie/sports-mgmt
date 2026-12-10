import { useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Button, Card, EmptyState, Heading, Placeholder, Text } from "@/ui";
import { useScheduleSummary } from "./useSeasonSchedule";
import { SCHEDULE_EMPTY_BODY, SEASON_CARD, seasonCounts } from "./wording";

/**
 * The Schedule card on the season page (US2-1; FR-006, FR-017): "<n> events to come · <m> cancelled" as the server counted them, or
 * "Nothing on the schedule yet", and See schedule. Hidden when the summary answers 404: a registrar or treasurer who may open the
 * season has no schedule access (spec Edge Cases). The page remembers the button, so Back from the schedule focuses it.
 */
export function SeasonScheduleCard({
  orgId,
  seasonId,
  remember,
}: {
  orgId: string;
  seasonId: string;
  remember: (opener: RefObject<unknown>) => void;
}) {
  const router = useRouter();
  const query = useScheduleSummary(orgId, seasonId);
  useRefreshOnFocus(query.refetch);
  const open = useRef<ComponentRef<typeof Button>>(null);
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return null;
    if (!query.data) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  if (!data) {
    if (!query.isPending) return null;
    return (
      <Card testID="season-schedule-card">
        <Heading level="heading" testID="season-schedule-card-heading">
          {SEASON_CARD.heading}
        </Heading>
        <Placeholder kind="card" />
      </Card>
    );
  }
  return (
    <Card testID="season-schedule-card">
      <Heading level="heading" testID="season-schedule-card-heading">
        {SEASON_CARD.heading}
      </Heading>
      {data.toCome === 0 && data.cancelledToCome === 0 ? (
        <EmptyState
          testID="season-schedule-card-empty"
          title={SEASON_CARD.empty}
          body={SCHEDULE_EMPTY_BODY}
        />
      ) : (
        <Text tone="muted" testID="season-schedule-card-counts">
          {seasonCounts(data.toCome, data.cancelledToCome)}
        </Text>
      )}
      <Button
        ref={open}
        variant="secondary"
        label={SEASON_CARD.open}
        testID="season-schedule-card-open"
        onPress={() => {
          remember(open);
          router.push({
            pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule",
            params: { orgId, seasonId },
          });
        }}
      />
    </Card>
  );
}
