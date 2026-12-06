import type { EditConflict, RosterPlayer } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, createRef, type RefObject, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { Button, Card, Heading, makeStyles, Text } from "@/ui";
import { AssignSheet } from "./AssignSheet";
import { rosterApi } from "./rosterApi";
import { refreshAfterRosterWrite, unknownConflict, useDivisionRoster } from "./useDivisionRoster";
import { ASSIGN, fullName, gradeAge, NO_TEAM_YET } from "./wording";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
  text: { flex: 1 },
}));

/**
 * The "No team yet · N" card on the division page (US2-4, US2-5, FR-004): the registrations placed in this division with no team,
 * each with name, grade, age and Assign (which opens the Assign sheet). Tapping a team in the sheet saves at once. Hidden at 0, but
 * this component stays mounted so it can move focus after a save: to the card's heading, or to the Teams heading when the card is
 * gone. Counts come from the division's `DivisionRoster`. A 404 (no `registrations.read`) shows nothing.
 */
export function NoTeamCard({
  orgId,
  seasonId,
  divisionId,
  teamsHeadingRef,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamsHeadingRef: RefObject<ComponentRef<typeof Heading> | null>;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const query = useDivisionRoster(orgId, seasonId, divisionId);
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const roster = query.data;
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const assigns = useRef(new Map<string, RefObject<unknown>>());
  const assignRef = (id: string) => {
    let r = assigns.current.get(id);
    if (!r) {
      r = createRef();
      assigns.current.set(id, r);
    }
    return r;
  };
  const [sheet, setSheet] = useState<RosterPlayer | null>(null);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const [focusAfter, setFocusAfter] = useState(false);

  // After a save: once the refreshed roster is shown, the card's heading, or the Teams heading when the card is gone.
  useEffect(() => {
    if (!focusAfter || query.isFetching) return;
    setFocusAfter(false);
    focusNode(headingRef.current ?? teamsHeadingRef.current);
  }, [focusAfter, query.isFetching, teamsHeadingRef]);

  const assign = useMutation({
    mutationFn: ({ player, teamId }: { player: RosterPlayer; teamId: string }) =>
      rosterApi.setTeam(orgId, seasonId, player.registrationId, {
        expectedVersion: player.version,
        teamId,
      }),
    onMutate: () => setConflict(null),
    onSuccess: async (res, { player }) => {
      setSheet(null);
      await Promise.all([
        query.refetch(),
        refreshAfterRosterWrite(queryClient, orgId, seasonId, [player.registrationId]),
      ]);
      announce(ASSIGN.isOn(fullName(player.child), res.team?.name ?? ""));
      setFocusAfter(true);
    },
    onError: async (error, { player }) => {
      setSheet(null);
      if (isApiError(error, "edit_conflict")) setConflict(error.conflict ?? unknownConflict());
      if (
        isApiError(error, "edit_conflict") ||
        isApiError(error, "team_archived") ||
        isApiError(error, "season_archived") ||
        isApiError(error, "gone")
      ) {
        await Promise.all([
          query.refetch(),
          refreshAfterRosterWrite(queryClient, orgId, seasonId, [player.registrationId]),
        ]);
        setFocusAfter(true);
      } else onFailure(error);
    },
  });

  if (!roster) return null;
  const waiting = roster.players.filter((p) => p.teamId === null);
  const teams = roster.teams.filter((t) => !t.archived);
  const showError =
    assign.error &&
    !isApiError(assign.error, "edit_conflict") &&
    !isApiError(assign.error, "gone") &&
    !isApiError(assign.error, "team_archived") &&
    !isApiError(assign.error, "season_archived")
      ? assign.error
      : null;
  return (
    <>
      {conflict ? <ConflictBanner testID="division-noteam-conflict" conflict={conflict} /> : null}
      <ActionError error={showError} testID="division-noteam-error" />
      {roster.noTeamCount > 0 ? (
        <Card testID="division-noteam-card">
          <Heading ref={headingRef} level="heading" testID="division-noteam-heading">
            {NO_TEAM_YET.heading(roster.noTeamCount)}
          </Heading>
          {waiting.map((p) => {
            const name = fullName(p.child);
            return (
              <View
                key={p.registrationId}
                style={styles.row}
                testID={`division-noteam-row-${p.registrationId}`}
              >
                <View style={styles.text}>
                  <Text>{name}</Text>
                  <Text variant="caption" tone="muted">
                    {gradeAge(p, p.outsideRange)}
                  </Text>
                </View>
                {roster.can.manage ? (
                  <Button
                    ref={assignRef(p.registrationId) as never}
                    variant="secondary"
                    label={NO_TEAM_YET.assign}
                    accessibilityLabel={NO_TEAM_YET.assignLabel(name)}
                    testID={`division-assign-${p.registrationId}`}
                    onPress={() => setSheet(p)}
                  />
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      <AssignSheet
        visible={sheet !== null}
        name={sheet ? fullName(sheet.child) : ""}
        teams={teams}
        pending={assign.isPending}
        onPick={(teamId) => sheet && assign.mutate({ player: sheet, teamId })}
        onCancel={() => {
          const id = sheet?.registrationId;
          setSheet(null);
          if (id) focusNode(assigns.current.get(id)?.current);
        }}
      />
    </>
  );
}
