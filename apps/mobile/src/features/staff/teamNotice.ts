import { createNoticeStore, useStoredNotice } from "./staffNotice";

/** "Added Ray Dawson as head coach." (and the like): shown once on the admin team page after the picker or sheet closes. */
const store = createNoticeStore();

export const postTeamNotice = (teamId: string, text: string): void => store.post(teamId, text);
export const clearTeamNotice = (teamId: string): void => store.clear(teamId);
export const useTeamNotice = (teamId: string): string | null => useStoredNotice(store, teamId);
