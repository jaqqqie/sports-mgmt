import { useLayoutEffect, useRef } from "react";

const DOUBLE_TAP_MS = 700;
let guardMs = DOUBLE_TAP_MS;

/** Test seam: tests press at once. Returns the way back. Never called by app code. */
export function setDoubleTapGuard(ms: number): () => void {
  guardMs = ms;
  return () => {
    guardMs = DOUBLE_TAP_MS;
  };
}

/** For a button that takes the place of another: answers true for a moment after `shown` turns true, when a press is the last screen's. */
export function useDoubleTapGuard(shown: boolean): () => boolean {
  const since = useRef(0);
  useLayoutEffect(() => {
    if (shown) since.current = Date.now();
  }, [shown]);
  return () => Date.now() - since.current < guardMs;
}
