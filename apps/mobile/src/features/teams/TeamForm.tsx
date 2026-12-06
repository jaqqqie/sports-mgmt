import type { Division, EditConflict, SeasonDetail, Team } from "@sm/contracts";
import { TEAM_LIMITS, validateTeamName } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { TeamHasPlayersDialog } from "@/features/rosters/TeamHasPlayersDialog";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { useSeason, useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { PAGE } from "@/features/seasons/wording";
import { DeleteRefused } from "@/features/staff/DeleteRefused";
import { postTeamNotice } from "@/features/staff/teamNotice";
import { useRoles } from "@/features/staff/useRoles";
import { Button, ConfirmDialog, Heading, Screen, Text, TextField } from "@/ui";
import { DivisionChoice } from "./DivisionChoice";
import { postDivisionNotice } from "./divisionNotice";
import { type TeamEventsRefusal, TeamHasEventsDialog } from "./TeamHasEventsDialog";
import { findTeam, useTeamGone, useTeamVanished } from "./teamLookup";
import { teamsApi } from "./teamsApi";
import { useDivision } from "./useDivision";
import { DISCARD_TEAM, NOTICE, TEAM_ERRORS, TEAM_FORM, teamNameError } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;
type Snapshot = { season: SeasonDetail; team: Team };

const ACTION_ERRORS = {
  team_limit: TEAM_ERRORS.limit,
  team_archived: TEAM_ERRORS.teamArchived,
  season_archived: PAGE.seasonArchived,
} as const;

/** Every team of the season, archived ones too (names are unique across the season, FR-002), but not `exceptId`. */
function otherNames(season: SeasonDetail, exceptId?: string): Set<string> {
  const names = new Set<string>();
  for (const d of season.divisions)
    for (const t of d.teams) if (t.id !== exceptId) names.add(t.name.trim().toLowerCase());
  return names;
}

/** The name field's message for `name`, or null when it is fine to send. */
function nameProblem(name: string, season: SeasonDetail, exceptId?: string): string | null {
  const issue = validateTeamName(name);
  if (issue) return teamNameError(issue);
  const trimmed = name.trim();
  return otherNames(season, exceptId).has(trimmed.toLowerCase())
    ? TEAM_ERRORS.taken(trimmed)
    : null;
}

/**
 * Add a team (no `teamId`, US1-3/4) or edit one (US2): the name, and when editing the Division choice, Archive team
 * and Delete team. Add is always from the division's page, so it has no division choice; it POSTs with an id that
 * stays the same for every retry of this form. Edit PATCHes only what changed with the loaded `expectedVersion`
 * (rename and move in one save); nothing changed goes back without a request. Writes go back (`router.back()`)
 * to the division page; a move, archive and delete post and announce their line (`postDivisionNotice`).
 * `409 edit_conflict`: the body remounts on the current season (keyed by `conflictSeq`) with the banner; it works
 * from a snapshot taken when the form opened, so a background refetch never replaces what the admin typed.
 */
export function TeamForm(props: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId?: string;
}) {
  return props.teamId ? <EditShell {...props} teamId={props.teamId} /> : <AddShell {...props} />;
}

/** Add: waits for the season; a division that is not in it is `useDivision`'s (announce, season page). */
function AddShell({
  orgId,
  seasonId,
  divisionId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
}) {
  const { query, season, division } = useDivision(orgId, seasonId, divisionId);
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: TEAM_FORM.addTitle }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {season && division ? (
        <TeamFormBody
          orgId={orgId}
          seasonId={seasonId}
          divisionId={divisionId}
          live={season}
          snapshot={null}
          conflict={null}
          onConflict={() => {}}
        />
      ) : null}
    </Screen>
  );
}

