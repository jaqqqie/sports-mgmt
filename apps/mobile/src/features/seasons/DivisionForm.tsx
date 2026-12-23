import type { Division, EditConflict, SeasonDetail } from "@sm/contracts";
import {
  DIVISION_BASES,
  type DivisionBasis,
  type DivisionFieldIssues,
  gradeLabel,
  nextDivisionDefaults,
  PLACE_LIMIT_MAX,
  PLACE_LIMIT_MIN,
  SEASON_LIMITS,
  validateDivisionFields,
} from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { PLACES } from "@/features/waitlist/wording";
import { Button, Heading, RadioGroup, RadioOption, Screen, Stepper, TextField } from "@/ui";
import { ConflictBanner } from "./ConflictBanner";
import { seasonsApi } from "./seasonsApi";
import { useSeason, useSeasonCache, useSeasonFailure } from "./useSeasonQueries";
import { BASIS_LABELS, DIVISION_ERRORS, DIVISION_FORM, divisionFieldError, PAGE } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;
type Snapshot = { season: SeasonDetail; division: Division | null };

const BOUNDS = {
  grade: { min: SEASON_LIMITS.gradeMin, max: SEASON_LIMITS.gradeMax },
  age: { min: SEASON_LIMITS.ageMin, max: SEASON_LIMITS.ageMax },
} as const;

const ACTION_ERRORS = {
  division_limit: DIVISION_FORM.limit,
  season_archived: PAGE.seasonArchived,
} as const;

type Values = {
  name: string;
  basis: DivisionBasis;
  rangeFrom: number;
  rangeTo: number;
  weight: string;
  places: string;
};

function omit(issues: DivisionFieldIssues, ...fields: (keyof DivisionFieldIssues)[]) {
  const next = { ...issues };
  for (const f of fields) delete next[f];
  return next;
}

/** The weight field as the API wants it: empty is "no limit"; anything that is not a whole number fails validation. */
function parseWeight(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  return /^\d+$/.test(t) ? Number(t) : Number.NaN;
}

/** The division is gone: the page under this form is gone too, so leave to the season page. */
function toSeasonPage(router: ReturnType<typeof useRouter>, orgId: string, seasonId: string) {
  router.dismissTo({
    pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
    params: { orgId, seasonId },
  });
}

/**
 * Add a division (no `divisionId`) or edit one (US1-4/5/6, US2): name, basis (By grade / By age), From and To
 * steppers, optional weight limit. Add starts from `nextDivisionDefaults` and POSTs with an id that stays the same
 * for every retry of this form; edit is prefilled and PATCHes with the loaded `expectedVersion`. Focus: the name
 * field with the keyboard. Leaving with changes asks "Discard changes?".
 *
 * Remove division lives on the division page (005). Saving an edit goes back to that page. `409 edit_conflict`: the cache takes the current season, the body
 * remounts on it (keyed by `conflictSeq`) and the banner says who changed it and when. The body works from a
 * snapshot of the season and division taken when the form opened (and replaced on a conflict), so a background
 * refetch never replaces what the admin typed. `410`: "This
 * division was removed." and `dismissTo` the season page.
 */
