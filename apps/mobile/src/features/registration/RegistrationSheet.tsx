import type { EditConflict } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeason, useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { PAGE } from "@/features/seasons/wording";
import { useNotApproved } from "@/features/start/useNotApproved";
import { NOT_APPROVED } from "@/features/start/wording";
import { NoLiabilityWarning } from "@/features/waivers/WaiverRows";
import { Button, DateField, Heading, Screen, Text } from "@/ui";
import { registrationApi } from "./registrationApi";
import { SHEET } from "./wording";

export type SheetMode = "open" | "close-date";

const ERRORS = {
  season_archived: PAGE.seasonArchived,
  no_divisions: SHEET.noDivisions,
  season_ended: SHEET.ended,
  registration_closed: SHEET.closed,
  not_approved: NOT_APPROVED.signUps,
} as const;

/**
 * The Open registration / Change close date sheet (US1-1, US3-6; a modal over the season page). One optional date: families can
 * register until the end of that day, Central time. Focus: the title. Cancel or success go `router.back()` (the season page
 * refocuses the card's status); a changed date asks "Discard changes?" first. Writes carry the window's version: a stale one shows
 * the conflict banner on the current state and a second tap applies on top (ADR 0014). A refused date shows at the field.
 */
export function RegistrationSheet({
  orgId,
  seasonId,
  mode,
}: {
  orgId: string;
  seasonId: string;
  mode: SheetMode;
}) {
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  const queryClient = useQueryClient();
  const held = useNotApproved("org", orgId) && mode === "open";
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  const s = season.data;
  const registration = s?.registration ?? null;
  useFocusWhenReady(titleRef, registration !== null);

  const initial = mode === "close-date" ? (registration?.closeDate ?? null) : null;
  const [date, setDate] = useState<string | null | undefined>(undefined);
  const value = date === undefined ? initial : date;
  const dirty = date !== undefined && date !== initial;
  const { dialog, markSaved, ask } = useDiscardGuard(dirty, { discardOnTabTap: true });
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const [dateError, setDateError] = useState<string | undefined>(undefined);

  const save = useMutation({
    mutationFn: () => {
      const expectedVersion = registration?.version ?? null;
      if (mode === "open")
        return registrationApi.open(orgId, seasonId, { expectedVersion, closeDate: value });
      return registrationApi.closeDate(orgId, seasonId, {
        expectedVersion: expectedVersion ?? 1,
        closeDate: value,
      });
    },
    onMutate: () => {
      setConflict(null);
      setDateError(undefined);
    },
    onSuccess: async (updated) => {
      markSaved();
      await cache.changed(updated);
      router.back();
    },
    onError: (error) => {
      if (isApiError(error, "edit_conflict") && error.editConflict) {
        setConflict(error.editConflict);
        cache.conflicted(error.editConflict);
      } else if (isApiError(error, "validation_failed") && error.fields?.closeDate) {
        setDateError(SHEET.badDate(s?.endDate ?? ""));
      } else if (isApiError(error) && error.code in ERRORS) {
        // A stale screen: read the club again, so the button says why.
        if (error.code === "not_approved")
          void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
        void season.refetch();
      } else onFailure(error);
    },
  });

  // The conflict banner and the field's own message already say these.
  const shown =
    isApiError(save.error, "edit_conflict") ||
    (isApiError(save.error, "validation_failed") && save.error.fields?.closeDate)
      ? null
      : save.error;
  const cancel = () => (dirty ? ask(() => router.back()) : router.back());
  const title = mode === "open" ? SHEET.openTitle(s?.name ?? "") : SHEET.dateTitle;
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: mode === "open" ? SHEET.open : SHEET.dateTitle }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {registration && s ? (
        <>
          <Heading ref={titleRef} testID="registration-sheet-title">
            {title}
          </Heading>
          <Text tone="muted" testID="registration-sheet-help">
            {SHEET.help}
          </Text>
          {mode === "open" ? <NoLiabilityWarning orgId={orgId} seasonId={seasonId} /> : null}
          {conflict ? (
            <ConflictBanner testID="registration-sheet-conflict" conflict={conflict} />
          ) : null}
          <DateField
            testID="registration-sheet-date"
            label={SHEET.field}
            value={value}
            initialValue={s.endDate}
            onChange={(iso) => setDate(iso)}
            error={dateError}
          />
          {value !== null ? (
            <Button
              variant="secondary"
              label={SHEET.clear}
              testID="registration-sheet-clear"
              onPress={() => setDate(null)}
            />
          ) : null}
          <ActionError error={shown} testID="registration-sheet-error" byCode={ERRORS} />
          <Button
            label={mode === "open" ? SHEET.open : SHEET.save}
            testID="registration-sheet-submit"
            loading={save.isPending}
            disabled={held}
            onPress={() => save.mutate()}
          />
          {held ? (
            <Text tone="muted" testID="not-approved-reason">
              {NOT_APPROVED.signUps}
            </Text>
          ) : null}
          <Button
            variant="secondary"
            label={SHEET.cancel}
            testID="registration-sheet-cancel"
            onPress={cancel}
          />
        </>
      ) : null}
      {dialog}
    </Screen>
  );
}
