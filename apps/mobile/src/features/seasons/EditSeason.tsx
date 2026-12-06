import type { EditConflict, SeasonDetail } from "@sm/contracts";
import { validateSeasonFields } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Button, Heading, Screen, type TextField } from "@/ui";
import { ConflictBanner } from "./ConflictBanner";
import { SeasonEventsOutsideDialog } from "./SeasonEventsOutsideDialog";
import { type SeasonFieldErrors, SeasonFields, type SeasonFieldValues } from "./SeasonFields";
import { seasonsApi } from "./seasonsApi";
import { useSeason, useSeasonCache, useSeasonFailure } from "./useSeasonQueries";
import { PAGE, SEASON_ERRORS, SEASON_FORM, seasonFieldError } from "./wording";

const ACTION_ERRORS = { season_archived: PAGE.seasonArchived } as const;

const valuesOf = (s: SeasonDetail): SeasonFieldValues => ({
  name: s.name,
  sport: s.sport,
  startDate: s.startDate,
  endDate: s.endDate,
  ageAsOf: s.ageAsOf,
});

/**
 * Edit season (US3-1, FR-014): the step-1 fields prefilled; Save PATCHes with the version the form loaded. The form
 * works from a snapshot of the season taken when it opened, so a background refetch (the app coming to the
 * foreground) never replaces what the admin typed. On `409 edit_conflict` the cache takes the body's current season,
 * the snapshot becomes it, the form remounts on it (keyed by `conflictSeq`) and the banner says who changed it and
 * when; saving again applies on top. `410` is `handleSeasonGone`.
 */
export function EditSeason({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const season = useSeason(orgId, seasonId);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const [snapshot, setSnapshot] = useState<SeasonDetail | null>(null);
  const [conflictSeq, setConflictSeq] = useState(0);
  if (season.data && !snapshot) setSnapshot(season.data);
  const s = snapshot;
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: SEASON_FORM.editTitle }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {s ? (
        <EditSeasonBody
          key={conflictSeq}
          orgId={orgId}
          season={s}
          conflict={conflict}
          onConflict={(c) => {
            setConflict(c && { changedBy: c.changedBy, changedAt: c.changedAt });
            if (c) {
              setSnapshot(c.current);
              setConflictSeq((n) => n + 1);
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

function EditSeasonBody({
  orgId,
  season,
  conflict,
  onConflict,
}: {
  orgId: string;
  season: SeasonDetail;
  conflict: Pick<EditConflict, "changedBy" | "changedAt"> | null;
  /** `null` clears the banner; a conflict shows it and (with its `current`) replaces the form's snapshot. */
  onConflict: (c: EditConflict | null) => void;
}) {
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const [initial] = useState(() => valuesOf(season));
  const [values, setValues] = useState(initial);
  // 011: the service refused because events would fall outside the typed dates; null = no refusal showing.
  const [outside, setOutside] = useState<{
    count: number;
    startDate: string;
    endDate: string;
  } | null>(null);
  const [errors, setErrors] = useState<SeasonFieldErrors>({});
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  useFocusWhenReady(nameRef, true, { keyboard: true });
  const dirty = (Object.keys(initial) as (keyof SeasonFieldValues)[]).some(
    (k) => values[k] !== initial[k],
  );
  const { dialog: discard, markSaved } = useDiscardGuard(dirty, { discardOnTabTap: true });

  const change = useCallback(
    <K extends keyof SeasonFieldValues>(field: K, value: SeasonFieldValues[K]) => {
      setValues((v) => ({ ...v, [field]: value }));
      setErrors((e) => ({ ...e, [field]: undefined }));
    },
    [],
  );

  const save = useMutation({
    mutationFn: (v: SeasonFieldValues) =>
      seasonsApi.update(orgId, season.id, {
        name: v.name.trim(),
        sport: v.sport as SeasonDetail["sport"],
        startDate: v.startDate,
        endDate: v.endDate,
        ageAsOf: v.ageAsOf,
        expectedVersion: season.version,
      }),
    onSuccess: async (updated) => {
      markSaved();
      await cache.changed(updated);
      router.back();
    },
    onError: (error, v) => {
      if (isApiError(error, "name_taken")) {
        setErrors({ name: SEASON_ERRORS.nameTaken(v.name.trim()) });
      } else if (isApiError(error, "edit_conflict") && error.editConflict) {
        onConflict(error.editConflict);
        cache.conflicted(error.editConflict);
      } else if (isApiError(error, "season_events_outside")) {
        setOutside({ count: error.eventCount ?? 1, startDate: v.startDate, endDate: v.endDate });
      } else {
        onFailure(error);
      }
    },
  });

  const submit = () => {
    const issues = validateSeasonFields(values);
    const found: SeasonFieldErrors = {};
    for (const [field, issue] of Object.entries(issues)) {
      found[field as keyof SeasonFieldValues] = seasonFieldError(
        field as keyof SeasonFieldValues,
        issue,
      );
    }
    setErrors(found);
    onConflict(null);
    if (Object.keys(found).length > 0) return;
    save.mutate(values);
  };

  const actionError =
    isApiError(save.error, "name_taken") ||
    isApiError(save.error, "edit_conflict") ||
    isApiError(save.error, "season_events_outside")
      ? null
      : save.error;
  return (
    <>
      <Heading>{SEASON_FORM.editTitle}</Heading>
      {conflict ? <ConflictBanner testID="season-conflict" conflict={conflict} /> : null}
      <SeasonFields
        values={values}
        errors={errors}
        onChange={change}
        testIDPrefix="season-edit"
        nameRef={nameRef}
        onSubmitName={submit}
      />
      <ActionError
        error={actionError}
        testID="season-edit-error"
        byCode={ACTION_ERRORS}
        onRetry={submit}
      />
      <Button
        label={SEASON_FORM.save}
        testID="season-edit-save"
        loading={save.isPending}
        onPress={submit}
      />
      <SeasonEventsOutsideDialog refusal={outside} onClose={() => setOutside(null)} />
      {discard}
    </>
  );
}
