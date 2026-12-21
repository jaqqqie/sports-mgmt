import { router } from "expo-router";
import { useStringParam } from "@/features/common/params";
import type { Where } from "@/features/schedules/routes";

/** An event a post can be about (031). */
export type TaggedEvent = { id: string; kind: "game" | "practice"; date: string };

/**
 * An event page opened from a room's Next strip lies right on top of that room (035). It says so in its own route params
 * (`over=room`), so "Reply in the team chat" and "See all in the chat" there go back to the room under it, never a second copy.
 */
export const overRoomHref = (to: Where): Where => ({
  ...to,
  params: { ...to.params, over: "room" },
});

export const useOverRoom = (): boolean => useStringParam("over") === "room";

/** The same page opened from a room's strip into another tab: no list of events is under it, so nothing there would say "Deleted.". */
export const fromRoomHref = (to: Where): Where => ({
  ...to,
  params: { ...to.params, over: "tab" },
});
export const useOpenedFromRoom = (): boolean => useStringParam("over") !== "";

let handed: { teamId: string; event: TaggedEvent } | null = null;

/** Back to the room under this page; `event` becomes the tag above its message box (null: the tag stays as it is). */
export function replyInRoomBelow(teamId: string, event: TaggedEvent | null): void {
  handed = event ? { teamId, event: { id: event.id, kind: event.kind, date: event.date } } : null;
  router.back();
}

/** What the page above handed to this room, once. */
export function takeHandedEvent(teamId: string): TaggedEvent | null {
  if (handed?.teamId !== teamId) return null;
  const { event } = handed;
  handed = null;
  return event;
}
