import { router } from "expo-router";
import { useSyncExternalStore } from "react";
import { announce } from "@/a11y/announce";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { postTeamsNotice } from "@/features/coach/teamsNotice";
import { CHAT } from "./wording";

/**
 * Which stack a room is shown in: the Chat tab, the admin team page's, Activity (opened from a report), Home, Family (018: the child
 * page's Team chat), or the coach's Teams tab (`manage`: a team card's Chat on My teams, 020).
 */
export type RoomContext = "chat" | "admin" | "activity" | "home" | "schedule" | "family" | "manage";

let notice: string | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** The one-shot sentence the Chat root shows after a room was lost ("shown once"). */
export function setChatNotice(message: string | null): void {
  notice = message;
  emit();
}
export const useChatNotice = (): string | null =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => notice,
    () => notice,
  );

/**
 * A 404 on a room read (the header, the posts, the changes), or the push resolver's 404: the adult is not in this room any more
 * (plan "Flows (app)" Leaving controls). The sentence is announced, then:
 *  - Chat: the Chat root, with the sentence on it (`dismissTo`, never a push, so the stack is `[chat]`, not `[chat, chat]`);
 *  - Activity: the Activity root;
 *  - Home (a room opened from Home's Chat section): the Home root;
 *  - Schedule (a room opened from a parent's event sheet over the Schedule tab, 030): the Schedule root, so the room and the sheet go;
 *  - Family (a room opened from a child page's Team chat, 018): the Family list, with the sentence on it;
 *  - `manage` (a room opened from a team card's Chat, 020): the Teams root, with the sentence as its notice;
 *  - Admin: back to the admin team page, which reads its own state.
 */
export function lostRoom(context: RoomContext): void {
  announce(CHAT.lost);
  if (context === "chat") {
    setChatNotice(CHAT.lost);
    router.dismissTo("/(tabs)/chat");
  } else if (context === "home") {
    router.dismissTo("/(tabs)/home");
  } else if (context === "schedule") {
    router.dismissTo("/(tabs)/schedule");
  } else if (context === "family") {
    setGoneNotice(CHAT.lost);
    router.dismissTo("/(tabs)/kids");
  } else if (context === "manage") {
    postTeamsNotice(CHAT.lost);
    router.dismissTo("/(tabs)/teams");
  } else if (context === "activity") {
    router.dismissTo("/(tabs)/home/activity");
  } else {
    router.back();
  }
}
