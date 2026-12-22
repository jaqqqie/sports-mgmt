import type { SeasonDetail, Team } from "@sm/contracts";
import { divisionSummary, TEAM_LIMITS, teamCountLabel } from "@sm/domain";
import { type ComponentRef, useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { ActionError, AlertText } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { PAGE } from "@/features/seasons/wording";
import { Button, Heading, RadioGroup, RadioOption, Sheet, TextField } from "@/ui";
import type { TeamActions } from "./useTeamActions";
import { TEAM_ERRORS, TEAM_FORM, TEAM_SETTINGS } from "./wording";

export const WRITE_ERRORS = {
  team_limit: TEAM_ERRORS.limit,
  team_archived: TEAM_ERRORS.teamArchived,
  season_archived: PAGE.seasonArchived,
} as const;

type Props = { season: SeasonDetail; base: Team; actions: TeamActions };

/** The sheet the page's settings opened, started again on what is saved now after someone else's change. */
export function TeamSheets({ season, actions }: { season: SeasonDetail; actions: TeamActions }) {
  const open = actions.sheet;
  if (!open) return null;
  const props = { season, base: open.base, actions };
  return open.kind === "rename" ? (
    <RenameSheet key={open.seq} {...props} />
  ) : (
    <MoveSheet key={open.seq} {...props} />
  );
}

/** Who changed it meanwhile, or why the write failed. In a sheet, `onRetry` saves what the sheet shows now. */
export function TeamProblems({
  actions,
  onRetry = actions.retry,
}: {
  actions: TeamActions;
  onRetry?: () => void;
}) {
  return (
    <>
      {actions.conflict ? (
        <ConflictBanner testID="team-conflict" conflict={actions.conflict} />
      ) : null}
      <ActionError
        error={actions.error}
        testID="team-error"
        byCode={WRITE_ERRORS}
        onRetry={onRetry}
      />
    </>
  );
}

function RenameSheet({ base, actions }: Props) {
  const [name, setName] = useState(base.name);
  const ref = useRef<ComponentRef<typeof TextField>>(null);
  useInitialFocus(ref, { keyboard: true });
  const submit = () => actions.rename(name);
  return (
    <Sheet testID="team-rename-sheet" tone="page" onClose={actions.closeSheet}>
      <Heading testID="team-rename-title">{TEAM_SETTINGS.renameTitle(base.name)}</Heading>
      <TeamProblems actions={actions} onRetry={submit} />
      <TextField
        ref={ref}
        testID="team-name"
        label={TEAM_FORM.name}
        hint={TEAM_FORM.hint}
        value={name}
        onChangeText={(v) => {
          setName(v);
          actions.clearFieldError();
        }}
        error={actions.fieldError ?? undefined}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <Button
        large
        label={TEAM_SETTINGS.save}
        testID="team-save"
        loading={actions.saving}
        onPress={submit}
      />
    </Sheet>
  );
}

function MoveSheet({ season, base, actions }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(titleRef);
  const isFull = (id: string) =>
    (season.divisions.find((d) => d.id === id)?.teams.length ?? 0) >= TEAM_LIMITS.maxPerDivision;
  // Gone or filled up since it was picked: nothing is picked.
  const target = season.divisions.find(
    (d) => d.id === picked && d.id !== base.divisionId && !isFull(d.id),
  );
  const submit = () => {
    if (target) actions.move(target.id);
  };
  return (
    <Sheet testID="team-move-sheet" tone="page" onClose={actions.closeSheet}>
      <Heading ref={titleRef} testID="team-move-title">
        {TEAM_SETTINGS.moveTitle(base.name)}
      </Heading>
      <TeamProblems actions={actions} onRetry={submit} />
      <RadioGroup label={TEAM_SETTINGS.division} boxed testID="team-division-choice">
        {season.divisions.map((d) => {
          const here = d.id === base.divisionId;
          const full = !here && isFull(d.id);
          return (
            <RadioOption
              key={d.id}
              boxed
              testID="team-division-option"
              label={d.name}
              caption={`${divisionSummary(d, season.ageAsOf)} · ${teamCountLabel(d.teamCount)}`}
              warning={full ? TEAM_SETTINGS.full : undefined}
              {...(here ? { badge: TEAM_SETTINGS.now } : null)}
              selected={(target?.id ?? base.divisionId) === d.id}
              disabled={actions.saving || full}
              onPress={() => {
                setPicked(d.id);
                actions.clearFieldError();
              }}
            />
          );
        })}
      </RadioGroup>
      {actions.fieldError ? (
        <AlertText message={actions.fieldError} testID="team-division-error" />
      ) : null}
      <Button
        large
        label={target ? TEAM_SETTINGS.moveTo(target.name) : TEAM_SETTINGS.pick}
        testID="team-move-save"
        disabled={!target}
        loading={actions.saving}
        onPress={submit}
      />
    </Sheet>
  );
}
