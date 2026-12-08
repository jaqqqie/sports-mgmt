import { RoomScreen } from "@/features/chat/RoomScreen";
import { useStringParam } from "@/features/common/params";

/** The reported post's room, opened from the report page's Open in chat (Activity's stack); `?at=<postId>` opens at that post. */
export default function ActivityChatRoomRoute() {
  const at = useStringParam("at");
  return (
    <RoomScreen
      teamId={useStringParam("teamId")}
      context="activity"
      at={at === "" ? undefined : at}
    />
  );
}
