import type { ChatPost } from "@sm/contracts";

/** What the room can do with a post right now (spec US2-1, US5-5, research R19). `readOnly` is the room's (an archived season or team). */
export type PostActions = {
  react: boolean;
  reply: boolean;
  edit: boolean;
  copy: boolean;
  remove: boolean;
  report: boolean;
};

/**
 * The server's `ChatPost.can` says what the caller may do to the post; the room adds its own rules: nothing is added, edited, removed
 * or reacted to in a read-only room (whatever a post claims), Edit goes with `editableUntil` by the phone's clock (the server still
 * decides, research R12), and Report stays in an archived room (R19). Copy is the one action anyone has on text they can read.
 */
export function allowedActions(
  post: ChatPost,
  room: { readOnly: boolean; canPost: boolean; now: number },
): PostActions {
  const live = !room.readOnly && !post.removed;
  return {
    react: live && post.can.react,
    reply: live && room.canPost,
    edit:
      live &&
      post.can.edit &&
      post.editableUntil !== null &&
      room.now < Date.parse(post.editableUntil),
    copy: !post.removed && post.text !== null,
    remove: live && post.can.remove,
    report: post.can.report,
  };
}
