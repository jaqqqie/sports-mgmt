import { CHAT_UNREAD_CAP } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { chatApi } from "./chatApi";
import { CHAT } from "./wording";

/**
 * The Chat tab's badge read (`GET /v1/chat/badge`, contracts "ChatBadge" path): refetched when the app comes back to the foreground
 * (TanStack's focus manager is wired to `AppState`), when the Chat tab is focused (the list screen), on a push received in the
 * foreground and after a room's read mark (both invalidate `["chat"]`). A 404, an error or no answer yet is "no tab": the tab shows
 * only once the server has said `showTab` (US1-1).
 */
export function useChatBadge(): {
  showTab: boolean;
  /** `undefined` at 0, the count, or "99+" from the server's cap. */
  badge: string | undefined;
  a11yLabel: string;
} {
  const q = useQuery({
    queryKey: queryKeys.chatBadge,
    queryFn: chatApi.badge,
    retry: retryTransient,
  });
  const d = q.data;
  const unread = d?.unread ?? 0;
  const text = unread >= CHAT_UNREAD_CAP ? "99+" : String(unread);
  return {
    showTab: d?.showTab === true,
    badge: unread === 0 ? undefined : text,
    a11yLabel: unread === 0 ? CHAT.tabTitle : CHAT.badgeLabel(text),
  };
}
