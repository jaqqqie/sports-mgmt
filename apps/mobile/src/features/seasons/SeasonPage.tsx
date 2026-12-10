import {
  compareDivisions,
  divisionSummary,
  seasonTeamsLine,
  statusLabel,
  teamCountLabel,
} from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { RegistrationCard } from "@/features/registration/RegistrationCard";
import { CARD as REGISTRATION } from "@/features/registration/wording";
import { SeasonScheduleCard } from "@/features/schedules/SeasonScheduleCard";
import {
  Button,
  Card,
  EmptyState,
  Heading,
  Placeholder,
  Row,
  Screen,
  StatusLabel,
  Text,
} from "@/ui";
import { SeasonActions } from "./SeasonActions";
import { useSeasonNotice } from "./seasonNotice";
import { seasonTone } from "./statusTone";
import { useSeason } from "./useSeasonQueries";
import { formatDateRange, PAGE, SPORT_LABELS } from "./wording";

/**
 * The season page (US1-4/5, FR-008, FR-009, SI-11): name heading, sport and dates, status as text, "Grades and
 * ages as of ...", then the divisions in FR-008 order and Add a division (hidden while archived; at the cap
 * replaced by the limit text). Rows open the division page (archived seasons too); the Divisions card starts with the team count line.
 * `useSeason` turns a 410 into "This season was deleted." and the org page. Focus: the name heading.
 * Edit/Archive/Restore/Delete live in `SeasonActions`. 009: the Registration card (when the caller may read registrations) sits
 * between the as-of line and the divisions, the Schedule card (011; hidden without schedule access) after it, and each division row adds "N registered"; closing the registration sheet focuses
 * the card's status (`useReturnFocus`, nothing remembered: focus is left alone on every other return).
 */
export function SeasonPage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const notice = useSeasonNotice(seasonId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, season.isSuccess);
  useRefreshOnFocus(season.refetch);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);

  const s = season.data;
  const divisions = s ? [...s.divisions].sort(compareDivisions) : [];
  const archived = s?.archived ?? null;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: s?.name ?? "Season" }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {season.isPending ? <Placeholder /> : null}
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
          {notice ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              testID="season-page-notice"
            >
              {notice}
            </Text>
          ) : null}
          <Text testID="season-meta">
            {`${SPORT_LABELS[s.sport]} · ${formatDateRange(s.startDate, s.endDate)}`}
          </Text>
          <StatusLabel
            testID="season-status"
            tone={seasonTone(s.status)}
            text={statusLabel(s.status, s.endDate)}
          />
          <Text tone="muted" testID="season-asof">
            {PAGE.asOf(s.ageAsOf)}
          </Text>
          {s.registration ? (
            <RegistrationCard
              orgId={orgId}
              season={s}
              registration={s.registration}
              rememberOpener={rememberOpener}
            />
          ) : null}
          <SeasonScheduleCard orgId={orgId} seasonId={seasonId} remember={rememberOpener} />
          <Card testID="season-divisions-card">
            <Heading level="heading">{PAGE.divisions}</Heading>
            {divisions.length > 0 ? (
              <Text tone="muted" testID="season-teams-line">
                {seasonTeamsLine(s.teamCount, divisions.length)}
              </Text>
            ) : null}
            {divisions.length === 0 ? (
              <EmptyState
                testID="season-divisions-empty"
                title={PAGE.noDivisions}
                body="Add a division to group teams by age."
              />
            ) : (
              divisions.map((d) => (
                <Row
                  key={d.id}
                  testID="season-division-row"
                  title={d.name}
                  subtitle={`${divisionSummary(d, s.ageAsOf)} · ${teamCountLabel(d.teamCount)}${
                    d.registeredCount === null
                      ? ""
                      : ` · ${REGISTRATION.divisionCount(d.registeredCount)}`
                  }`}
                  onPress={() =>
                    router.push({
                      pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]",
                      params: { orgId, seasonId, divisionId: d.id },
                    })
                  }
                />
              ))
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
