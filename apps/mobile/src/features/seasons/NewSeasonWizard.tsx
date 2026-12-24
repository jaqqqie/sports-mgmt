import type { SeasonCreateRequest } from "@sm/contracts";
import { validateSeasonFields } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { chooseSeason } from "@/features/adminMode/choice";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { START } from "@/features/start/wording";
import { Button, Heading, makeStyles, Screen, Text, type TextField } from "@/ui";
import { CopyChoice } from "./CopyChoice";
import {
  EMPTY_SEASON_FIELDS,
  type SeasonFieldErrors,
  SeasonFields,
  type SeasonFieldValues,
} from "./SeasonFields";
import { seasonsApi } from "./seasonsApi";
import { useCopySources, useSeasonCache } from "./useSeasonQueries";
import { DISCARD_WIZARD, SEASON_ERRORS, SEASON_FORM, STEP2, seasonFieldError } from "./wording";

const useStyles = makeStyles((t) => ({
  actions: { gap: t.space.sm },
  head: { gap: t.space.xs },
}));

/**
 * New season (US1, US2; plan D11): one route, `step` state. Step 1 is the season's fields (`SeasonFields`); step 2
 * is Start empty or Copy (`CopyChoice`, preselected when a source has divisions). The season id is made once on
 * mount, so a retry after a lost answer sends the same id and the API replays it (D7). Back from step 2 returns to
 * step 1 with the entries; leaving step 1 with anything typed asks "Discard this season?"; the Admin tab tap
 * leaves without asking.
 */
export function NewSeasonWizard({ orgId, first = false }: { orgId: string; first?: boolean }) {
  const styles = useStyles();
  const router = useRouter();
  const onFailure = useAdminFailure(orgId);
  const cache = useSeasonCache(orgId);
  const [seasonId] = useState(() => randomUUID());
  const [step, setStep] = useState<1 | 2>(1);
  const [values, setValues] = useState<SeasonFieldValues>(EMPTY_SEASON_FIELDS);
  const [errors, setErrors] = useState<SeasonFieldErrors>({});
  /** undefined: the screen's default (the preselected source); null: Start empty; string: that source. */
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [copyTeams, setCopyTeams] = useState(true);
  const [sourceGone, setSourceGone] = useState(false);
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);

  const sources = useCopySources(orgId, { enabled: step === 2 });
  const items = sources.data?.items ?? [];
  const preselectedId = sources.data?.preselectedId ?? null;
  const selectedId =
    picked === null || (picked !== undefined && items.some((s) => s.id === picked))
      ? (picked ?? null)
      : preselectedId;

  const selectedSource = items.find((s) => s.id === selectedId);
  const copyTeamsShown = selectedSource !== undefined && selectedSource.teamCount > 0;

  const dirty = Object.values(values).some((v) => v !== "");

  useFocusWhenReady(nameRef, step === 1, { keyboard: true });
  useFocusWhenReady(headingRef, step === 2);

  // Step 2 Back returns to step 1 (`intercept`); leaving step 1 with anything typed asks before discarding.
  const { dialog, markSaved } = useDiscardGuard(dirty, {
    copy: DISCARD_WIZARD,
    discardOnTabTap: true,
    intercept: () => {
      if (step !== 2) return false;
      setStep(1);
      return true;
    },
  });

  const change = useCallback(
    <K extends keyof SeasonFieldValues>(field: K, value: SeasonFieldValues[K]) => {
      setValues((v) => ({ ...v, [field]: value }));
      setErrors((e) => ({ ...e, [field]: undefined }));
    },
    [],
  );

  const next = () => {
    const issues = validateSeasonFields(values);
    const found: SeasonFieldErrors = {};
    for (const [field, issue] of Object.entries(issues)) {
      found[field as keyof SeasonFieldValues] = seasonFieldError(
        field as keyof SeasonFieldValues,
        issue,
      );
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setStep(2);
  };

  const create = useMutation({
    mutationFn: (body: SeasonCreateRequest) => seasonsApi.create(orgId, body),
    onSuccess: async (season) => {
      markSaved();
      await cache.changed(season);
      // Admin mode shows the season just made.
      chooseSeason(orgId, season.id);
      router.replace({
        pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
        params: { orgId, seasonId: season.id },
      });
    },
    onError: (error) => {
      if (isApiError(error, "name_taken")) {
        setErrors({ name: SEASON_ERRORS.nameTaken(values.name.trim()) });
        setStep(1);
      } else if (isApiError(error, "gone")) {
        setSourceGone(true);
        setPicked(undefined);
        void sources.refetch();
      } else {
        onFailure(error);
      }
    },
  });

  const submit = () => {
    setSourceGone(false);
    create.mutate({
      id: seasonId,
      name: values.name.trim(),
      sport: values.sport as SeasonCreateRequest["sport"],
      startDate: values.startDate,
      endDate: values.endDate,
      ageAsOf: values.ageAsOf,
      copyFromSeasonId: selectedId,
      copyTeams: copyTeamsShown && copyTeams,
    });
  };

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: SEASON_FORM.newTitle }} />
      <View style={styles.head}>
        <Text variant="label" tone="muted" testID="season-new-step">
          {step === 1 ? SEASON_FORM.step1 : SEASON_FORM.step2}
        </Text>
        {step === 1 ? <Heading>{first ? START.firstSeason : SEASON_FORM.newTitle}</Heading> : null}
      </View>
      {step === 1 ? (
        <>
          <SeasonFields
            values={values}
            errors={errors}
            onChange={change}
            testIDPrefix="season-new"
            nameRef={nameRef}
          />
          <View style={styles.actions}>
            <Button label={SEASON_FORM.next} testID="season-new-next" onPress={next} />
            <Button
              variant="secondary"
              label={SEASON_FORM.cancel}
              testID="season-new-cancel"
              onPress={() => router.back()}
            />
          </View>
        </>
      ) : (
        <>
          <Heading ref={headingRef} testID="season-new-step2-heading">
            {STEP2.heading(values.name.trim())}
          </Heading>
          {sources.data ? (
            <CopyChoice
              sources={items}
              selectedId={selectedId}
              defaultId={preselectedId}
              onSelect={setPicked}
              ageAsOf={values.ageAsOf}
              sourceGone={sourceGone}
              copyTeams={copyTeams}
              onCopyTeamsChange={setCopyTeams}
            />
          ) : null}
          <ActionError error={create.error} testID="season-new-error" onRetry={submit} />
          {sources.isError ? (
            <LoadError error={sources.error} onRetry={() => void sources.refetch()} />
          ) : null}
          <View style={styles.actions}>
            <Button
              label={STEP2.create}
              testID="season-new-create"
              loading={create.isPending}
              disabled={!sources.data}
              onPress={submit}
            />
            <Button
              variant="secondary"
              label={STEP2.back}
              testID="season-new-back"
              onPress={() => setStep(1)}
            />
          </View>
        </>
      )}
      {dialog}
    </Screen>
  );
}
