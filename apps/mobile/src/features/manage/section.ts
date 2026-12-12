import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { LayoutChangeEvent, ScrollView } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";

/**
 * A page opened at one of its cards (020 FR-007: the org page's Admins card, the coach team page's Roster card). Put `onLayout` on a
 * View around the card (a direct child of the page's column) and `headingRef` on its heading: once the card is laid out the page
 * scrolls to it, once, and screen-reader focus moves to its heading. `on` false: nothing happens (the page's own heading has focus).
 */
export function useOpenAtSection(
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>,
  on: boolean,
) {
  const headingRef = useRef<unknown>(null);
  const [y, setY] = useState<number | null>(null);
  const scrolled = useRef(false);
  const onLayout = useCallback((e: LayoutChangeEvent) => setY(e.nativeEvent.layout.y), []);
  useEffect(() => {
    if (!on || y === null || scrolled.current) return;
    scrolled.current = true;
    scrollRef.current?.scrollTo({ y, animated: false });
  }, [on, y, scrollRef]);
  useFocusWhenReady(headingRef, on && y !== null);
  return { headingRef, onLayout };
}
