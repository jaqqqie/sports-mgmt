import type { ChatPost } from "@sm/contracts";
import { dayLabel } from "@sm/domain";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { chatApi } from "@/features/chat/chatApi";
import { replyInRoomBelow, useOverRoom } from "@/features/chat/roomBelow";
import { Button, Card, Heading, Text } from "@/ui";
import { EVENT_CHAT, EVENT_POSTS_SHOWN, seeAllLabel } from "./eventPosts";
import { roomHref } from "./eventSheetRules";
import type { Scope } from "./scheduleApi";

const COACH_ROOM = "/(tabs)/admin/teams/[teamId]/chat";
const tagParams = (e: EventFacts) => ({ eventId: e.id, eventKind: e.kind, eventDate: e.date });

type EventFacts = { id: string; kind: "game" | "practice"; date: string };

/**
 * "In <team> chat" on an event page (031 A1, A2): the latest posts about the event (sender, role tag, day, text), "See all N in the chat"
 * when there are more, and the button that opens the room with the event's tag over the message box. Nothing at all when the adult can't
 * read the room (the server answers 404) or while it loads; the coach's button shows only with the posts read.
 * The button is the coach's ("Post in the team chat"); a parent's sheet has its own reply button. The admin page has no chat section (out of scope).
 */
export function EventChatSection({
  scope,
  event,
  teamName,
}: {
  scope: Scope;
  event: EventFacts;
  teamName: string;
}) {
  const router = useRouter();
  const overRoom = useOverRoom();
  const query = useQuery({
    queryKey: ["event-posts", scope.teamId, event.id],
    queryFn: () => chatApi.eventPosts(scope.teamId, event.id, EVENT_POSTS_SHOWN),
    enabled: scope.kind !== "admin",
    retry: false,
  });
  useRefreshOnFocus(query.refetch);
  const data = query.data;
  if (scope.kind === "admin" || !data) return null;

  const open = (tagged: boolean) => {
    // The room is right under this page (035): go back to it, never a second copy.
    if (overRoom) {
      replyInRoomBelow(scope.teamId, tagged ? event : null);
      return;
    }
    const href =
      scope.kind === "guardian"
        ? roomHref(scope.stack, scope.teamId, tagged ? event : undefined)
        : {
            pathname: COACH_ROOM,
            params: { teamId: scope.teamId, ...(tagged ? tagParams(event) : null) },
          };
    router.push(href as never);
  };
  const more = seeAllLabel(data.items.length, data.total);

  return (
    <View testID="event-chat">
      {data.items.length > 0 ? (
        <Card>
          <Heading level="heading" testID="event-chat-heading">
            {EVENT_CHAT.heading(teamName)}
          </Heading>
          {data.items.map((p) => (
            <PostLine key={p.id} post={p} />
          ))}
          {more ? (
            <Button
              variant="secondary"
              label={more}
              testID="event-chat-all"
              onPress={() => open(false)}
            />
          ) : null}
        </Card>
      ) : null}
      {scope.kind === "teams" ? (
        <Button
          variant="secondary"
          label={EVENT_CHAT.post}
          testID="event-chat-open"
          onPress={() => open(true)}
        />
      ) : null}
    </View>
  );
}

function PostLine({ post }: { post: ChatPost }) {
  return (
    <View testID={`event-chat-post-${post.id}`}>
      <Text variant="label">{`${post.sender.name} · ${post.sender.tag ?? EVENT_CHAT.parent} · ${dayLabel(post.localDate)}`}</Text>
      <Text>{post.text ?? ""}</Text>
    </View>
  );
}
