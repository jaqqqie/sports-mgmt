import type {
  EditConflict,
  RegistrationDetail,
  RegistrationRow,
  SeasonDetail,
} from "@sm/contracts";
import { divisionSummary } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { rosterApi } from "@/features/rosters/rosterApi";
import { refreshAfterRosterWrite, unknownConflict } from "@/features/rosters/useDivisionRoster";
import { ASSIGN, fullName, playersLabel } from "@/features/rosters/wording";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useRoles } from "@/features/staff/useRoles";
import { OverLimitDialog } from "@/features/waitlist/OverLimitDialog";
import { useOverLimitPlace } from "@/features/waitlist/useOverLimitPlace";
import {
  Button,
  Heading,
  makeStyles,
  Placeholder,
  RadioGroup,
  RadioOption,
  Sheet,
  Text,
} from "@/ui";
import { registrationApi } from "./registrationApi";
import { useRegistration, useRegistrationsFailure } from "./useRegistrationQueries";
import { PLACE, VIEW } from "./wording";

const useStyles = makeStyles((t) => ({ section: { gap: t.space.sm } }));

type Who = Pick<EditConflict, "changedBy" | "changedAt">;

/** The answers that mean "what you saw is not what is saved": the sheet reads the registration again and shows that. */
const outOfDate = (error: unknown): boolean =>
  isApiError(error, "edit_conflict") ||
  isApiError(error, "gone") ||
  isApiError(error, "team_archived") ||
  isApiError(error, "season_archived") ||
  isApiError(error, "validation_failed");

/** One choice left (and nothing saved yet) is picked for the admin; otherwise they choose. */
const only = (ids: readonly string[]): string | null =>
  ids.length === 1 ? (ids[0] ?? null) : null;

/**
 * "Place <child>" (039, H-4), over the Sign-ups list: the division first when the child has none, then the team. Each step saves on its
 * own through today's calls, so closing after the first leaves the child in the division with no team. Someone else's change, a team or
 * division that went away, or a season archived meanwhile: it says so and shows what is saved now. A registration that ended closes it.
 */
export function PlaceSheet({
  orgId,
  seasonId,
  row,
  season,
  onClose,
  onLateFailure,
}: {
  orgId: string;
  seasonId: string;
  row: RegistrationRow;
  /** Who coaches each team, and each division's range. */
  season: SeasonDetail | undefined;
  /** Closed by the admin, or done: the child was placed (the list is already up to date) or is no longer signed up. */
  onClose: () => void;
  /** A save failed after the sheet was closed: the list says so. */
  onLateFailure: (name: string) => void;
}) {
  const queryClient = useQueryClient();
  const query = useRegistration(orgId, seasonId, row.id);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(titleRef);
  const gone = isApiError(query.error, "gone");
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!gone) return;
    announce(VIEW.gone);
    void refreshAfterRosterWrite(queryClient, orgId, seasonId);
    close.current();
  }, [gone, queryClient, orgId, seasonId]);

  return (
    <Sheet testID="place-sheet" tone="page" onClose={onClose}>
      <Heading ref={titleRef} testID="place-title">
        {PLACE.title(fullName(row.child))}
      </Heading>
      {query.isError && !gone && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {query.data ? (
        <Steps
          orgId={orgId}
          seasonId={seasonId}
          registration={query.data}
          season={season}
          onDone={onClose}
          onLateFailure={onLateFailure}
        />
      ) : null}
    </Sheet>
  );
}

