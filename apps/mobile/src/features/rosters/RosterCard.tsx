import type { DivisionRoster, EditConflict, RosterPlayer } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { ActionError, LoadError } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Heading,
  makeStyles,
  Placeholder,
  Row,
  Text,
} from "@/ui";
import { rosterApi } from "./rosterApi";
import { refreshAfterRosterWrite, unknownConflict, useDivisionRoster } from "./useDivisionRoster";
import { fullName, gradeAge, ROSTER } from "./wording";

const BASE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";

const useStyles = makeStyles((t) => ({
  row: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  rowMain: { flex: 1 },
}));

type Holder = { current: unknown };

/**
 * The Roster card on the admin team page (US1-1, US1-5, US1-7, FR-001, FR-004): "Roster · N", "<n> in <division> have no team",
 * Add players, one row per player (name, grade and age, "Outside range" for the admin) with Remove, "No players yet". A row opens
 * the registration. Read-only for an archived season or team, or without `rosters.manage` (`DivisionRoster.can.manage`). Hidden
 * when the roster read answers 404 (no `registrations.read`). Every count comes from the `DivisionRoster` answer.
 * Focus: Add players and a registration return to the Roster heading (or the player's row when still there); Remove's Cancel
 * returns to that row's Remove, a confirmed Remove to the heading.
 */
export function RosterCard({
  orgId,
  seasonId,
  divisionId,
  teamId,
  teamName,
  headingRef,
  remember,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
  teamName: string;
  /** The Roster heading, which the team page focuses when it is returned to. */
  headingRef: RefObject<ComponentRef<typeof Heading> | null>;
  /** The team page's `useReturnFocus` remember function. */
  remember: (opener: RefObject<unknown>) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useDivisionRoster(orgId, seasonId, divisionId);
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const [asking, setAsking] = useState<RosterPlayer | null>(null);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const rows = useRef(new Map<string, RefObject<ComponentRef<typeof Row> | null>>());
  const removes = useRef(new Map<string, RefObject<unknown>>());
  const rowRef = (id: string) => {
    let r = rows.current.get(id);
    if (!r) {
      r = createRef();
      rows.current.set(id, r);
    }
    return r;
  };
  const removeRef = (id: string) => {
    let r = removes.current.get(id);
    if (!r) {
      r = createRef();
      removes.current.set(id, r);
    }
    return r;
  };
  useRefreshOnFocus(query.refetch);

  const takeOff = useMutation({
    mutationFn: (p: RosterPlayer) =>
      rosterApi.setTeam(orgId, seasonId, p.registrationId, {
        expectedVersion: p.version,
        teamId: null,
      }),
    onMutate: () => setConflict(null),
    onSuccess: async (_res, p) => {
      setAsking(null);
      await Promise.all([
        query.refetch(),
        refreshAfterRosterWrite(queryClient, orgId, seasonId, [p.registrationId]),
      ]);
      focusNode(headingRef.current);
    },
    onError: async (error, p) => {
      setAsking(null);
      if (isApiError(error, "edit_conflict")) setConflict(error.conflict ?? unknownConflict());
      if (
        isApiError(error, "edit_conflict") ||
        isApiError(error, "team_archived") ||
        isApiError(error, "season_archived") ||
        isApiError(error, "gone")
      ) {
        await Promise.all([
          query.refetch(),
          refreshAfterRosterWrite(queryClient, orgId, seasonId, [p.registrationId]),
        ]);
        focusNode(headingRef.current);
      } else onFailure(error);
    },
  });

  if (query.isError) {
    // A 404 is no `registrations.read`: no card at all (a registrar or treasurer sees none).
    if (isApiError(query.error) && query.error.status === 404) return null;
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (query.isPending) return <Placeholder kind="card" />;
  const roster: DivisionRoster | undefined = query.data;
  if (!roster) return null;

  const team = roster.teams.find((t) => t.id === teamId);
  const players = roster.players.filter((p) => p.teamId === teamId);
  const manage = roster.can.manage && team?.archived === false;
  const showError =
    takeOff.error &&
    !isApiError(takeOff.error, "edit_conflict") &&
    !isApiError(takeOff.error, "gone") &&
    !isApiError(takeOff.error, "team_archived") &&
    !isApiError(takeOff.error, "season_archived")
      ? takeOff.error
      : null;

  return (
    <Card testID="roster-card">
      <Heading ref={headingRef} level="heading" testID="roster-heading">
        {ROSTER.heading(team?.playerCount ?? 0)}
      </Heading>
      {roster.noTeamCount > 0 ? (
        <Text tone="muted" testID="roster-no-team-line">
          {ROSTER.noTeamLine(roster.noTeamCount, roster.division.name)}
        </Text>
      ) : null}
      {conflict ? <ConflictBanner testID="roster-conflict" conflict={conflict} /> : null}
      <ActionError error={showError} testID="roster-error" />
      {manage ? (
        <Button
          variant="secondary"
          label={ROSTER.add}
          testID="roster-add"
          onPress={() => {
            remember(headingRef as RefObject<unknown>);
            router.push({
              pathname: `${BASE}/add-players`,
              params: { orgId, seasonId, divisionId, teamId },
            });
          }}
        />
      ) : null}
      {players.length === 0 ? (
        <EmptyState
          testID="roster-empty"
          title={ROSTER.empty}
          body="Add players from this division's sign-ups."
        />
      ) : (
        players.map((p) => {
          const name = fullName(p.child);
          const ref = rowRef(p.registrationId);
          const rmRef = removeRef(p.registrationId);
          return (
            <View key={p.registrationId} style={styles.row}>
              <View style={styles.rowMain}>
                <Row
                  ref={ref}
                  testID={`roster-row-${p.registrationId}`}
                  chevron={false}
                  stacked
                  title={name}
                  subtitle={gradeAge(p, p.outsideRange)}
                  onPress={() => {
                    // Back returns to this row, or to the Roster heading when the child was taken off meanwhile.
                    const holder: Holder = {
                      get current() {
                        return ref.current ?? headingRef.current;
                      },
                    };
                    remember(holder as RefObject<unknown>);
                    router.push({
                      pathname:
                        "/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]",
                      params: { orgId, seasonId, registrationId: p.registrationId, origin: "team" },
                    });
                  }}
                />
              </View>
              {manage ? (
                <Button
                  ref={rmRef as never}
                  variant="secondary"
                  label={ROSTER.remove}
                  accessibilityLabel={ROSTER.removeLabel(name)}
                  testID={`roster-remove-${p.registrationId}`}
                  onPress={() => setAsking(p)}
                />
              ) : null}
            </View>
          );
        })
      )}
      <ConfirmDialog
        visible={asking !== null}
        testIDPrefix="roster-remove"
        title={asking ? ROSTER.removeConfirm.title(fullName(asking.child), teamName) : ""}
        message={ROSTER.removeConfirm.message}
        confirmLabel={ROSTER.removeConfirm.confirm}
        cancelLabel={ROSTER.removeConfirm.cancel}
        destructive
        confirmDisabled={takeOff.isPending}
        onConfirm={() => asking && takeOff.mutate(asking)}
        onCancel={() => {
          const id = asking?.registrationId;
          setAsking(null);
          if (id) focusNode(removes.current.get(id)?.current);
        }}
      />
    </Card>
  );
}
