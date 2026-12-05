import type { EditConflict, SeasonDetail } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { REFUSED } from "@/features/registration/wording";
import { Button, ConfirmDialog, makeStyles } from "@/ui";
import { ConflictBanner } from "./ConflictBanner";
import { seasonsApi } from "./seasonsApi";
import { useSeasonCache, useSeasonFailure } from "./useSeasonQueries";
import { PAGE } from "./wording";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

const ERRORS = {
  season_archived: PAGE.seasonArchived,
  season_not_empty: PAGE.seasonNotEmpty,
  // 009: a season with any registration, active or ended, is archived, not deleted.
  season_has_registrations: REFUSED.seasonHasRegistrations,
} as const;

type Asking = "archive" | "delete" | null;

/**
 * What the season page lets an admin do to the season itself (US3-1, US3-4, US3-5; the server's `can` decides
 * which): Edit season, Archive (asks first, then back to the org page), Restore, Delete (asks first, only when
 * empty). Each write carries the loaded version; a stale one shows the conflict banner on the refreshed page.
 */
export function SeasonActions({ orgId, season }: { orgId: string; season: SeasonDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const [asking, setAsking] = useState<Asking>(null);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );

  // The season page always sits directly over the org page (root or `[orgId]`), so back is the org page.
  const toOrg = () => router.back();
  const failed = (error: unknown) => {
    setAsking(null);
    if (isApiError(error, "edit_conflict") && error.editConflict) {
      setConflict({
        changedBy: error.editConflict.changedBy,
        changedAt: error.editConflict.changedAt,
      });
      cache.conflicted(error.editConflict);
    } else if (
      isApiError(error, "season_archived") ||
      isApiError(error, "season_not_empty") ||
      isApiError(error, "season_has_registrations")
    ) {
      // The page was stale (a co-admin archived it, added divisions or a family registered): show what is there now.
      void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, season.id) });
    } else {
      onFailure(error);
    }
  };
  const start = () => setConflict(null);

  const archive = useMutation({
    mutationFn: () => seasonsApi.archive(orgId, season.id, season.version),
    onMutate: start,
    onSuccess: async (updated) => {
      setAsking(null);
      await cache.changed(updated);
      toOrg();
    },
    onError: failed,
  });
  const restore = useMutation({
    mutationFn: () => seasonsApi.restore(orgId, season.id, season.version),
    onMutate: start,
    onSuccess: (updated) => cache.changed(updated),
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => seasonsApi.delete(orgId, season.id, season.version),
    onMutate: start,
    onSuccess: async () => {
      setAsking(null);
      await cache.removed(season.id);
      toOrg();
    },
    onError: failed,
  });

  const { can } = season;
  return (
    <>
      {conflict ? <ConflictBanner testID="season-conflict" conflict={conflict} /> : null}
      <View style={styles.actions}>
        {can.edit ? (
          <Button
            variant="secondary"
            label={PAGE.edit}
            testID="season-edit"
            onPress={() =>
              router.push({
                pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/edit",
                params: { orgId, seasonId: season.id },
              })
            }
          />
        ) : null}
        {can.restore ? (
          <Button
            label={PAGE.restore}
            testID="season-restore"
            loading={restore.isPending}
            onPress={() => restore.mutate()}
          />
        ) : null}
        {can.archive ? (
          <Button
            variant="secondary"
            label={PAGE.archive}
            testID="season-archive"
            onPress={() => setAsking("archive")}
          />
        ) : null}
        {can.delete ? (
          <Button
            variant="danger"
            label={PAGE.delete}
            testID="season-delete"
            onPress={() => setAsking("delete")}
          />
        ) : null}
      </View>
      <ActionError
        error={archive.error ?? restore.error ?? remove.error}
        testID="season-error"
        byCode={ERRORS}
      />
      <ConfirmDialog
        visible={asking === "archive"}
        testIDPrefix="season-archive"
        title={PAGE.archiveConfirm.title(season.name)}
        message={PAGE.archiveConfirm.message}
        confirmLabel={PAGE.archiveConfirm.confirm}
        cancelLabel="Cancel"
        onConfirm={() => archive.mutate()}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        visible={asking === "delete"}
        testIDPrefix="season-delete"
        title={PAGE.deleteConfirm.title(season.name)}
        message={PAGE.deleteConfirm.message}
        confirmLabel={PAGE.deleteConfirm.confirm}
        cancelLabel="Cancel"
        destructive
        onConfirm={() => remove.mutate()}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
