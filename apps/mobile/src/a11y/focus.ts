import { useFocusEffect } from "expo-router";
import { type RefObject, useCallback, useRef } from "react";
import { AccessibilityInfo, findNodeHandle } from "react-native";

/** Anything a ref to a primitive can hold. `focus` exists on text inputs only. */
export type FocusTarget = unknown;

type Focusable = { focus?: () => void };

export type FocusObserver = (node: unknown, options: { keyboard: boolean }) => void;
let observer: FocusObserver | null = null;

/** Test seam: the test harness records which element received focus. Never called by app code. */
export function setFocusObserver(next: FocusObserver | null): void {
  observer = next;
}

/** Move screen-reader focus to `node`; with `keyboard`, also raise the keyboard (text inputs). */
export function focusNode(node: FocusTarget, { keyboard = false } = {}): void {
  if (!node) return;
  observer?.(node, { keyboard });
  const input = node as Focusable;
  if (keyboard && typeof input.focus === "function") input.focus();
  const tag = findNodeHandle(node as never);
  if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
}

/**
 * Navigation contract (FR-031): when a screen is opened, move accessibility focus to the element named
 * by the contract (its "Opened by tap" cell in spec.md), and for the first field of a form also raise
 * the keyboard. When the screen is *returned to* by Back (or a tab switch) it is focused again, but the
 * contract only asks for its prior scroll position, so focus is left where the system puts it: moving
 * it to the heading would make VoiceOver scroll there and lose the restored position.
 *
 * `ready` is for targets that only exist once data has loaded: focus moves when the screen is focused
 * and ready, once per target. A target that becomes unavailable (`ready` false) or a different target
 * (another `ref`) is focused when it next appears.
 */
export function useFocusWhenReady(
  ref: RefObject<FocusTarget>,
  ready: boolean,
  options: { keyboard?: boolean } = {},
): void {
  const keyboard = options.keyboard ?? false;
  const focusedRef = useRef<RefObject<FocusTarget> | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!ready) {
        focusedRef.current = null;
        return;
      }
      if (focusedRef.current === ref) return; // returned to: leave focus alone
      focusedRef.current = ref;
      focusNode(ref.current, { keyboard });
    }, [ref, ready, keyboard]),
  );
}

/** `useFocusWhenReady` for a target that is there from the first render. */
export function useInitialFocus(
  ref: RefObject<FocusTarget>,
  options: { keyboard?: boolean } = {},
): void {
  useFocusWhenReady(ref, true, options);
}

/**
 * Focus on return (005 research R7): the screen remembers which control opened the view above it and, when it is
 * focused again (not the first time), moves focus back to that control. When the opener is gone (a moved,
 * archived or deleted team: its ref is null) or none was remembered, focus goes to `fallbackRef` (read at that
 * moment, so a target that appeared meanwhile, such as a page notice, can be the fallback). Returns `remember`:
 * each opener calls `remember(ref)` just before navigating.
 */
export function useReturnFocus(
  fallbackRef: RefObject<FocusTarget>,
): (opener: RefObject<FocusTarget>) => void {
  const rememberedRef = useRef<RefObject<FocusTarget> | null>(null);
  const seenRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!seenRef.current) {
        seenRef.current = true; // opened, not returned to: useFocusWhenReady owns that
        return;
      }
      const target = rememberedRef.current?.current ?? fallbackRef.current;
      rememberedRef.current = null;
      focusNode(target);
    }, [fallbackRef]),
  );
  return useCallback((opener: RefObject<FocusTarget>) => {
    rememberedRef.current = opener;
  }, []);
}
