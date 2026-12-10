import type { EditConflict } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, LoadError } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeason, useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { PAGE } from "@/features/seasons/wording";
import { Button, Heading, Placeholder, Screen, Text } from "@/ui";
import { findTeam, useTeamGone, useTeamVanished } from "./teamLookup";
import { teamsApi } from "./teamsApi";
import { TEAM_VIEW } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

const ACTION_ERRORS = { season_archived: PAGE.seasonArchived } as const;

/**
 * The read-only team (US2-5, SI-8): the name as the heading, "<division> · Archived <date>" or just the division.
 * An archived team in an open season offers Restore team (version-checked; `back()` to the Archived teams list);
 * in an archived season nothing edits (restore the season first). Focus: the heading. Shows the season as it is
 * now, so after `409 edit_conflict` it shows what is saved with the banner.
 */
export function TeamView({
  orgId,
  seasonId,
  divisionId,
  teamId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
}) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  const leaving = useRef(false);
  const goneTeam = useTeamGone(orgId, seasonId, divisionId, undefined, leaving);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const s = season.data;
  const team = s ? findTeam(s, teamId) : undefined;
  const division = s?.divisions.find((d) => d.id === team?.divisionId);
  useFocusWhenReady(headingRef, team !== undefined);
  useTeamVanished({
    loaded: s !== undefined,
    present: team !== undefined,
    divisionStillThere: s?.divisions.some((d) => d.id === divisionId) ?? true,
    orgId,
    seasonId,
    divisionId,
    leaving,
  });

  const restore = useMutation({
    mutationFn: () => {
      if (!team) throw new Error("no team to restore");
      return teamsApi.restore(orgId, seasonId, team.id, team.version);
    },
    onSuccess: async (updated) => {
      await cache.changed(updated);
      router.back();
    },
    onError: (error) => {
      if (isApiError(error, "gone")) void goneTeam();
      else if (isApiError(error, "edit_conflict") && error.editConflict) {
        setConflict({
          changedBy: error.editConflict.changedBy,
          changedAt: error.editConflict.changedAt,
        });
        cache.conflicted(error.editConflict);
      } else onFailure(error);
    },
  });

  const raw = restore.error;
  const actionError = isApiError(raw, "edit_conflict") || isApiError(raw, "gone") ? null : raw;
  const line = team?.archived
    ? TEAM_VIEW.archivedLine(division?.name ?? "", team.archived.at)
    : TEAM_VIEW.activeLine(division?.name ?? "");

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: team?.name ?? "" }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {season.isPending ? <Placeholder /> : null}
      {team ? (
        <>
          <Heading ref={headingRef} testID="team-view-heading">
            {team.name}
          </Heading>
          <Text testID="team-view-line">{line}</Text>
          {conflict ? <ConflictBanner testID="team-conflict" conflict={conflict} /> : null}
          <ActionError
            error={actionError}
            testID="team-view-error"
            byCode={ACTION_ERRORS}
            onRetry={() => restore.mutate()}
          />
          {team.can.restore ? (
            <Button
              label={TEAM_VIEW.restore}
              testID="team-restore"
              loading={restore.isPending}
              onPress={() => {
                setConflict(null);
                restore.mutate();
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
