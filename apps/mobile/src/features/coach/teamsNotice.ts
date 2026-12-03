import { createNoticeStore, useStoredNotice } from "@/features/staff/staffNotice";

/** "You stepped down from 3rd–4th Navy.": shown once on the Teams root after the coach team page closes. */
const store = createNoticeStore();
const KEY = "teams";

export const postTeamsNotice = (text: string): void => store.post(KEY, text);
export const clearTeamsNotice = (): void => store.clear(KEY);
export const useTeamsNotice = (): string | null => useStoredNotice(store, KEY);
