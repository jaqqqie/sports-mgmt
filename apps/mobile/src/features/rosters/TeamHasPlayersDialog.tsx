import { ConfirmDialog } from "@/ui";
import { TEAM_HAS_PLAYERS } from "./wording";

/**
 * The OK-only dialog when a team that still has players is moved to another division, archived or deleted (US5-3, FR-008):
 * "<team> has 2 players. Take them off the team first, then try again." Shown before any request when the season says the team has
 * players (`Team.playerCount`), and when the API answers `409 team_has_players` with `error.playerCount` (the count in the words is
 * then the server's). Beside 006's `DeleteRefused`, which says the same about coaches.
 */
export function TeamHasPlayersDialog({
  count,
  team,
  onClose,
}: {
  /** The player count to name; null hides the dialog. */
  count: number | null;
  team: string;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      visible={count !== null}
      testIDPrefix="team-has-players"
      title={TEAM_HAS_PLAYERS.title(team, count ?? 0)}
      message={TEAM_HAS_PLAYERS.message}
      confirmLabel={TEAM_HAS_PLAYERS.ok}
      onConfirm={onClose}
      onCancel={onClose}
    />
  );
}
