import { ConfirmDialog } from "@/ui";
import { OVER } from "./wording";

/**
 * A division and what it holds, for a question about going over its limit; numbers are null when the adult may not read
 * them. `waiting`: the children in line, given when placing.
 */
export type FullDivision = {
  name: string;
  held: number | null;
  limit: number | null;
  waiting?: number;
};

/** Does adding `count` children go over the limit? False when there is none, or the numbers aren't known (the server decides). */
export const goesOver = (limit: number | null, held: number | null, count = 1): boolean =>
  limit !== null && held !== null && held + count > limit;

/** The one question: the limit's numbers when going over it, and who is waiting when placing past a line. */
function words(full: FullDivision, action: "offer" | "place", count: number, over: boolean) {
  const title = OVER.title(full.name, full.held, full.limit, count);
  if (action === "offer") return { title, message: OVER.offer };
  if (!full.waiting) return { title, message: OVER.place };
  const line = OVER.waiting(full.name, full.waiting);
  return over ? { title, message: `${line}. ${OVER.place}` } : { title: line, message: OVER.place };
}

/**
 * 050 A7: offering or placing over the limit asks first, naming the numbers; so does placing past children in line
 * (`over` false: there is room).
 */
export function OverLimitDialog({
  full,
  action,
  count = 1,
  over = true,
  onConfirm,
  onCancel,
}: {
  full: FullDivision | null;
  action: "offer" | "place";
  count?: number;
  over?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const said = full ? words(full, action, count, over) : null;
  return (
    <ConfirmDialog
      visible={full !== null}
      testIDPrefix="over-limit"
      title={said?.title ?? ""}
      message={said?.message ?? ""}
      confirmLabel={action === "offer" ? OVER.confirmOffer : OVER.confirmPlace}
      cancelLabel={OVER.cancel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
