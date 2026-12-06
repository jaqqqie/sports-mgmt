import { createNoticeStore, useStoredNotice } from "@/features/staff/staffNotice";

/** A line the season page shows once: the season schedule's "You no longer have access to schedules for <org>." (011 T100). */
const store = createNoticeStore();

export const postSeasonNotice = (seasonId: string, text: string): void =>
  store.post(seasonId, text);
export const useSeasonNotice = (seasonId: string): string | null =>
  useStoredNotice(store, seasonId);
