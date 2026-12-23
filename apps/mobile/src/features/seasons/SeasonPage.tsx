import {
  compareDivisions,
  divisionSummary,
  seasonTeamsLine,
  statusLabel,
  teamCountLabel,
} from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { ScrollView } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { adminApi } from "@/features/admin/adminApi";
import { LoadError } from "@/features/common/errors";
import { FeesCardSlot } from "@/features/fees/FeesCard";
import { QuestionsRow } from "@/features/registration/QuestionsScreen";
import { RegistrationCard } from "@/features/registration/RegistrationCard";
import { CARD as REGISTRATION } from "@/features/registration/wording";
import { SeasonScheduleCard } from "@/features/schedules/SeasonScheduleCard";
import { placesLine, SETTINGS } from "@/features/waitlist/wording";
import { WaiverRows } from "@/features/waivers/WaiverRows";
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
 * between the as-of line and the divisions, the Fees card (013; shown with `fees.read` in the org's permissions) right after it, the Schedule card (011; hidden without schedule access) after that, the Questions row (047; `registrations.manage`) and the waiver rows (049) with the Registration card, and each division row adds "N registered"; closing the registration sheet focuses
 * the card's status (`useReturnFocus`, nothing remembered: focus is left alone on every other return).
 */
export function SeasonPage({
  orgId,
  seasonId,
  focus = "",
}: {
  orgId: string;
  seasonId: string;
  /** `fees` (013, a `stripe_return` link): scroll to the Fees card and focus its heading, then the param is cleared. */
  focus?: string;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const season = useSeason(orgId, seasonId);
  // 013: the Fees card needs the org's permissions. Started with the season read (not after it) but not subscribed to: the card's own
  // component reads it, so its arrival never re-renders this page (which would refetch a season just removed after a 410).
  useEffect(() => {
    if (orgId !== "")
      void queryClient.prefetchQuery({
        queryKey: queryKeys.org(orgId),
        queryFn: () => adminApi.org(orgId),
      });
  }, [queryClient, orgId]);
  const notice = useSeasonNotice(seasonId);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  // Opened on the Fees card: the card takes the focus, so the name heading must not (it would at the next render, after the param is cleared).
  const [openedOnFees] = useState(focus === "fees");
  useFocusWhenReady(headingRef, season.isSuccess && !openedOnFees);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const scrollToCard = useCallback(
    (y: number) => scrollRef.current?.scrollTo?.({ y, animated: false }),
    [],
  );
  const feesFocused = useCallback(() => router.setParams({ focus: "" }), [router]);
  useRefreshOnFocus(season.refetch);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);

  const s = season.data;
  const divisions = s ? [...s.divisions].sort(compareDivisions) : [];
  const archived = s?.archived ?? null;
  return (
    <Screen scroll scrollRef={scrollRef}>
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
          <QuestionsRow orgId={orgId} seasonId={seasonId} />
          {s.waitlist && s.can.edit ? (
            <Row
              title={SETTINGS.title}
              subtitle={SETTINGS.rowDetail}
              testID="season-waitlist"
              onPress={() =>
                router.push({
                  pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/waitlist",
                  params: { orgId, seasonId },
                })
              }
            />
          ) : null}
          <WaiverRows orgId={orgId} seasonId={seasonId} />
          <FeesCardSlot
            orgId={orgId}
            seasonId={seasonId}
            rememberOpener={rememberOpener}
            focus={focus === "fees"}
            onFocused={feesFocused}
            scrollToCard={scrollToCard}
          />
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
                  subtitle={[
                    divisionSummary(d, s.ageAsOf),
                    teamCountLabel(d.teamCount),
                    // 050: places taken say more than the number registered.
                    placesLine(d) ??
                      (d.registeredCount === null
                        ? null
                        : REGISTRATION.divisionCount(d.registeredCount)),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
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
