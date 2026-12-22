import type { EditConflict, SeasonDetail, Team } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { announce } from "@/a11y/announce";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { postTeamNotice } from "@/features/staff/teamNotice";
import { postDivisionNotice } from "./divisionNotice";
import { findTeam, useTeamGone } from "./teamLookup";
import { nameProblem } from "./teamNames";
import { refusalOf, type TeamRefusal } from "./teamRules";
import { teamsApi } from "./teamsApi";
import { NOTICE, TEAM_ERRORS } from "./wording";

export type TeamSheet = "rename" | "move";
export type TeamQuestion = "archive" | "delete";
type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;
type Op = "rename" | "move" | "archive" | "delete" | "restore";
type Write = { op: Op; team: Team; name?: string; divisionId?: string };

/**
 * Everything the team page can do to the team itself (040; 005's rules): rename and move (each its own save, from a sheet), archive, delete
 * (each asked first) and restore. It lives with the page, not with a sheet, so a save that ends after its sheet was closed still reports.
 * A sheet saves against the team as it was when the sheet opened: a change by someone else meanwhile is `409 edit_conflict`, which shows
 * who and when and starts the sheet again on what is saved now. Delete leaves for the division page; the rest stay on the team page and
 * call `onChanged` when what happened is said at its top.
 */
