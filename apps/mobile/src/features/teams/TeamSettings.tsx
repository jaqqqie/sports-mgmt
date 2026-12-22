import type { ScheduleCounts, SeasonDetail, Team } from "@sm/contracts";
import { type ComponentRef, useEffect, useRef } from "react";
import { focusNode } from "@/a11y/focus";
import { AlertText } from "@/features/common/errors";
import { TeamHasPlayersDialog } from "@/features/rosters/TeamHasPlayersDialog";
import { DeleteRefused } from "@/features/staff/DeleteRefused";
import { ConfirmDialog, ListCard, ListRow, ListSection, type Tappable } from "@/ui";
import { TeamHasEventsDialog } from "./TeamHasEventsDialog";
import { TeamProblems, TeamSheets } from "./TeamSheets";
import { blockedReasons } from "./teamRules";
import type { TeamActions, TeamQuestion, TeamSheet } from "./useTeamActions";
import { TEAM_SETTINGS } from "./wording";

type RowRef = ComponentRef<typeof Tappable>;

/**
 * "Team settings" at the end of the team page (040 A5, A6): Rename and Move open a sheet, Archive and Delete ask first. A row shows only
 * to an adult with that right; one that players, coaches or events stand in the way of is not a button and says why. Focus goes back to
 * the row its sheet or question was opened from.
 */
export function TeamSettings({
  season,
  team,
  counts,
  staffPlural,
  actions,
}: {
  season: SeasonDetail;
  team: Team;
  /** The schedule's counts; undefined while loading or when this adult can't read it. */
  counts: ScheduleCounts | undefined;
  /** "Coaches": what the people who block a delete are called. */
  staffPlural: string;
  actions: TeamActions;
}) {
  const rows = useRef(new Map<TeamSheet | TeamQuestion, RowRef | null>());
  const keep = (id: TeamSheet | TeamQuestion) => (node: RowRef | null) => {
    rows.current.set(id, node);
  };
  const open = actions.sheet?.kind ?? actions.asking;
  /** The service said no: its dialog holds the focus until it closes. */
  const refused = actions.refusal !== null;
  const last = useRef<TeamSheet | TeamQuestion | null>(null);
  useEffect(() => {
    if (open) last.current = open;
    else if (last.current && !refused) {
      focusNode(rows.current.get(last.current));
      last.current = null;
    }
  }, [open, refused]);

  const why = blockedReasons(team, counts, staffPlural);
  const elsewhere = season.divisions.some((d) => d.id !== team.divisionId);
  const cantMove = why.move ?? (elsewhere ? null : TEAM_SETTINGS.onlyDivision);
  const { can } = team;
  const live = season.archived === null;
  const any = live && (can.edit || can.archive || can.delete);
  return (
    <>
      {actions.sheet || actions.op === "restore" ? null : <TeamProblems actions={actions} />}
      {actions.fieldError && !actions.sheet ? (
        <AlertText message={actions.fieldError} testID="team-error" />
      ) : null}
      {any ? (
        <ListSection title={TEAM_SETTINGS.heading} testID="team-settings">
          <ListCard>
            {can.edit ? (
              <ListRow
                ref={keep("rename")}
                icon="edit"
                title={TEAM_SETTINGS.rename}
                testID="team-rename"
                onPress={() => actions.openSheet("rename")}
              />
            ) : null}
            {can.edit ? (
              <ListRow
                ref={keep("move")}
                icon="move"
                title={TEAM_SETTINGS.move}
                details={[cantMove]}
                blocked={cantMove !== null}
                testID="team-move"
                onPress={() => actions.openSheet("move")}
              />
            ) : null}
            {can.archive ? (
              <ListRow
                ref={keep("archive")}
                icon="archive"
                title={TEAM_SETTINGS.archive}
                details={[why.archive ?? TEAM_SETTINGS.archiveNote]}
                blocked={why.archive !== null}
                testID="team-archive"
                onPress={() => actions.ask("archive")}
              />
            ) : null}
            {can.delete ? (
              <ListRow
                ref={keep("delete")}
                icon="delete"
                title={TEAM_SETTINGS.delete}
                details={[why.delete ?? TEAM_SETTINGS.deleteNote]}
                blocked={why.delete !== null}
                testID="team-delete"
                onPress={() => actions.ask("delete")}
              />
            ) : null}
          </ListCard>
        </ListSection>
      ) : null}
      <TeamSheets season={season} actions={actions} />
      {(["archive", "delete"] as const).map((what) => {
        const words =
          what === "archive" ? TEAM_SETTINGS.archiveConfirm : TEAM_SETTINGS.deleteConfirm;
        return (
          <ConfirmDialog
            key={what}
            visible={actions.asking === what}
            testIDPrefix={`team-${what}`}
            title={words.title(team.name)}
            message={words.message}
            confirmLabel={words.confirm}
            cancelLabel={TEAM_SETTINGS.cancel}
            destructive={what === "delete"}
            confirmDisabled={actions.saving}
            onConfirm={actions.confirm}
            onCancel={actions.cancelAsk}
          />
        );
      })}
      <TeamHasPlayersDialog
        count={actions.refusal?.why === "players" ? actions.refusal.count : null}
        team={team.name}
        onClose={actions.closeRefusal}
      />
      <DeleteRefused
        visible={actions.refusal?.why === "staff"}
        team={team.name}
        plural={staffPlural}
        onClose={actions.closeRefusal}
      />
      <TeamHasEventsDialog
        refusal={actions.refusal?.why === "events" ? actions.refusal.events : null}
        team={team.name}
        onClose={actions.closeRefusal}
      />
    </>
  );
}
