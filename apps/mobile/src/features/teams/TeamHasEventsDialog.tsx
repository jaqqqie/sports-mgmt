import { ConfirmDialog } from "@/ui";
import { TEAM_HAS_EVENTS } from "./wording";

/** What the service refused over: events still to come (move, archive: with its count) or any event at all (delete: no count). */
export type TeamEventsRefusal = { for: "move" | "archive"; count: number } | { for: "delete" };

/**
 * The OK-only dialog when a team with events on its schedule is moved, archived or deleted (011 US6, FR-012, FR-013):
 * "<team> has 3 events to come. Cancel or delete them first, then try again." or, for a delete,
 * "<team> has events on its schedule. Archive it instead." Shown on the service's `409 team_has_events` (the count is its
 * `error.eventCount`, never counted here), after 010's players dialog when both apply. Beside `TeamHasPlayersDialog`.
 */
export function TeamHasEventsDialog({
  refusal,
  team,
  onClose,
}: {
  /** What to say; null hides the dialog. */
  refusal: TeamEventsRefusal | null;
  team: string;
  onClose: () => void;
}) {
  const toCome = refusal !== null && refusal.for !== "delete";
  return (
    <ConfirmDialog
      visible={refusal !== null}
      testIDPrefix="team-has-events"
      title={
        refusal && refusal.for !== "delete"
          ? TEAM_HAS_EVENTS.toCome(team, refusal.count)
          : TEAM_HAS_EVENTS.onSchedule(team)
      }
      message={toCome ? TEAM_HAS_EVENTS.toComeMessage : TEAM_HAS_EVENTS.onScheduleMessage}
      confirmLabel={TEAM_HAS_EVENTS.ok}
      onConfirm={onClose}
      onCancel={onClose}
    />
  );
}
