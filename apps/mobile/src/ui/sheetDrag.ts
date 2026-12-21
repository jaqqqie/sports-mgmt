/** Past this drag distance (pt), letting go closes the sheet. */
export const SHEET_CLOSE_DISTANCE = 120;
/** A quick flick down (pt per ms) closes it once it has moved at least `SHEET_FLICK_MIN_DISTANCE`. */
export const SHEET_CLOSE_VELOCITY = 0.8;
export const SHEET_FLICK_MIN_DISTANCE = 24;

/**
 * Pure rule (unit-tested): whether letting go of a drag closes the sheet. `dy` is how far down it was dragged (negative: up) and `vy`
 * the speed at release, positive downwards.
 */
export function shouldCloseOnRelease(dy: number, vy: number): boolean {
  if (dy >= SHEET_CLOSE_DISTANCE) return true;
  return vy >= SHEET_CLOSE_VELOCITY && dy >= SHEET_FLICK_MIN_DISTANCE;
}

/** Pure rule (unit-tested): whether a touch moving down starts a drag; never while the sheet is already closing. */
export function shouldTrackDrag(dy: number, dx: number, closing: boolean, start: number): boolean {
  return !closing && dy > start && dy > Math.abs(dx);
}

/** Runs `fn` the first time only: a close that is asked for twice (or finishes twice) goes back once. */
export function once(fn: () => void): () => void {
  let called = false;
  return () => {
    if (called) return;
    called = true;
    fn();
  };
}
