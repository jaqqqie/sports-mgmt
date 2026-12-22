/**
 * 012 chat: every screen string (contracts/api.md "Wording"; the formatting functions are in `@sm/domain` `chat.ts`).
 * Role words ("Head coach", "Admin") come from the server's `tag`, never from here.
 */
import { EVENT } from "@/features/schedules/wording";

export const CHAT = {
  tabTitle: "Chat",
  /** `Chat, 3 unread` (the badge's accessibility label). */
  badgeLabel: (text: string) => `Chat, ${text} unread`,
  heading: "Chat",
  empty: "No chats yet. Open a team in admin mode to read its chat.",
  archived: "Archived",
  muted: "Muted",
  mention: "Mention",
  lost: "You're no longer in this team's chat.",
  removedPreview: "Message removed",
  /** `<sender>: <preview>` */
  lastPost: (sender: string, preview: string) => `${sender}: ${preview}`,
} as const;

export const ROOM = {
  empty: "No messages yet. Say hello to the team.",
  newMessages: "New messages",
  newBelow: "New messages ↓",
  older: "Earlier messages",
  removed: "Message removed",
  edited: "Edited",
  roomInfo: "Room info",
  back: "Back",
  adminBanner:
    "You're not a member of this room. As an admin you can read it, post and remove messages.",
  readOnlySeason: "This season is archived. The chat is read-only.",
  readOnlyTeam: "This team is archived. The chat is read-only.",
  goToAdmin: "Go to Admin",
  reported: "Reported. The club's admins will look at it.",
  reportedAnnounce: "Reported.",
  removedAnnounce: "Message removed.",
  loadFailed: "We couldn't load this chat.",
  /** The header's subtitle: "Team chat", or whose team it is to a parent ("Leo's team"), then the people once they are read. */
  teamChat: "Team chat",
  teamOf: (children: string) => `${possessive(children)} team`,
  people: (whose: string, n: number) => `${whose} · ${n} ${n === 1 ? "person" : "people"}`,
  /** 019: the "<N> new" divider (spoken "<N> new messages"); `newMessages` when newer posts aren't loaded. */
  newCount: (n: number) => `${n > 99 ? "99+" : n} new`,
  newCountSpoken: (n: number) => (n === 1 ? "1 new message" : `${n > 99 ? "99+" : n} new messages`),
  /** Reply and "⋯" under a post (035: "⋯" opens the menu, whose reactions come first). */
  replyTo: (name: string) => `Reply to ${name}`,
  moreFor: (name: string) => `More actions for ${possessive(name)} message`,
} as const;

/** The pinned strip over the messages (035 A4). */
export const NEXT = { label: "NEXT", spoken: "Next", cancelled: "Cancelled" } as const;

/** A message's event card (036). */
export const EVENT_CARD = {
  kind: { practice: "Practice", game: "Game" },
  sinceCancelled: "Since cancelled",
  cancelled: "Cancelled",
  changed: "Changed",
  ended: "Ended",
  gone: EVENT.removed,
  /** For an admin who is not in the room: it may also be their own access to the schedule that ended. */
  unavailable: "This event is no longer available.",
  goneShort: "Event gone",
  open: "Open the event",
} as const;

export const COMPOSER = {
  placeholder: "Message",
  send: "Send",
  left: (n: number) => `${n} left`,
  tooLong: "Too many characters",
  sending: "Sending…",
  notSent: "Not sent. Tap to retry.",
  replyingTo: (name: string) => `Replying to ${name}`,
  stopReplying: "Stop replying",
  eventGone: "That event no longer exists. Your message is still here.",
  removeEventTag: "Remove the event tag",
  editing: "Editing message",
  cancel: "Cancel",
  save: "Save",
} as const;

export const MENU = {
  title: "Message actions",
  reply: "Reply",
  react: "React",
  edit: "Edit",
  copy: "Copy",
  remove: "Remove",
  report: "Report",
  close: "Close",
} as const;

export const REMOVE = {
  question: "Remove this message?",
  everyone: 'Everyone in the room will see "Message removed".',
  confirm: "Remove",
  cancel: "Cancel",
} as const;

/** "Boerne Youth Chargers'" for a name ending in s, "Wimberley Youth League's" otherwise. */
export const possessive = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

export const REPORT = {
  question: (org: string) => `Report this message to ${possessive(org)} admins?`,
  note: "Add a note (optional)",
  confirm: "Report",
  cancel: "Cancel",
} as const;

export const INFO = {
  coaches: "Coaches",
  admins: "Admins",
  families: (n: number) => `Families: ${n}`,
  mute: "Mute",
  muteHint:
    "New messages won't notify you or count in the Chat badge, except when someone mentions you.",
  close: "Close",
} as const;

export const REACTORS = { heading: "Reactions", close: "Close" } as const;

export const TEAM_CHAT_ROW = {
  title: "Team chat",
  last: (when: string) => `Last message ${when}`,
  none: "No messages yet",
} as const;

export const REPORT_PAGE = {
  heading: "Reported message",
  earlier: "Earlier text",
  removedText: "Removed text",
  reportedBy: (name: string) => `Reported by ${name}`,
  remove: "Remove message",
  open: "Open in chat",
  close: "Close report",
  closedBy: (name: string | null, when: string) =>
    name ? `Closed by ${name} · ${when}` : `Closed · ${when}`,
  closedAnnounce: "Report closed.",
  conflict: "Someone else closed this report. Here is its current state.",
  notAvailable: "This report isn't available any more.",
} as const;

export const GUARDIAN_PROMPT = {
  heading: "Get notified about team chat",
  allow: "Allow notifications",
  notNow: "Not now",
  failed: "We couldn't turn on notifications. Check your connection and try again.",
} as const;

/** The reactions' spoken names (the same as `@sm/domain` `reactionA11yLabel`). */
export const EMOJI_NAMES = {
  thumbs_up: "Thumbs up",
  heart: "Heart",
  laugh: "Laughing",
  wow: "Surprised",
  sad: "Sad",
  pray: "Praying hands",
} as const;
