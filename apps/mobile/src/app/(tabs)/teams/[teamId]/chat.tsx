import { RoomScreen } from "@/features/chat/RoomScreen";
import { useEventParam } from "@/features/chat/useEventParam";
import { useStringParam } from "@/features/common/params";

/** A team's chat room opened from a team card's Chat on My teams (020 FR-006). Back returns there. */
export default function ManageChatRoomRoute() {
  return <RoomScreen teamId={useStringParam("teamId")} context="manage" event={useEventParam()} />;
}
