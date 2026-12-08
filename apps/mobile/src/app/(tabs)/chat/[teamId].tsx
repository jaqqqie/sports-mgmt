import { RoomScreen } from "@/features/chat/RoomScreen";
import { useStringParam } from "@/features/common/params";

/** A room in the Chat tab; `?at=<postId>` opens around that post (a push). */
export default function ChatRoomRoute() {
  const at = useStringParam("at");
  return (
    <RoomScreen teamId={useStringParam("teamId")} context="chat" at={at === "" ? undefined : at} />
  );
}