function EditShell({
  orgId,
  seasonId,
  divisionId,
  teamId,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
}) {
  const season = useSeason(orgId, seasonId);
  const s = season.data;
  const live = s ? findTeam(s, teamId) : undefined;
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [conflictSeq, setConflictSeq] = useState(0);
  if (s && live && !snapshot) setSnapshot({ season: s, team: live });

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: TEAM_FORM.editTitle }} />
      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {snapshot && s ? (
        <TeamFormBody
          key={conflictSeq}
          orgId={orgId}
          seasonId={seasonId}
          divisionId={divisionId}
          live={s}
          snapshot={snapshot}
          conflict={conflict}
          onConflict={(c) => {
            setConflict(c && { changedBy: c.changedBy, changedAt: c.changedAt });
            if (c) {
              const current = findTeam(c.current, teamId);
              setSnapshot({ season: c.current, team: current ?? snapshot.team });
              setConflictSeq((n) => n + 1);
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

function TeamFormBody({
  orgId,
  seasonId,
  divisionId,
  live,
  snapshot,
  conflict,
  onConflict,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  /** The season as it is now (division list, taken names, target sizes). */
  live: SeasonDetail;
  /** Edit: the season and team as the form opened (or as a conflict replaced them). Add: null. */
  snapshot: Snapshot | null;
  conflict: Conflict | null;
  onConflict: (c: EditConflict | null) => void;
}) {
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, seasonId);
  const team = snapshot?.team ?? null;
  const [name, setName] = useState(team?.name ?? "");
  const [targetId, setTargetId] = useState(team?.divisionId ?? divisionId);
  const [id] = useState(() => randomUUID()); // one id per form: a retry after a lost answer is not a second team
  const [nameError, setNameError] = useState<string | null>(null);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refused, setRefused] = useState(false);
  // 010: the player count a refusal names (a team with players can't move, be archived or deleted); null = no refusal showing.
  const [playersRefused, setPlayersRefused] = useState<number | null>(null);
  // 011: the service refused because the team has events on its schedule; null = no refusal showing.
  const [eventsRefused, setEventsRefused] = useState<TeamEventsRefusal | null>(null);
  const { roleOf } = useRoles();
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  useFocusWhenReady(nameRef, true, { keyboard: true });

  const dirty = team ? name !== team.name || targetId !== team.divisionId : name !== "";
  const { dialog: discard, markSaved } = useDiscardGuard(
    dirty,
    team ? { discardOnTabTap: true } : { copy: DISCARD_TEAM, discardOnTabTap: true },
  );
  const leaving = useRef(false); // our own write is closing the form: the vanished-team watcher stays quiet
  const goneTeam = useTeamGone(orgId, seasonId, divisionId, markSaved, leaving);
  useTeamVanished({
    loaded: team !== null,
    present: team ? findTeam(live, team.id) !== undefined : true,
    divisionStillThere: live.divisions.some((d) => d.id === divisionId),
    orgId,
    seasonId,
    divisionId,
    markSaved,
    leaving,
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

  /** The Move target was removed: refresh the list, reset the choice, keep the typed name. */
  const targetGone = async () => {
    try {
      const fresh = await seasonsApi.season(orgId, seasonId);
      void cache.changed(fresh);
      setTargetId(team?.divisionId ?? divisionId);
      setTargetError(TEAM_ERRORS.targetGone);
    } catch (error) {
      onFailure(error);
    }
  };

  /** The target division is full (another admin filled it): say so under the choice, refresh the season. */
  const targetFull = async (targetName: string) => {
    setTargetError(TEAM_ERRORS.targetFull(targetName));
    try {
      void cache.changed(await seasonsApi.season(orgId, seasonId));
    } catch (error) {
      onFailure(error);
    }
  };

  /** Someone added a coach meanwhile (`team_has_staff`): say it can't be deleted, refresh what is saved. */
  const staffAppeared = async () => {
    setRefused(true);
    try {
      void cache.changed(await seasonsApi.season(orgId, seasonId));
    } catch (error) {
      onFailure(error);
    }
  };

  /** The service refused because the team has players (the app's count was stale): name the server's count, refresh what is saved. */
  const playersAppeared = async (count: number) => {
    setPlayersRefused(count);
    try {
      void cache.changed(await seasonsApi.season(orgId, seasonId));
    } catch (error) {
      onFailure(error);
    }
  };

  const failed = (
    error: unknown,
    sent?: string,
    target?: string,
    op: "move" | "archive" | "delete" = "move",
  ) => {
    setArchiving(false);
    setDeleting(false);
    if (isApiError(error, "name_taken")) setNameError(TEAM_ERRORS.taken(sent ?? name.trim()));
    else if (isApiError(error, "team_limit") && team && target) {
      const name = live.divisions.find((d) => d.id === target)?.name ?? "";
      void targetFull(name);
    } else if (isApiError(error, "team_has_staff")) {
      void staffAppeared();
    } else if (isApiError(error, "team_has_players")) {
      void playersAppeared(error.playerCount ?? 1);
    } else if (isApiError(error, "team_has_events")) {
      setEventsRefused(
        op === "delete" ? { for: "delete" } : { for: op, count: error.eventCount ?? 1 },
      );
    } else if (isApiError(error, "gone")) {
      if (error.fields?.divisionId) void targetGone();
      else if (team) void goneTeam();
      else void goneDivision();
    } else if (isApiError(error, "edit_conflict") && error.editConflict) {
      onConflict(error.editConflict);
      cache.conflicted(error.editConflict);
    } else onFailure(error);
  };

  /**
   * Leave after a write. A save or archive goes `back()` to the team page, which shows and announces the notice
   * ("Moved ...", "Archived ..."; D-I1); a delete takes the team page with it, so it `dismissTo`s the division page
   * with 005's "Deleted ..." (SI-14).
   */
  const finish = async (
    updated: SeasonDetail,
    notice?: { text: string; for: "team" | "division" },
  ) => {
    markSaved();
    leaving.current = true;
    await cache.changed(updated);
    if (notice) {
      if (notice.for === "team" && team) postTeamNotice(team.id, notice.text);
      else postDivisionNotice(divisionId, notice.text);
      announce(notice.text);
    }
    if (notice?.for === "division") {
      router.dismissTo({
        pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]",
        params: { orgId, seasonId, divisionId },
      });
    } else router.back();
  };

  const add = useMutation({
    mutationFn: (body: { name: string }) =>
      teamsApi.add(orgId, seasonId, divisionId, { ...body, id }),
    onSuccess: (updated) => finish(updated),
    onError: (error, body) => failed(error, body.name),
  });

  const update = useMutation({
    mutationFn: (body: { name?: string; divisionId?: string }) => {
      if (!team) throw new Error("no team to update");
      return teamsApi.update(orgId, seasonId, team.id, { ...body, expectedVersion: team.version });
    },
    onSuccess: (updated, body) => {
      const target = body.divisionId ? live.divisions.find((d) => d.id === body.divisionId) : null;
      const shown = body.name ?? team?.name ?? "";
      return finish(
        updated,
        target ? { text: NOTICE.moved(shown, target.name), for: "team" } : undefined,
      );
    },
    onError: (error, body) => failed(error, body.name, body.divisionId),
  });

  const archive = useMutation({
    mutationFn: () => {
      if (!team) throw new Error("no team to archive");
      return teamsApi.archive(orgId, seasonId, team.id, team.version);
    },
    onSuccess: (updated) =>
      finish(updated, { text: NOTICE.archived(team?.name ?? ""), for: "team" }),
    onError: (error) => failed(error, undefined, undefined, "archive"),
  });

  const remove = useMutation({
    mutationFn: () => {
      if (!team) throw new Error("no team to delete");
      return teamsApi.delete(orgId, seasonId, team.id, team.version);
    },
    onSuccess: (updated) =>
      finish(updated, { text: NOTICE.deleted(team?.name ?? ""), for: "division" }),
    onError: (error) => failed(error, undefined, undefined, "delete"),
  });

  const submit = () => {
    setNameError(null);
    setTargetError(null);
    onConflict(null);
    const problem = nameProblem(name, live, team?.id);
    if (problem) {
      setNameError(problem);
      return;
    }
    const trimmed = name.trim();
    if (!team) {
      add.mutate({ name: trimmed });
      return;
    }
    const renamed = trimmed !== team.name;
    const moved = targetId !== team.divisionId;
    if (moved && players > 0) {
      setPlayersRefused(players);
      return;
    }
    if (moved) {
      const target = live.divisions.find((d) => d.id === targetId);
      if (!target) {
        setTargetId(team.divisionId);
        setTargetError(TEAM_ERRORS.targetGone);
        return;
      }
      if (target.teams.length >= TEAM_LIMITS.maxPerDivision) {
        setTargetError(TEAM_ERRORS.targetFull(target.name));
        return;
      }
    }
    if (!renamed && !moved) {
      markSaved();
      router.back();
      return;
    }
    update.mutate({
      ...(renamed ? { name: trimmed } : {}),
      ...(moved ? { divisionId: targetId } : {}),
    });
  };

  // Players block a move, an archive and a delete (FR-008): refused before any request when the season says so (a null count, no
  // `registrations.read`, is left to the service).
  const players = (findTeam(live, team?.id ?? "") ?? team)?.playerCount ?? 0;

  // Coaches and pending invites block a delete (FR-016 edge): refused before any request.
  const staffHere = (findTeam(live, team?.id ?? "") ?? team)?.staff ?? [];
  const staffRole = roleOf(staffHere[0]?.roleKey ?? "")?.pluralLabel ?? "staff";

  const raw = add.error ?? update.error ?? archive.error ?? remove.error;
  const actionError =
    isApiError(raw, "name_taken") ||
    isApiError(raw, "team_has_staff") ||
    isApiError(raw, "team_has_players") ||
    isApiError(raw, "team_has_events") ||
    isApiError(raw, "edit_conflict") ||
    (isApiError(raw, "team_limit") && !!team) ||
    (isApiError(raw, "gone") && !!raw.fields?.divisionId)
      ? null
      : raw;
  const divisions: Division[] = live.divisions;

  return (
    <>
      <Heading>{team ? TEAM_FORM.editTitle : TEAM_FORM.addTitle}</Heading>
      {conflict ? <ConflictBanner testID="team-conflict" conflict={conflict} /> : null}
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
      {team || nameError ? null : (
        <Text variant="caption" tone="muted" testID="team-name-hint">
          {TEAM_FORM.hint}
        </Text>
      )}
      {team ? (
        <DivisionChoice
          divisions={divisions}
          value={targetId}
          onChange={(v) => {
            setTargetId(v);
            setTargetError(null);
          }}
          error={targetError ?? undefined}
        />
      ) : null}
      <ActionError
        error={actionError}
        testID="team-error"
        byCode={ACTION_ERRORS}
        onRetry={submit}
      />
      <Button
        label={team ? TEAM_FORM.save : TEAM_FORM.add}
        testID="team-save"
        loading={add.isPending || update.isPending}
        onPress={submit}
      />
      {team ? (
        <>
          <Button
            variant="danger"
            label={TEAM_FORM.archive}
            testID="team-archive"
            onPress={() => (players > 0 ? setPlayersRefused(players) : setArchiving(true))}
          />
          <Button
            variant="danger"
            label={TEAM_FORM.delete}
            testID="team-delete"
            onPress={() =>
              players > 0
                ? setPlayersRefused(players)
                : staffHere.length > 0
                  ? setRefused(true)
                  : setDeleting(true)
            }
          />
          <DeleteRefused
            visible={refused}
            team={team.name}
            plural={staffRole}
            onClose={() => {
              setRefused(false);
              setDeleting(false);
            }}
          />
          <TeamHasPlayersDialog
            count={playersRefused}
            team={team.name}
            onClose={() => setPlayersRefused(null)}
          />
          <TeamHasEventsDialog
            refusal={eventsRefused}
            team={team.name}
            onClose={() => setEventsRefused(null)}
          />
          <ConfirmDialog
            visible={archiving}
            testIDPrefix="team-archive"
            title={TEAM_FORM.archiveConfirm.title(team.name)}
            message={TEAM_FORM.archiveConfirm.message}
            confirmLabel={TEAM_FORM.archiveConfirm.confirm}
            cancelLabel={TEAM_FORM.cancel}
            onConfirm={() => archive.mutate()}
            onCancel={() => setArchiving(false)}
          />
          <ConfirmDialog
            visible={deleting}
            testIDPrefix="team-delete"
            title={TEAM_FORM.deleteConfirm.title(team.name)}
            message={TEAM_FORM.deleteConfirm.message}
            confirmLabel={TEAM_FORM.deleteConfirm.confirm}
            cancelLabel={TEAM_FORM.cancel}
            destructive
            onConfirm={() => remove.mutate()}
            onCancel={() => setDeleting(false)}
          />
        </>
      ) : (
        <Button
          variant="secondary"
          label={TEAM_FORM.cancel}
          testID="team-new-cancel"
          onPress={() => router.back()}
        />
      )}
      {discard}
    </>
  );
}
