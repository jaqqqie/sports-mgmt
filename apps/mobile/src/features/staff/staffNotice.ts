import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";

/**
 * A line a page shows once after a write elsewhere closed ("Removed Ray Dawson from staff.", 005's `divisionNotice`
 * pattern): the writer posts it before `back()`/`dismissTo`, the page reads it and clears it when it blurs. One store per
 * kind of page, keyed by what the page shows (an org, a team). `teamNotice` and `teamsNotice` reuse the factory.
 */
export function createNoticeStore() {
  const notices = new Map<string, string>();
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of listeners) l();
  };
  return {
    post(key: string, text: string): void {
      notices.set(key, text);
      emit();
    },
    clear(key: string): void {
      if (notices.delete(key)) emit();
    },
    get: (key: string): string | null => notices.get(key) ?? null,
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
export type NoticeStore = ReturnType<typeof createNoticeStore>;

/** The notice for the key, or null. Clears it when the page loses focus, so it shows once. */
export function useStoredNotice(store: NoticeStore, key: string): string | null {
  const text = useSyncExternalStore(
    store.subscribe,
    () => store.get(key),
    () => null,
  );
  useFocusEffect(
    useCallback(() => {
      return () => store.clear(key);
    }, [store, key]),
  );
  return text;
}

const store = createNoticeStore();

/** The Staff page's notice for this org. */
export const postStaffNotice = (orgId: string, text: string): void => store.post(orgId, text);
export const clearStaffNotice = (orgId: string): void => store.clear(orgId);
export const useStaffNotice = (orgId: string): string | null => useStoredNotice(store, orgId);
