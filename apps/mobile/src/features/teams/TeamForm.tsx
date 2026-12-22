import type { SeasonDetail } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { Button, Heading, Screen, Text, TextField } from "@/ui";
import { WRITE_ERRORS } from "./TeamSheets";
import { nameProblem } from "./teamNames";
import { teamsApi } from "./teamsApi";
import { useDivision } from "./useDivision";
import { DISCARD_TEAM, TEAM_ERRORS, TEAM_FORM } from "./wording";

type Props = { orgId: string; seasonId: string; divisionId: string };

/**
 * Add a team (US1-3/4), always from its division's page, so it has no division choice; it POSTs with an id that stays the same for every
 * retry of this form, and goes back (`router.back()`) once saved. A division that is not in the season is `useDivision`'s (announce, season
 * page). Changing a team is the team page's (`TeamSettings`, 040).
 */
export function TeamForm(props: Props) {
  const { query, season, division } = useDivision(props.orgId, props.seasonId, props.divisionId);
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: TEAM_FORM.addTitle }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {season && division ? <TeamFormBody {...props} season={season} /> : null}
    </Screen>
  );
}

function TeamFormBody({ orgId, seasonId, divisionId, season }: Props & { season: SeasonDetail }) {
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  const [name, setName] = useState("");
  const [id] = useState(() => randomUUID()); // one id per form: a retry after a lost answer is not a second team
  const [nameError, setNameError] = useState<string | null>(null);
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  useFocusWhenReady(nameRef, true, { keyboard: true });
  const { dialog: discard, markSaved } = useDiscardGuard(name !== "", {
    copy: DISCARD_TEAM,
    discardOnTabTap: true,
  });

  /** A 410 on the add: the division or the season went; the refetch tells which and `useDivision` leaves. */
  const goneDivision = async () => {
    markSaved();
    try {
      void cache.changed(await seasonsApi.season(orgId, seasonId));
    } catch (error) {
      onFailure(error);
    }
  };

  const add = useMutation({
    mutationFn: (body: { name: string }) =>
      teamsApi.add(orgId, seasonId, divisionId, { ...body, id }),
    onSuccess: async (updated) => {
      markSaved();
      await cache.changed(updated);
      router.back();
    },
    onError: (error, body) => {
      if (isApiError(error, "name_taken")) setNameError(TEAM_ERRORS.taken(body.name));
      else if (isApiError(error, "gone")) void goneDivision();
      else onFailure(error);
    },
  });

  const submit = () => {
    const problem = nameProblem(name, season);
    setNameError(problem);
    if (!problem) add.mutate({ name: name.trim() });
  };

  return (
    <>
      <Heading>{TEAM_FORM.addTitle}</Heading>
      <TextField
        ref={nameRef}
        testID="team-name"
        label={TEAM_FORM.name}
        value={name}
        onChangeText={(v) => {
          setName(v);
          setNameError(null);
        }}
        error={nameError ?? undefined}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      {nameError ? null : (
        <Text variant="caption" tone="muted" testID="team-name-hint">
          {TEAM_FORM.hint}
        </Text>
      )}
      <ActionError
        error={isApiError(add.error, "name_taken") ? null : add.error}
        testID="team-error"
        byCode={WRITE_ERRORS}
        onRetry={submit}
      />
      <Button label={TEAM_FORM.add} testID="team-save" loading={add.isPending} onPress={submit} />
      <Button
        variant="secondary"
        label={TEAM_FORM.cancel}
        testID="team-new-cancel"
        onPress={() => router.back()}
      />
      {discard}
    </>
  );
}
