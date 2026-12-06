import { useFocusEffect } from "expo-router";
import { type RefObject, useCallback, useRef } from "react";
import { announce } from "@/a11y/announce";
import { focusNode } from "@/a11y/focus";
import { EVENT } from "./wording";

/**
 * The two one-shots that cross screens (like 009's `goneNotice`): after a saved edit the edit form leaves a "Saved." for the event page,
 * and after a delete the event page leaves a "Deleted." for the list it was opened from. Module state, because the two screens share
 * nothing else; each is read once by the screen that comes back into focus.
 */
let saved = false;
let deleted = false;

export const postSaved = (): void => {
  saved = true;
};
export const takeSaved = (): boolean => {
  const was = saved;
  saved = false;
  return was;
};
export const postDeleted = (): void => {
  deleted = true;
};
export const takeDeleted = (): boolean => {
  const was = deleted;
  deleted = false;
  return was;
};

/**
 * For the list an event page was opened from: when it regains focus after a Delete, announce "Deleted." and put focus on its list
 * heading (`target`). With `remember` (the screen's `useReturnFocus`), the heading replaces the remembered opener, so the screen's own
 * return-focus effect (declared after this one) lands on it; without, focus moves here.
 */
export function useDeletedNotice(
  target: RefObject<unknown>,
  remember?: (opener: RefObject<unknown>) => void,
): void {
  useFocusEffect(
    useCallback(() => {
      if (!takeDeleted()) return;
      announce(EVENT.deleted);
      if (remember) remember(target);
      else focusNode(target.current);
    }, [target, remember]),
  );
}

/**
 * Return focus for a list an event page opens from (the team schedule, the season schedule): after Back, focus goes to the row that
 * was opened (`remember(row)` before pushing), or the list heading when it is gone; after a Delete, "Deleted." is announced and focus
 * goes to the heading. Returns `remember`. The first focus is the screen opening, which `useFocusWhenReady` owns.
 */
export function useListReturn(heading: RefObject<unknown>): (opener: RefObject<unknown>) => void {
  const remembered = useRef<RefObject<unknown> | null>(null);
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!seen.current) {
        seen.current = true;
        return;
      }
      if (takeDeleted()) {
        announce(EVENT.deleted);
        focusNode(heading.current);
      } else focusNode(remembered.current?.current ?? heading.current);
      remembered.current = null;
    }, [heading]),
  );
  return useCallback((opener: RefObject<unknown>) => {
    remembered.current = opener;
  }, []);
}
