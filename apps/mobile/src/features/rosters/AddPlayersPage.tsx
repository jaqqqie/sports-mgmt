import type { EditConflict } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, LoadError } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { postTeamNotice } from "@/features/staff/teamNotice";
import {
  Button,
  CheckboxRow,
  EmptyState,
  FilterButton,
  Heading,
  makeStyles,
  Screen,
  Text,
} from "@/ui";
import { lostRosterAccess } from "./lostAccess";
import { rosterApi } from "./rosterApi";
import {
  refreshAfterRosterWrite,
  unknownConflict,
  useDivisionRoster,
  useRosterCache,
} from "./useDivisionRoster";
import { ADD, fullName } from "./wording";

const useStyles = makeStyles((t) => ({
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
  start: { alignSelf: "flex-start" as const },
}));

type Filter = "none" | "other";

/**
 * Add players (US1-2..4, US1-6, FR-001..FR-003; full screen over the team page): the division's active registrations under
 * "No team · N" (selected first) and "On another team · N" (N from the roster's counts, which are the API's), each a checkbox
 * with name, grade, age, date registered and, under the second filter, the team it is on. Nothing is saved until the button
 * (all or nothing, each row with its version). The announcement is built from the answer's `result`, never the ticks; then `back()`
 * to the team page. Cancel and the system back discard the ticks without asking. Ticks survive switching the filter and a
 * refresh after a conflict (kept on rows still offered). A 404 is lost access: announced, then `back()`.
 * Focus: the title.
 */
export function AddPlayersPage({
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
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useRosterCache(orgId, seasonId);
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const query = useDivisionRoster(orgId, seasonId, divisionId);
  const roster = query.data;
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const [filter, setFilter] = useState<Filter>("none");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  useFocusWhenReady(titleRef, roster !== undefined);

  const lost = isApiError(query.error) && query.error.status === 404;
  const lostHandled = useRef(false);
  const leaving = useRef(false);
  const lose = () => {
    if (lostHandled.current) return;
    lostHandled.current = true;
    void lostRosterAccess(queryClient, orgId, teamId);
  };
  useEffect(() => {
    if (lost) lose();
  });

  const team = roster?.teams.find((t) => t.id === teamId);
  const offered = (roster?.players ?? []).filter((p) => p.teamId !== teamId);
  const none = offered.filter((p) => p.teamId === null);
  const other = offered.filter((p) => p.teamId !== null);
  const otherCount = (roster?.teams ?? [])
    .filter((t) => t.id !== teamId)
    .reduce((n, t) => n + t.playerCount, 0);
  const shown = filter === "none" ? none : other;
  const picks = offered.filter((p) => ticked.has(p.registrationId));
  const addCount = picks.filter((p) => p.teamId === null).length;
  const moveCount = picks.length - addCount;
  const teamName = team?.name ?? "";

  const save = useMutation({
    mutationFn: () =>
      rosterApi.addPlayers(orgId, seasonId, teamId, {
        items: picks.map((p) => ({ registrationId: p.registrationId, expectedVersion: p.version })),
      }),
    onMutate: () => setConflict(null),
    onSuccess: async ({ result, ...fresh }) => {
      cache.set(divisionId, fresh);
      void refreshAfterRosterWrite(
        queryClient,
        orgId,
        seasonId,
        picks.map((p) => p.registrationId),
      );
      const said = ADD.saved(result, teamName);
      if (said) announce(said);
      router.back();
    },
    onError: async (error) => {
      if (isApiError(error, "edit_conflict")) {
        setConflict(error.conflict ?? unknownConflict());
      } else if (isApiError(error) && error.status === 404) {
        lose();
        return;
      } else if (
        !isApiError(error, "team_archived") &&
        !isApiError(error, "season_archived") &&
        !isApiError(error, "gone")
      ) {
        onFailure(error);
        return;
      }
      // What is saved now: the list refreshes and the ticks stay on rows that are still offered.
      const fresh = await query.refetch();
      const teamGone = isApiError(error, "gone") && error.fields?.teamId !== undefined;
      const archivedNow =
        isApiError(error, "team_archived") || isApiError(error, "season_archived");
      if (teamGone || archivedNow) {
        const now = fresh.data;
        const t = now?.teams.find((x) => x.id === teamId);
        // Roster can't be managed any more (or the team is gone): leave to the team page, which shows the read-only Roster card
        // (or, for a deleted team, its own "This team was removed." and the division page).
        if (teamGone || !now || !t || t.archived || !now.can.manage) {
          if (!leaving.current) {
            leaving.current = true;
            void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) });
            if (!teamGone) {
              const said = ADD.archived(t?.name || teamName);
              postTeamNotice(teamId, said);
              announce(said);
            }
            router.back();
          }
          return;
        }
      }
      const still = new Set(
        (fresh.data?.players ?? []).filter((p) => p.teamId !== teamId).map((p) => p.registrationId),
      );
      setTicked((prev) => new Set([...prev].filter((id) => still.has(id))));
    },
  });

  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const teamNames = new Map((roster?.teams ?? []).map((t) => [t.id, t.name]));
  const showError =
    save.error &&
    !isApiError(save.error, "edit_conflict") &&
    !isApiError(save.error, "gone") &&
    !isApiError(save.error, "team_archived") &&
    !isApiError(save.error, "season_archived")
      ? save.error
      : null;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Add players", headerBackVisible: false }} />
      {query.isError && !lost ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {roster ? (
        <>
          <View style={styles.start}>
            <Button
              variant="secondary"
              label={ADD.cancel}
              testID="add-players-cancel"
              onPress={() => router.back()}
            />
          </View>
          <Heading ref={titleRef} testID="add-players-title">
            {ADD.title(teamName)}
          </Heading>
          {conflict ? <ConflictBanner testID="add-players-conflict" conflict={conflict} /> : null}
          <View style={styles.filters}>
            <FilterButton
              testID="add-players-filter-none"
              label={ADD.filterNone(roster.noTeamCount)}
              selected={filter === "none"}
              onPress={() => setFilter("none")}
            />
            <FilterButton
              testID="add-players-filter-other"
              label={ADD.filterOther(otherCount)}
              selected={filter === "other"}
              onPress={() => setFilter("other")}
            />
          </View>
          {shown.length === 0 ? (
            <EmptyState
              testID="add-players-empty"
              title={filter === "none" ? ADD.emptyNone(roster.division.name) : ADD.emptyOther}
            />
          ) : (
            shown.map((p) => (
              <CheckboxRow
                key={p.registrationId}
                testID={`add-players-row-${p.registrationId}`}
                label={fullName(p.child)}
                stacked
                description={ADD.rowSecond(
                  p,
                  filter === "other" && p.teamId ? (teamNames.get(p.teamId) ?? null) : null,
                )}
                checked={ticked.has(p.registrationId)}
                onChange={(on) => toggle(p.registrationId, on)}
              />
            ))
          )}
          {roster.needsDivisionCount > 0 ? (
            <Text tone="muted" testID="add-players-needs-division">
              {ADD.needsDivision(roster.needsDivisionCount, roster.season.name)}
            </Text>
          ) : null}
          <ActionError error={showError} testID="add-players-error" />
          <Button
            label={ADD.submit(addCount, moveCount)}
            testID="add-players-submit"
            disabled={picks.length === 0}
            loading={save.isPending}
            onPress={() => save.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