function Steps({
  orgId,
  seasonId,
  registration: r,
  season,
  onDone,
  onLateFailure,
}: {
  orgId: string;
  seasonId: string;
  registration: RegistrationDetail;
  season: SeasonDetail | undefined;
  onDone: () => void;
  onLateFailure: (name: string) => void;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const [pickedTeam, setPickedTeam] = useState<string | null>(null);
  const [pickedDivision, setPickedDivision] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [conflict, setConflict] = useState<Who | null>(null);
  const [choiceGone, setChoiceGone] = useState(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const step = r.division === null || moving ? "division" : "team";
  const questionRef = useRef<ComponentRef<typeof Heading>>(null);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    focusNode(questionRef.current);
  }, [step]);

  const key = queryKeys.registration(orgId, seasonId, r.id);
  /** The list, the season's counts and the rosters of the divisions touched; `detail`: this registration too. */
  const refresh = (divisionIds: readonly (string | undefined)[], detail: boolean) =>
    Promise.all([
      refreshAfterRosterWrite(queryClient, orgId, seasonId, detail ? [r.id] : []),
      ...divisionIds.map((id) =>
        id
          ? queryClient.invalidateQueries({
              queryKey: queryKeys.divisionRoster(orgId, seasonId, id),
              exact: true,
            })
          : null,
      ),
    ]);
  const start = () => {
    setConflict(null);
    setChoiceGone(false);
  };
  const failed = async (error: unknown) => {
    if (!open.current) onLateFailure(fullName(r.child));
    if (!outOfDate(error)) {
      onFailure(error);
      return;
    }
    if (isApiError(error, "edit_conflict")) setConflict(error.conflict ?? unknownConflict());
    else if (
      isApiError(error, "team_archived") ||
      (isApiError(error, "gone") && (error.fields?.teamId || error.fields?.divisionId))
    )
      setChoiceGone(true);
    setPickedTeam(null);
    setPickedDivision(null);
    await refresh([r.division?.id], true);
  };

  const saveTeam = useMutation({
    mutationFn: (teamId: string) =>
      rosterApi.setTeam(orgId, seasonId, r.id, { expectedVersion: r.version, teamId }),
    onMutate: start,
    onSuccess: async (res) => {
      await refresh([r.division?.id], true);
      announce(ASSIGN.isOn(fullName(r.child), res.team?.name ?? ""));
      onDone();
    },
    onError: failed,
  });
  const saveDivision = useMutation({
    mutationFn: ({ divisionId, overLimit }: { divisionId: string; overLimit: boolean }) =>
      registrationApi.place(orgId, seasonId, r.id, {
        expectedVersion: r.version,
        divisionId,
        ...(overLimit ? { overLimit } : null),
      }),
    onMutate: start,
    onSuccess: async (updated) => {
      queryClient.setQueryData(key, updated);
      setPickedTeam(null);
      setPickedDivision(null);
      setMoving(false);
      announce(PLACE.isIn(fullName(r.child), updated.division?.name ?? ""));
      await refresh([r.division?.id, updated.division?.id], false);
      if (!updated.can.setTeam) onDone();
    },
    onError: (error, sent) => {
      if (!isApiError(error, "division_full") || !open.current) return void failed(error);
      const name = r.divisions.find((d) => d.id === sent.divisionId)?.name ?? "";
      // The sheet can be closed while the fresh numbers are read: then there is nobody to ask.
      void overLimit.refused(sent.divisionId, name).then(() => {
        if (!open.current) onLateFailure(fullName(r.child));
      });
    },
  });
  const overLimit = useOverLimitPlace({
    orgId,
    seasonId,
    season,
    save: (divisionId, over) => saveDivision.mutate({ divisionId, overLimit: over }),
  });
  const failure =
    step === "team"
      ? saveTeam.error
      : isApiError(saveDivision.error, "division_full")
        ? null
        : saveDivision.error;
  const saving = saveTeam.isPending || saveDivision.isPending;

  // The person who saves is not told about their own change.
  const told = r.guardians
    .filter((g) => !(g.isRegistrant && r.registeredBy.isMe))
    .map((g) => `${g.firstName} ${g.lastName}`);

  const divisionStep = () => {
    const recommended = r.recommended.map((d) => d.id);
    const choice = pickedDivision ?? r.division?.id ?? only(recommended);
    const target = r.divisions.find((d) => d.id === choice && d.id !== r.division?.id);
    const question = r.division ? PLACE.chooseDivision : PLACE.chooseDivisionFirst;
    return (
      <>
        <View style={styles.section}>
          <Heading ref={questionRef} level="heading" testID="place-question">
            {question}
          </Heading>
          <RadioGroup label={question} boxed testID="place-divisions">
            {r.divisions.map((d) => {
              const range = season?.divisions.find((x) => x.id === d.id);
              const badge =
                d.id === r.division?.id
                  ? PLACE.now
                  : recommended.includes(d.id)
                    ? PLACE.recommended
                    : null;
              return (
                <RadioOption
                  key={d.id}
                  boxed
                  testID={`place-division-${d.id}`}
                  label={d.name}
                  selected={choice === d.id}
                  disabled={saving}
                  onPress={() => setPickedDivision(d.id)}
                  {...(range ? { caption: divisionSummary(range, r.season.ageAsOf) } : null)}
                  {...(badge ? { badge } : null)}
                />
              );
            })}
          </RadioGroup>
        </View>
        {told.length > 0 ? (
          <Text variant="caption" tone="muted" testID="place-told">
            {PLACE.toldDivision(told)}
          </Text>
        ) : null}
        <Button
          large
          testID="place-save"
          label={target ? PLACE.putIn(r.child.firstName, target.name) : PLACE.pickDivision}
          disabled={!target}
          loading={saving}
          onPress={() => target && overLimit.place(target.id, target.name)}
        />
        {r.division ? (
          <Button
            variant="secondary"
            testID="place-back"
            label={PLACE.backToTeams}
            disabled={saving}
            onPress={() => {
              start();
              setPickedDivision(null);
              setMoving(false);
            }}
          />
        ) : null}
      </>
    );
  };

  const teamStep = (division: NonNullable<RegistrationDetail["division"]>) => {
    const choice = pickedTeam ?? r.team?.id ?? only(r.teamChoices.map((t) => t.id));
    const target = r.teamChoices.find((t) => t.id === choice && t.id !== r.team?.id);
    return (
      <>
        <View style={styles.section}>
          <Heading ref={questionRef} level="heading" testID="place-question">
            {PLACE.teams(division.name)}
          </Heading>
          {r.teamChoices.length === 0 ? (
            <Text testID="place-no-teams">{PLACE.noTeams(division.name)}</Text>
          ) : (
            <RadioGroup label={PLACE.teams(division.name)} boxed testID="place-teams">
              {r.teamChoices.map((t) => (
                <TeamOption
                  key={t.id}
                  team={t}
                  season={season}
                  selected={choice === t.id}
                  now={t.id === r.team?.id}
                  disabled={saving}
                  onPress={() => setPickedTeam(t.id)}
                />
              ))}
            </RadioGroup>
          )}
        </View>
        {r.teamChoices.length > 0 ? (
          <>
            {told.length > 0 ? (
              <Text variant="caption" tone="muted" testID="place-told">
                {PLACE.toldTeam(told)}
              </Text>
            ) : null}
            <Button
              large
              testID="place-save"
              label={target ? PLACE.putOn(r.child.firstName, target.name) : PLACE.pickTeam}
              disabled={!target}
              loading={saving}
              onPress={() => target && saveTeam.mutate(target.id)}
            />
          </>
        ) : null}
        {r.can.place && r.divisions.length > 1 ? (
          <Button
            variant="secondary"
            testID="place-change-division"
            label={PLACE.changeDivision}
            disabled={saving}
            onPress={() => {
              start();
              setPickedTeam(null);
              setMoving(true);
            }}
          />
        ) : null}
      </>
    );
  };

  return (
    <>
      <Text tone="muted" testID="place-child">
        {PLACE.signedUp(r.grade, r.registeredBy.name, r.registeredBy.isMe)}
      </Text>
      {conflict ? <ConflictBanner testID="place-conflict" conflict={conflict} /> : null}
      {choiceGone ? <AlertText testID="place-choice-gone" message={PLACE.changed} /> : null}
      {failure && !outOfDate(failure) ? <ActionError error={failure} testID="place-error" /> : null}
      {r.season.archived ? <Text testID="place-archived">{VIEW.archived}</Text> : null}
      {step === "division" && r.can.place ? divisionStep() : null}
      {step === "team" && r.can.setTeam && r.division ? teamStep(r.division) : null}
      <OverLimitDialog
        full={overLimit.full}
        action="place"
        over={overLimit.over}
        onConfirm={overLimit.confirm}
        onCancel={overLimit.cancel}
      />
      {(step === "division" ? r.can.place : r.can.setTeam) ? null : (
        <Text testID="place-saved">
          {PLACE.saved(fullName(r.child), r.division?.name ?? null, r.team?.name ?? null)}
        </Text>
      )}
    </>
  );
}

/** A team to choose: its players, who coaches it, and a warning when it has no head coach. Coaches are left out when this adult can't read them. */
function TeamOption({
  team,
  season,
  now,
  ...option
}: {
  team: RegistrationDetail["teamChoices"][number];
  season: SeasonDetail | undefined;
  now: boolean;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { roles } = useRoles();
  const role = roles.find((x) => !x.isAdmin && !x.retired && x.scope === "team");
  const staff = season?.divisions.flatMap((d) => d.teams).find((t) => t.id === team.id)?.staff;
  const members =
    role && staff
      ? staff.flatMap((e) =>
          e.kind === "member" && e.roleKey === role.key
            ? [{ name: `${e.firstName} ${e.lastName}`, head: e.position === "head" }]
            : [],
        )
      : null;
  const missing =
    members && role?.positions && !members.some((m) => m.head)
      ? PLACE.noHead(role.positions.head)
      : undefined;
  const caption = [playersLabel(team.playerCount), members ? PLACE.coaches(members) : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <RadioOption
      {...option}
      boxed
      testID={`place-team-${team.id}`}
      label={team.name}
      caption={caption}
      warning={missing}
      {...(now ? { badge: PLACE.now } : null)}
    />
  );
}
