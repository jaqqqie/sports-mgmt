import type { CoachTeamDetail } from "@sm/contracts";
import { divisionSummary, formatDateRange } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter, useScrollToTop } from "expo-router";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { type ScrollView, View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useSession } from "@/auth/session";
import { refreshEmergency } from "@/emergency/refresh";
import { ActionError, isNotFound, LoadError } from "@/features/common/errors";
import { EMERGENCY } from "@/features/emergency/wording";
import { useOpenAtSection } from "@/features/manage/section";
import { CoachRosterCard } from "@/features/rosters/CoachRosterCard";
import { ScheduleCard } from "@/features/schedules/ScheduleCard";
import { Button, Card, ConfirmDialog, Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";
import { coachApi } from "./coachApi";
import { postTeamsNotice } from "./teamsNotice";
import { useCoachCache, useMyTeam } from "./useMyTeams";
import { COACH_TEAM, seasonStatusText } from "./wording";

const TEAMS_ROOT = "/(tabs)/teams";

const useStyles = makeStyles((t) => ({
  banner: {
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.danger,
    backgroundColor: t.color.surface,
    padding: t.space.md,
  },
}));

/**
 * The coach's read-only team page (US3-3..5, FR-009, FR-018): the division, the season, the team's staff with the caller
 * marked "(you)", the admins by name only, the Schedule card (011), the Roster card (010) and Step down from this team. Focus: the heading.
 * A 404 (an admin removed them, the team ended or was archived) reads the Teams list to pick the message, posts it to the
 * Teams root and goes there with `dismissTo` (spec Navigation).
 */
export function CoachTeamPage({
  teamId,
  section,
}: {
  teamId: string;
  /** 020 FR-007: opened at the Roster card (a team card's Roster on My teams): scrolled there, focus on its heading. */
  section?: "roster" | undefined;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useCoachCache();
  const team = useMyTeam(teamId);
  const session = useSession();
  const adultId = session.status === "signedIn" ? session.session.user.id : null;
  const detail = team.data;
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const leaving = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const atRoster = section === "roster" && detail?.roster != null;
  useFocusWhenReady(headingRef, detail !== undefined && !atRoster);
  const roster = useOpenAtSection(scrollRef, atRoster);
  useScrollToTop(scrollRef);
  // 011: after Add practice or an event the Schedule card's heading (or the row) takes focus back; else the page heading.
  const remember = useReturnFocus(headingRef);

  const leave = useCallback(
    (message: string) => {
      leaving.current = true;
      postTeamsNotice(message);
      announce(message);
      router.dismissTo(TEAMS_ROOT);
    },
    [router],
  );

  /** The team is no longer theirs: the Teams list says whether anything is left of their place in this org. */
  const gone = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    const last = queryClient.getQueryData<CoachTeamDetail>(queryKeys.myTeam(teamId));
    let message: string = COACH_TEAM.gone;
    if (last) {
      try {
        const teams = await queryClient.fetchQuery({
          queryKey: queryKeys.myTeams,
          queryFn: coachApi.teams,
          staleTime: 0,
        });
        const org = teams.orgs.find((o) => o.org.id === last.org.id);
        const stillIn = org?.seasons.some((s) => s.teams.length > 0) ?? false;
        const mine = last.staff.find((s) => s.isMe);
        if (!stillIn && mine) message = COACH_TEAM.goneLast(mine.role.label, last.team.name);
      } catch {
        // The Teams list is refetched when the root regains focus; the generic line is true either way.
      }
    }
    leave(message);
  }, [queryClient, teamId, leave]);

  useEffect(() => {
    if (team.isError && isNotFound(team.error)) void gone();
  }, [team.isError, team.error, gone]);

  const stepDown = useMutation({
    mutationFn: () => {
      if (!detail) throw new Error("no team to step down from");
      return coachApi.stepDown(teamId, {
        assignmentId: detail.me.assignmentId,
        expectedVersion: detail.me.version,
      });
    },
    onSuccess: (teams) => {
      const name = detail?.team.name ?? "";
      leaving.current = true; // dropping the team from the cache must not read as "removed"
      cache.steppedDown(teamId, teams);
      // 048: the team's players leave the saved emergency details now, not at the next 15-minute refresh.
      if (adultId) void refreshEmergency(adultId, { force: true }).catch(() => {});
      leave(COACH_TEAM.steppedDown(name));
    },
    onError: (error) => {
      if (isNotFound(error)) void gone();
      else if (isApiError(error, "edit_conflict")) {
        setConflicted(true);
        void cache.refetch(teamId);
      }
    },
  });

  // One card per role, in order of each role's first entry, titled by the role's own plural label (SC-005).
  const groups: { id: string; pluralLabel: string; rows: CoachTeamDetail["staff"] }[] = [];
  for (const s of detail?.staff ?? []) {
    const g = groups.find((x) => x.id === s.role.key);
    if (g) g.rows.push(s);
    else groups.push({ id: s.role.key, pluralLabel: s.role.pluralLabel, rows: [s] });
  }

  const raw = stepDown.error;
  const actionError = isApiError(raw, "edit_conflict") || isNotFound(raw) ? null : raw;

  return (
    <Screen scroll scrollRef={scrollRef}>
      <Stack.Screen options={{ title: detail?.team.name ?? "" }} />
      {team.isError && !isNotFound(team.error) ? (
        <LoadError error={team.error} onRetry={() => void team.refetch()} />
      ) : null}
      {team.isPending ? <Placeholder /> : null}
      {/* Also when the team can't be loaded: the saved emergency details work without signal. */}
      {detail || (team.isError && !isNotFound(team.error)) ? (
        <Button
          label={EMERGENCY.title}
          variant="secondary"
          testID="coach-team-emergency"
          onPress={() => router.push({ pathname: "/emergency", params: { teamId } })}
        />
      ) : null}
      {detail ? (
        <>
          <Heading ref={headingRef} testID="coach-team-heading">
            {detail.team.name}
          </Heading>
          <Text testID="coach-team-division">
            {`${detail.division.name} · ${divisionSummary(detail.division, detail.season.ageAsOf)}`}
          </Text>
          <Text testID="coach-team-season">
            {`${detail.season.name} · ${formatDateRange(detail.season.startDate, detail.season.endDate)} · ${seasonStatusText(detail.season.status)}`}
          </Text>
          {conflicted ? (
            <View
              testID="coach-team-banner"
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.banner}
            >
              <Text tone="danger">{COACH_TEAM.changed}</Text>
            </View>
          ) : null}
          {groups.map((g) => (
            <Card key={g.id} testID="coach-team-staff-card">
              <Heading level="heading">{COACH_TEAM.coaches(g.pluralLabel)}</Heading>
              {g.rows.map((s) => (
                <Text key={`${s.name}|${s.position?.label ?? ""}`} testID="coach-team-staff-row">
                  {`${s.name}${s.isMe ? ` ${COACH_TEAM.you}` : ""} · ${s.position?.label ?? s.role.label}`}
                </Text>
              ))}
            </Card>
          ))}
          <Card testID="coach-team-admins-card">
            <Heading level="heading">{COACH_TEAM.admins}</Heading>
            {detail.admins.map((a) => (
              <Text key={a.name} testID="coach-team-admin-row">
                {a.name}
              </Text>
            ))}
          </Card>
          <ScheduleCard scope={{ kind: "teams", teamId }} remember={remember} />
          <View onLayout={roster.onLayout}>
            <CoachRosterCard
              roster={detail.roster}
              orgName={detail.org.name}
              headingRef={roster.headingRef}
            />
          </View>
          <ActionError
            error={actionError}
            testID="coach-team-error"
            onRetry={() => stepDown.mutate()}
          />
          <Button
            label={COACH_TEAM.stepDown}
            variant="secondary"
            testID="coach-team-step-down"
            loading={stepDown.isPending}
            onPress={() => {
              setConflicted(false);
              stepDown.reset();
              setConfirming(true);
            }}
          />
          <ConfirmDialog
            visible={confirming}
            title={COACH_TEAM.stepDownTitle(detail.team.name)}
            message={COACH_TEAM.stepDownMessage(detail.org.name)}
            confirmLabel={COACH_TEAM.stepDownConfirm}
            cancelLabel="Cancel"
            destructive
            testIDPrefix="coach-team-step-down"
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false);
              stepDown.mutate();
            }}
          />
        </>
      ) : null}
    </Screen>
  );
}
