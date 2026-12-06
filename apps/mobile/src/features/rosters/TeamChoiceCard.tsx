import type { EditConflict, RegistrationDetail } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { TEAM_CARD } from "@/features/registration/wording";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { Button, Card, Heading, RadioGroup, RadioOption, Text } from "@/ui";
import { rosterApi } from "./rosterApi";
import { refreshAfterRosterWrite, unknownConflict } from "./useDivisionRoster";
import { ASSIGN, fullName } from "./wording";

const NONE = "none";

/**
 * The Team card on one registration (US2-2, US2-3, FR-001, FR-002, FR-009): the division's active teams with their player counts
 * (the current one marked "now"), No team, and Save team. "Needs a division" says "Place <child> in a division first." and offers
 * no choice; an archived season, or a caller without `rosters.manage`, sees the team as text. Saves are version-checked: a conflict
 * shows who changed it and what is saved now. After a save the card announces "<First Last> is on <team>." and focus stays on
 * its heading. The counts and the choices are the registration detail's.
 */
export function TeamChoiceCard({
  orgId,
  seasonId,
  registration: r,
}: {
  orgId: string;
  seasonId: string;
  registration: RegistrationDetail;
}) {
  const queryClient = useQueryClient();
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const key = queryKeys.registration(orgId, seasonId, r.id);
  const name = fullName(r.child);
  const currentKey = r.team?.id ?? NONE;
  const choice = picked ?? currentKey;

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      refreshAfterRosterWrite(queryClient, orgId, seasonId),
      r.division
        ? queryClient.invalidateQueries({
            queryKey: queryKeys.divisionRoster(orgId, seasonId, r.division.id),
            exact: true,
          })
        : Promise.resolve(),
    ]);
  };

  const save = useMutation({
    mutationFn: (teamId: string | null) =>
      rosterApi.setTeam(orgId, seasonId, r.id, { expectedVersion: r.version, teamId }),
    onMutate: () => setConflict(null),
    onSuccess: async (res) => {
      setPicked(undefined);
      await refresh();
      announce(res.team ? ASSIGN.isOn(name, res.team.name) : ASSIGN.hasNoTeam(name));
      focusNode(headingRef.current);
    },
    onError: async (error) => {
      if (isApiError(error, "edit_conflict")) setConflict(error.conflict ?? unknownConflict());
      if (
        isApiError(error, "edit_conflict") ||
        isApiError(error, "team_archived") ||
        isApiError(error, "season_archived") ||
        isApiError(error, "gone") ||
        isApiError(error, "validation_failed")
      ) {
        // What is saved now: the choice follows it.
        setPicked(undefined);
        await refresh();
      } else onFailure(error);
    },
  });
  const showError =
    save.error &&
    !isApiError(save.error, "edit_conflict") &&
    !isApiError(save.error, "gone") &&
    !isApiError(save.error, "team_archived") &&
    !isApiError(save.error, "season_archived") &&
    !isApiError(save.error, "validation_failed")
      ? save.error
      : null;

  return (
    <Card testID="registration-team-card">
      <Heading ref={headingRef} level="heading" testID="registration-team-heading">
        {TEAM_CARD.heading}
      </Heading>
      {conflict ? <ConflictBanner testID="registration-team-conflict" conflict={conflict} /> : null}
      {r.division === null ? (
        <Text tone="muted" testID="registration-team-needs-division">
          {TEAM_CARD.needsDivision(r.child.firstName)}
        </Text>
      ) : r.can.setTeam ? (
        <>
          <RadioGroup label={TEAM_CARD.label} testID="registration-team-picker">
            {r.teamChoices.map((t) => (
              <RadioOption
                key={t.id}
                testID={`registration-team-option-${t.id}`}
                label={TEAM_CARD.option(t.name, t.playerCount)}
                selected={choice === t.id}
                onPress={() => setPicked(t.id)}
                {...(currentKey === t.id ? { badge: TEAM_CARD.now } : null)}
              />
            ))}
            <RadioOption
              testID={`registration-team-option-${NONE}`}
              label={TEAM_CARD.none}
              selected={choice === NONE}
              onPress={() => setPicked(NONE)}
              {...(currentKey === NONE ? { badge: TEAM_CARD.now } : null)}
            />
          </RadioGroup>
          <ActionError error={showError} testID="registration-team-error" />
          <Button
            label={TEAM_CARD.save}
            testID="registration-team-save"
            disabled={choice === currentKey}
            loading={save.isPending}
            onPress={() => save.mutate(choice === NONE ? null : choice)}
          />
        </>
      ) : (
        <Text testID="registration-team-text">{r.team?.name ?? TEAM_CARD.none}</Text>
      )}
    </Card>
  );
}
