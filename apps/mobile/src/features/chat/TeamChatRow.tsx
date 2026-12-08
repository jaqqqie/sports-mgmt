import { chatListTime } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { PressableRow, Text } from "@/ui";
import { chatApi } from "./chatApi";
import { TEAM_CHAT_ROW } from "./wording";

const BASE = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";

/**
 * The admin team page's Team chat row (spec US4-1): "Last message 4:12 PM" / "Yesterday" / "No messages yet", opening the room in the Admin
 * stack. It reads the room's header; a 404 (the caller can't read this chat), a failure or no answer yet is no row, and the page is as it was.
 * `remember` is the page's return-focus function: coming back from the room focuses this row.
 */
export function TeamChatRow({
  orgId,
  seasonId,
  divisionId,
  teamId,
  remember,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
  remember: (opener: { current: unknown }) => void;
}) {
  const router = useRouter();
  const row = useRef<unknown>(null);
  const q = useQuery({
    queryKey: queryKeys.chatRoom(teamId),
    queryFn: () => chatApi.room(teamId),
    retry: false,
  });
  useRefreshOnFocus(q.refetch);
  const h = q.data;
  if (!h) return null;
  const last = h.lastPost
    ? TEAM_CHAT_ROW.last(chatListTime(h.lastPost.localDate, h.lastPost.localTime, h.today))
    : TEAM_CHAT_ROW.none;
  return (
    <PressableRow
      ref={(node) => {
        row.current = node;
      }}
      label={`${TEAM_CHAT_ROW.title}, ${last}`}
      testID="team-chat-row"
      onPress={() => {
        remember(row);
        router.push({
          pathname: `${BASE}/chat`,
          params: { orgId, seasonId, divisionId, teamId },
        });
      }}
    >
      <Text variant="heading">{TEAM_CHAT_ROW.title}</Text>
      <Text tone="muted">{last}</Text>
    </PressableRow>
  );
}