export function useTeamActions({
  orgId,
  seasonId,
  divisionId,
  season,
  team,
  leaving,
  onChanged,
}: {
  orgId: string;
  seasonId: string;
  /** The route's division: the page a deleted team is left for. */
  divisionId: string;
  season: SeasonDetail | undefined;
  team: Team | undefined;
  /** Set when this page's own delete is taking the team away, so the vanished-team watcher stays quiet. */
  leaving: { current: boolean };
  onChanged: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  const goneTeam = useTeamGone(orgId, seasonId, divisionId, undefined, leaving, "back");
  /** The open sheet and the team it was opened on; `seq` starts its fields again after a conflict. */
  const [sheet, setSheet] = useState<{ kind: TeamSheet; base: Team; seq: number } | null>(null);
  const [asking, setAsking] = useState<TeamQuestion | null>(null);
  const [refusal, setRefusal] = useState<TeamRefusal | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  /** The message at the sheet's own field: a taken name, a division that is full or gone. */
  const [fieldError, setFieldError] = useState<string | null>(null);

  /** The team was gone but the season could not be read to leave properly: said like any failed save. */
  const [stuck, setStuck] = useState<unknown>(null);

  /** The players and the schedule carry their own rights and counts, which an archive, a restore or a move changes (no route closes to refetch them). */
  const refreshParts = (teamId: string, divisions: readonly (string | undefined)[]) => {
    for (const d of divisions)
      if (d)
        void queryClient.invalidateQueries({
          queryKey: queryKeys.divisionRoster(orgId, seasonId, d),
        });
    void queryClient.invalidateQueries({
      queryKey: queryKeys.adminTeamScheduleAll(orgId, seasonId, teamId),
    });
  };
  const refetch = async (t: Team) => {
    refreshParts(t.id, [t.divisionId]);
    try {
      void cache.changed(await seasonsApi.season(orgId, seasonId));
    } catch (error) {
      onFailure(error);
    }
  };

  const write = useMutation({
    mutationFn: ({ op, team: t, name, divisionId: target }: Write) => {
      if (op === "archive") return teamsApi.archive(orgId, seasonId, t.id, t.version);
      if (op === "delete") return teamsApi.delete(orgId, seasonId, t.id, t.version);
      if (op === "restore") return teamsApi.restore(orgId, seasonId, t.id, t.version);
      return teamsApi.update(orgId, seasonId, t.id, {
        ...(name === undefined ? {} : { name }),
        ...(target === undefined ? {} : { divisionId: target }),
        expectedVersion: t.version,
      });
    },
    onMutate: () => {
      setConflict(null);
      setFieldError(null);
      setStuck(null);
    },
    onSuccess: (updated, { op, team: t, name, divisionId: target }) => {
      if (op === "delete") leaving.current = true;
      // Not awaited: the page (blank once its team is gone) must not wait for the other lists.
      void cache.changed(updated);
      if (op !== "delete" && op !== "rename") refreshParts(t.id, [t.divisionId, target]);
      setSheet(null);
      setAsking(null);
      if (op === "rename") {
        announce(NOTICE.renamed(name ?? t.name));
        return;
      }
      const text =
        op === "move"
          ? NOTICE.moved(t.name, updated.divisions.find((d) => d.id === target)?.name ?? "")
          : op === "archive"
            ? NOTICE.archived(t.name)
            : op === "restore"
              ? NOTICE.restored(t.name)
              : NOTICE.deleted(t.name);
      announce(text);
      if (op === "delete") {
        postDivisionNotice(t.divisionId, text);
        router.dismissTo({
          pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]",
          params: { orgId, seasonId, divisionId: t.divisionId },
        });
        return;
      }
      postTeamNotice(t.id, text);
      onChanged();
    },
    onError: (error, { op, team: t, name, divisionId: target }) => {
      setAsking(null);
      const refused =
        op === "move" || op === "archive" || op === "delete" ? refusalOf(error, op) : null;
      if (refused) {
        setSheet(null);
        setRefusal(refused);
        void refetch(t);
      } else if (isApiError(error, "name_taken")) {
        setFieldError(TEAM_ERRORS.taken(name ?? t.name));
      } else if (isApiError(error, "team_limit") && op === "move") {
        setFieldError(
          TEAM_ERRORS.targetFull(season?.divisions.find((d) => d.id === target)?.name ?? ""),
        );
        void refetch(t);
      } else if (isApiError(error, "gone") && error.fields?.divisionId) {
        setFieldError(TEAM_ERRORS.targetGone);
        void refetch(t);
      } else if (isApiError(error, "gone")) {
        void goneTeam().then((failed) => {
          if (failed && !isApiError(failed, "gone")) setStuck(failed);
        });
      } else if (isApiError(error, "edit_conflict") && error.editConflict) {
        setConflict({
          changedBy: error.editConflict.changedBy,
          changedAt: error.editConflict.changedAt,
        });
        const current = findTeam(error.editConflict.current, t.id);
        cache.conflicted(error.editConflict);
        setSheet((s) => (s && current ? { ...s, base: current, seq: s.seq + 1 } : null));
      } else if (isApiError(error, "team_archived") || isApiError(error, "season_archived")) {
        void refetch(t);
      } else onFailure(error);
    },
  });

  const start = () => {
    write.reset();
    setConflict(null);
    setFieldError(null);
    setStuck(null);
  };
  const raw = write.error;
  // What the field, a dialog, the banner or a leave already says is not said twice.
  const quiet =
    isApiError(raw, "name_taken") ||
    isApiError(raw, "edit_conflict") ||
    isApiError(raw, "gone") ||
    (isApiError(raw, "team_limit") && write.variables?.op === "move") ||
    refusalOf(raw, "delete") !== null;

  return {
    saving: write.isPending,
    /** What is being saved, and what the error is about. */
    op: write.variables?.op,
    error: quiet ? stuck : raw,
    conflict,
    fieldError,
    clearFieldError: () => setFieldError(null),
    refusal,
    closeRefusal: () => setRefusal(null),
    sheet: team?.can.edit ? sheet : null,
    openSheet: (kind: TeamSheet) => {
      if (!team || write.isPending) return;
      start();
      setSheet({ kind, base: team, seq: 0 });
    },
    closeSheet: () => {
      setSheet(null);
      if (!write.isPending) start();
    },
    asking,
    ask: (what: TeamQuestion) => {
      if (write.isPending) return; // a save whose sheet was closed is still on its way
      start();
      setAsking(what);
    },
    cancelAsk: () => setAsking(null),
    /** Checks the name first; an unchanged one just closes the sheet. */
    rename: (typed: string) => {
      if (!sheet || !season || write.isPending) return;
      const problem = nameProblem(typed, season, sheet.base.id);
      const name = typed.trim();
      if (problem) setFieldError(problem);
      else if (name === sheet.base.name) setSheet(null);
      else write.mutate({ op: "rename", team: sheet.base, name });
    },
    move: (target: string) => {
      if (sheet && !write.isPending)
        write.mutate({ op: "move", team: sheet.base, divisionId: target });
    },
    confirm: () => {
      if (asking && team && !write.isPending) write.mutate({ op: asking, team });
    },
    restore: () => {
      if (team && !write.isPending) write.mutate({ op: "restore", team });
    },
    /** Sends the same write again: for archive, delete and restore. A sheet retries with what it shows now. */
    retry: () => {
      if (write.variables) write.mutate(write.variables);
    },
  };
}
export type TeamActions = ReturnType<typeof useTeamActions>;
