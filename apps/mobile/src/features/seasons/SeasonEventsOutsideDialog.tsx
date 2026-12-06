import { ConfirmDialog } from "@/ui";
import { SEASON_EVENTS_OUTSIDE } from "./wording";

/**
 * The OK-only dialog when a season's new dates would leave events outside them (011 US6, FR-014):
 * "2 events fall outside Aug 3 – Nov 7, 2027. Move or delete them first." The dates are the range the admin typed, the count
 * the service's `error.eventCount` on `409 season_events_outside` (never counted here). OK closes it; the form stays as typed.
 */
export function SeasonEventsOutsideDialog({
  refusal,
  onClose,
}: {
  /** The count and the typed range; null hides the dialog. */
  refusal: { count: number; startDate: string; endDate: string } | null;
  onClose: () => void;
}) {
  return (
    <ConfirmDialog
      visible={refusal !== null}
      testIDPrefix="season-events-outside"
      title={
        refusal
          ? SEASON_EVENTS_OUTSIDE.title(refusal.count, refusal.startDate, refusal.endDate)
          : ""
      }
      message={SEASON_EVENTS_OUTSIDE.message}
      confirmLabel={SEASON_EVENTS_OUTSIDE.ok}
      onConfirm={onClose}
      onCancel={onClose}
    />
  );
}
