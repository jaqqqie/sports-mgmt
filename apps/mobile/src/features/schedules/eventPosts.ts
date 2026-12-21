/** How many of the latest posts about an event the event page shows (031 A2). */
export const EVENT_POSTS_SHOWN = 3;

/** "See all N in the chat" when more posts are about the event than are shown; null when everything is shown (031 A2). */
export function seeAllLabel(shown: number, total: number): string | null {
  return total > shown ? `See all ${total} in the chat` : null;
}

/** Words of the "In <team> chat" section and its buttons (031). */
export const EVENT_CHAT = {
  heading: (team: string) => `In ${team} chat`,
  post: "Post in the team chat",
  parent: "Parent",
} as const;
