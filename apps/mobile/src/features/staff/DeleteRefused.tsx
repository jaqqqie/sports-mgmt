import { ConfirmDialog } from "@/ui";
import { DELETE_REFUSED } from "./wording";

/**
 * The OK-only dialog when deleting a team that still has coaches or pending invites ("Remove 3rd–4th Navy's coaches
 * first, or archive it."). `plural` is the role's own plural label. It is shown before any request is sent, and when
 * the API answers `409 team_has_staff` because someone added a coach meanwhile.
 */
export function DeleteRefused({
  visible,
  team,
  plural,
  onClose,
}: {
  visible: boolean;
  team: string;
  plural: string;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      visible={visible}
      testIDPrefix="team-delete-refused"
      title={DELETE_REFUSED.title(team, plural)}
      message={DELETE_REFUSED.message(team, plural)}
      confirmLabel={DELETE_REFUSED.ok}
      onConfirm={onClose}
      onCancel={onClose}
    />
  );
}
