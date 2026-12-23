import type { Division, EditConflict, SeasonDetail } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { type MutableRefObject, useState } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { ActionError } from "@/features/common/errors";
import { REFUSED } from "@/features/registration/wording";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { DIVISION_FORM, PAGE } from "@/features/seasons/wording";
import { Button, ConfirmDialog } from "@/ui";
import { DIVISION_PAGE, REMOVE_REFUSED } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

const ACTION_ERRORS = { season_archived: PAGE.seasonArchived } as const;

/**
 * Remove division (US3-1/2, FR-007), moved here from 004's form. Teams in the division, archived ones included,
 * get an OK-only refusal with the count and no request (so do registrations, 009: "Move or remove its 14 registrations first.",
 * from the division's `registeredCount`, or from `division_has_registrations` when the page was stale); an empty division asks "Remove 6th from Fall 2027?" and
 * posts the loaded version. The service decides too: `division_not_empty` reloads the season and refuses with its
 * count; `edit_conflict` shows the banner; `410` reloads (the page then announces and leaves). On success
 * `leaving` is set (so the page does not announce its own removal) and the season page is `dismissTo`.
 */
export function RemoveDivision({
  orgId,
  season,
  division,
  leaving,
}: {
  orgId: string;
  season: SeasonDetail;
  division: Division;
  leaving: MutableRefObject<boolean>;
}) {
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const [confirming, setConfirming] = useState(false);
  const [refusedCount, setRefusedCount] = useState<number | null>(null);
  const [registrationsRefused, setRegistrationsRefused] = useState<number | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [waitlistRefused, setWaitlistRefused] = useState<number | null>(null);

  const reload = async () => {
    try {
      cache.changed(await seasonsApi.season(orgId, season.id));
    } catch (error) {
      onFailure(error);
    }
  };

  /**
   * `410`: reload. When the division is not in the season any more, leave right here (the page's own watcher may
   * have missed it: it was already gone before the request, or the page is not the one in front): announce once,
   * `leaving` keeps that watcher quiet, `dismissTo` the season page.
   */
  const goneDivision = async () => {
    try {
      const fresh = await seasonsApi.season(orgId, season.id);
      if (!fresh.divisions.some((d) => d.id === division.id)) {
        leaving.current = true;
        announce(DIVISION_PAGE.removed);
        router.dismissTo({
          pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
          params: { orgId, seasonId: season.id },
        });
      }
      void cache.changed(fresh);
    } catch (error) {
      onFailure(error);
    }
  };

  const remove = useMutation({
    mutationFn: () => {
      leaving.current = true;
      return seasonsApi.removeDivision(orgId, season.id, division.id, division.version);
    },
    onSuccess: async (updated) => {
      setConfirming(false);
      void cache.changed(updated);
      router.dismissTo({
        pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]",
        params: { orgId, seasonId: season.id },
      });
    },
    onError: (error) => {
      leaving.current = false;
      setConfirming(false);
      if (isApiError(error, "division_not_empty")) {
        setRefusedCount(error.teamCount ?? division.teamCount + division.archivedTeamCount);
        void reload();
      } else if (isApiError(error, "division_has_registrations")) {
        setRegistrationsRefused(error.registrationCount ?? division.registeredCount ?? 1);
        void reload();
      } else if (isApiError(error, "division_has_waitlist")) {
        setWaitlistRefused(error.waitlistCount ?? division.waitingCount ?? 1);
        void reload();
      } else if (isApiError(error, "gone")) {
        void goneDivision();
      } else if (isApiError(error, "edit_conflict") && error.editConflict) {
        setConflict({
          changedBy: error.editConflict.changedBy,
          changedAt: error.editConflict.changedAt,
        });
        cache.conflicted(error.editConflict);
      } else onFailure(error);
    },
  });

  const held = division.teamCount + division.archivedTeamCount;
  const raw = remove.error;
  const actionError =
    isApiError(raw, "division_not_empty") ||
    isApiError(raw, "division_has_registrations") ||
    isApiError(raw, "division_has_waitlist") ||
    isApiError(raw, "edit_conflict")
      ? null
      : raw;

  return (
    <>
      {conflict ? <ConflictBanner testID="division-page-conflict" conflict={conflict} /> : null}
      <ActionError
        error={actionError}
        testID="division-page-error"
        byCode={ACTION_ERRORS}
        onRetry={() => remove.mutate()}
      />
      <Button
        variant="danger"
        label={DIVISION_PAGE.remove}
        testID="division-page-remove"
        onPress={() => {
          setConflict(null);
          remove.reset();
          if (held > 0) setRefusedCount(held);
          else if ((division.registeredCount ?? 0) > 0)
            setRegistrationsRefused(division.registeredCount);
          else setConfirming(true);
        }}
      />
      <ConfirmDialog
        visible={confirming}
        testIDPrefix="division-page-remove"
        title={DIVISION_FORM.removeConfirm.title(division.name, season.name)}
        message={DIVISION_FORM.removeConfirm.message}
        confirmLabel={DIVISION_FORM.removeConfirm.confirm}
        cancelLabel="Cancel"
        destructive
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
      <ConfirmDialog
        visible={refusedCount !== null}
        testIDPrefix="division-remove-refused"
        title={REMOVE_REFUSED.title(division.name, refusedCount ?? 0)}
        message={REMOVE_REFUSED.message(division.name, refusedCount ?? 0)}
        confirmLabel={REMOVE_REFUSED.ok}
        onConfirm={() => setRefusedCount(null)}
        onCancel={() => setRefusedCount(null)}
      />
      <ConfirmDialog
        visible={registrationsRefused !== null}
        testIDPrefix="division-remove-registrations"
        title={REFUSED.divisionTitle(division.name, registrationsRefused ?? 0)}
        message={REFUSED.divisionMessage(registrationsRefused ?? 0)}
        confirmLabel={REMOVE_REFUSED.ok}
        onConfirm={() => setRegistrationsRefused(null)}
        onCancel={() => setRegistrationsRefused(null)}
      />
      <ConfirmDialog
        visible={waitlistRefused !== null}
        testIDPrefix="division-remove-waitlist"
        title={REMOVE_REFUSED.waitlistTitle(division.name, waitlistRefused ?? 0)}
        message={REMOVE_REFUSED.waitlistMessage}
        confirmLabel={REMOVE_REFUSED.ok}
        onConfirm={() => setWaitlistRefused(null)}
        onCancel={() => setWaitlistRefused(null)}
      />
    </>
  );
}