export function DivisionForm({
  orgId,
  seasonId,
  divisionId,
}: {
  orgId: string;
  seasonId: string;
  divisionId?: string;
}) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const s = season.data;
  const live = divisionId && s ? (s.divisions.find((d) => d.id === divisionId) ?? null) : null;
  const missing = divisionId !== undefined && s !== undefined && live === null;
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [conflictSeq, setConflictSeq] = useState(0);
  if (s && !missing && !snapshot) setSnapshot({ season: s, division: live });
  const announced = useRef(false);
  if (missing && !announced.current) {
    // Another admin removed it (or it was never this season's): say so and return to the season page.
    announced.current = true;
    announce(DIVISION_FORM.removed);
    queueMicrotask(() => toSeasonPage(router, orgId, seasonId));
  }

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen
        options={{ title: divisionId ? DIVISION_FORM.editTitle : DIVISION_FORM.addTitle }}
      />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {snapshot && !missing ? (
        <DivisionFormBody
          key={conflictSeq}
          orgId={orgId}
          season={snapshot.season}
          division={snapshot.division}
          conflict={conflict}
          onConflict={(c) => {
            setConflict(c && { changedBy: c.changedBy, changedAt: c.changedAt });
            if (c && divisionId) {
              const current = c.current.divisions.find((d) => d.id === divisionId);
              setSnapshot({ season: c.current, division: current ?? snapshot.division });
              setConflictSeq((n) => n + 1);
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

function initialValues(season: SeasonDetail, division: Division | null): Values {
  if (division) {
    return {
      name: division.name,
      basis: division.basis,
      rangeFrom: division.rangeFrom,
      rangeTo: division.rangeTo,
      weight: division.weightLimitLb === null ? "" : String(division.weightLimitLb),
      places: division.placeLimit == null ? "" : String(division.placeLimit),
    };
  }
  return { name: "", weight: "", places: "", ...nextDivisionDefaults(season.divisions, "grade") };
}

function DivisionFormBody({
  orgId,
  season,
  division,
  conflict,
  onConflict,
}: {
  orgId: string;
  season: SeasonDetail;
  division: Division | null;
  conflict: Conflict | null;
  onConflict: (c: EditConflict | null) => void;
}) {
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const [initial] = useState(() => initialValues(season, division));
  const [values, setValues] = useState<Values>(initial);
  const [id] = useState(() => randomUUID()); // one id per form: a retry after a lost answer is not a second division
  const [version] = useState(division?.version ?? 0);
  const [issues, setIssues] = useState<DivisionFieldIssues>({});
  const [nameTaken, setNameTaken] = useState<string | null>(null);
  const [placesError, setPlacesError] = useState<string | undefined>(undefined);
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  useFocusWhenReady(nameRef, true, { keyboard: true });

  const dirty =
    values.name !== initial.name ||
    values.basis !== initial.basis ||
    values.rangeFrom !== initial.rangeFrom ||
    values.rangeTo !== initial.rangeTo ||
    values.weight !== initial.weight ||
    values.places !== initial.places;
  const { dialog: discard, markSaved } = useDiscardGuard(dirty, { discardOnTabTap: true });

  const set = (patch: Partial<Values>, clear: keyof DivisionFieldIssues | null = null) => {
    setValues((v) => ({ ...v, ...patch }));
    if (clear) setIssues((i) => omit(i, clear));
  };

  const save = useMutation({
    mutationFn: (body: {
      name: string;
      basis: DivisionBasis;
      rangeFrom: number;
      rangeTo: number;
      weightLimitLb: number | null;
      placeLimit: number | null;
    }) =>
      division
        ? seasonsApi.updateDivision(orgId, season.id, division.id, {
            ...body,
            expectedVersion: version,
          })
        : seasonsApi.addDivision(orgId, season.id, { ...body, id }),
    onSuccess: async (updated) => {
      markSaved();
      await cache.changed(updated);
      router.back();
    },
    onError: (error, body) => {
      if (isApiError(error, "name_taken")) setNameTaken(body.name);
      else if (isApiError(error, "validation_failed") && error.fields?.placeLimit)
        setPlacesError(PLACES.invalid);
      else failed(error);
    },
  });

  const failed = (error: unknown) => {
    if (isApiError(error, "gone")) void goneDivision();
    else if (isApiError(error, "edit_conflict") && error.editConflict) {
      onConflict(error.editConflict);
      cache.conflicted(error.editConflict);
    } else onFailure(error);
  };

  /** A 410 may mean the season or the division; the season refetch tells which (the season's own 410 is handled by `useSeason`). */
  const goneDivision = async () => {
    try {
      const fresh = await seasonsApi.season(orgId, season.id);
      markSaved();
      // The season without the division: the form's `missing` branch announces it and leaves.
      void cache.changed(fresh);
    } catch (error) {
      onFailure(error);
    }
  };

  const submit = () => {
    const weightLimitLb = parseWeight(values.weight);
    const found = validateDivisionFields({
      name: values.name,
      basis: values.basis,
      rangeFrom: values.rangeFrom,
      rangeTo: values.rangeTo,
      weightLimitLb,
    });
    setIssues(found);
    setNameTaken(null);
    onConflict(null);
    const placeLimit = parseWeight(values.places);
    const placesOk =
      placeLimit === null ||
      (Number.isInteger(placeLimit) &&
        placeLimit >= PLACE_LIMIT_MIN &&
        placeLimit <= PLACE_LIMIT_MAX);
    setPlacesError(placesOk ? undefined : PLACES.invalid);
    if (Object.keys(found).length > 0 || !placesOk) return;
    save.mutate({
      name: values.name.trim(),
      basis: values.basis,
      rangeFrom: values.rangeFrom,
      rangeTo: values.rangeTo,
      weightLimitLb,
      placeLimit,
    });
  };

  const text = (field: keyof DivisionFieldIssues): string | undefined => {
    const issue = issues[field];
    return issue ? divisionFieldError(field, issue, values.basis) : undefined;
  };
  const bounds = BOUNDS[values.basis];
  const format = values.basis === "grade" ? gradeLabel : String;
  const others = season.divisions.filter((d) => d.id !== division?.id);
  const nameError = nameTaken !== null ? DIVISION_ERRORS.nameTaken(nameTaken) : text("name");
  const raw = save.error;
  const actionError =
    isApiError(raw, "name_taken") ||
    isApiError(raw, "edit_conflict") ||
    (isApiError(raw, "validation_failed") && raw.fields?.placeLimit)
      ? null
      : raw;

  return (
    <>
      <Heading>{division ? DIVISION_FORM.editTitle : DIVISION_FORM.addTitle}</Heading>
      {conflict ? <ConflictBanner testID="division-conflict" conflict={conflict} /> : null}
      <TextField
        ref={nameRef}
        testID="division-name"
        label={DIVISION_FORM.name}
        value={values.name}
        onChangeText={(name) => {
          set({ name }, "name");
          setNameTaken(null);
        }}
        error={nameError}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <RadioGroup label={DIVISION_FORM.basis}>
        {DIVISION_BASES.map((b) => (
          <RadioOption
            key={b}
            testID={`division-basis-${b}`}
            label={BASIS_LABELS[b]}
            selected={b === values.basis}
            onPress={() => {
              if (b === values.basis) return;
              const { rangeFrom, rangeTo } = nextDivisionDefaults(others, b);
              setValues((v) => ({ ...v, basis: b, rangeFrom, rangeTo }));
              setIssues((i) => omit(i, "rangeFrom", "rangeTo"));
            }}
          />
        ))}
      </RadioGroup>
      <Stepper
        testID="division-from"
        label={DIVISION_FORM.from}
        value={values.rangeFrom}
        min={bounds.min}
        max={bounds.max}
        format={format}
        onChange={(rangeFrom) => set({ rangeFrom }, "rangeTo")}
      />
      <Stepper
        testID="division-to"
        label={DIVISION_FORM.to}
        value={values.rangeTo}
        min={bounds.min}
        max={bounds.max}
        format={format}
        onChange={(rangeTo) => set({ rangeTo }, "rangeTo")}
      />
      {text("rangeTo") ? (
        <AlertText message={text("rangeTo") ?? ""} testID="division-to-error" />
      ) : null}
      <TextField
        testID="division-weight"
        label={DIVISION_FORM.weight}
        value={values.weight}
        onChangeText={(weight) => set({ weight }, "weightLimitLb")}
        error={text("weightLimitLb")}
        keyboardType="number-pad"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <TextField
        testID="division-places"
        label={PLACES.field}
        value={values.places}
        onChangeText={(places) => {
          set({ places });
          setPlacesError(undefined);
        }}
        error={placesError}
        keyboardType="number-pad"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <ActionError
        error={actionError}
        testID="division-error"
        byCode={ACTION_ERRORS}
        onRetry={submit}
      />
      <Button
        label={DIVISION_FORM.save}
        testID="division-save"
        loading={save.isPending}
        onPress={submit}
      />
      {discard}
    </>
  );
}
