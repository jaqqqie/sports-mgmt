import { RoomScreen } from "@/features/chat/RoomScreen";
import { useEventParam } from "@/features/chat/useEventParam";
import { useStringParam } from "@/features/common/params";

/** A team's chat room opened over a child page from its Team chat button (018 FR-010). Back returns to the child page. */
export default function FamilyChatRoomRoute() {
  return <RoomScreen teamId={useStringParam("teamId")} context="family" event={useEventParam()} />;
}
