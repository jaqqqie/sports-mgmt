import { compareDivisions, divisionSummary, statusLabel } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { Button, Card, Heading, ListItem, Screen, Text } from "@/ui";
import { SeasonActions } from "./SeasonActions";
import { useSeason } from "./useSeasonQueries";
import { formatDateRange, PAGE, SPORT_LABELS } from "./wording";

/**
 * The season page (US1-4/5, FR-008, FR-009, SI-11): name heading, sport and dates, status as text, "Grades and
 * ages as of ...", then the divisions in FR-008 order and Add a division (hidden while archived; at the cap
 * replaced by the limit text). Rows open the division form, except on an archived season (read-only).
 * `useSeason` turns a 410 into "This season was deleted." and the org page. Focus: the name heading.
 * Edit/Archive/Restore/Delete live in `SeasonActions`.
 */
export function SeasonPage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, season.isSuccess);
  useRefreshOnFocus(season.refetch);

  const s = season.data;
  const divisions = s ? [...s.divisions].sort(compareDivisions) : [];
  const archived = s?.archived ?? null;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: s?.name ?? "Season" }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {s ? (
        <>
          <Heading ref={headingRef} testID="season-name-heading">
            {s.name}
          </Heading>
          {archived ? (
            <Card testID="season-archived-banner">
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite">
                {PAGE.archivedOn(archived.at)}
              </Text>
            </Card>
          ) : null}
          <Text testID="season-meta">
            {`${SPORT_LABELS[s.sport]} · ${formatDateRange(s.startDate, s.endDate)}`}
          </Text>
          <Text variant="label" tone="muted" testID="season-status">
            {statusLabel(s.status, s.endDate)}
          </Text>
          <Text tone="muted" testID="season-asof">
            {PAGE.asOf(s.ageAsOf)}
          </Text>
          <Card testID="season-divisions-card">
            <Heading level="heading">{PAGE.divisions}</Heading>
            {divisions.length === 0 ? (
              <Text tone="muted" testID="season-divisions-empty">
                {PAGE.noDivisions}
              </Text>
            ) : (
              <>
                {divisions.map((d) => {
                  const row = {
                    testID: "season-division-row",
                    title: d.name,
                    subtitle: divisionSummary(d, s.ageAsOf),
                  };
                  return archived ? (
                    <ListItem key={d.id} {...row} />
                  ) : (
                    <ListItem
                      key={d.id}
                      {...row}
                      onPress={() =>
                        router.push({
                          pathname:
                            "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]",
                          params: { orgId, seasonId, divisionId: d.id },
                        })
                      }
                    />
                  );
                })}
              </>
            )}
            {archived ? null : s.can.addDivision ? (
              <Button
                label={PAGE.addDivision}
                testID="season-add-division"
                onPress={() =>
                  router.push({
                    pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/new",
                    params: { orgId, seasonId },
                  })
                }
              />
            ) : (
              <Text tone="muted" testID="season-division-limit">
                {PAGE.divisionLimit}
              </Text>
            )}
          </Card>
          <SeasonActions orgId={orgId} season={s} />
        </>
      ) : null}
    </Screen>
  );
}
