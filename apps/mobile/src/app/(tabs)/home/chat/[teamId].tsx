import { RoomScreen } from "@/features/chat/RoomScreen";
import { useEventParam } from "@/features/chat/useEventParam";
import { useStringParam } from "@/features/common/params";

/** A chat room opened over Home from its Chat section (015); `?at=<postId>` opens around that post. Back returns to Home. */
export default function HomeChatRoomRoute() {
  const at = useStringParam("at");
  return (
    <RoomScreen
      teamId={useStringParam("teamId")}
      context="home"
      event={useEventParam()}
      at={at === "" ? undefined : at}
    />
  );
}
