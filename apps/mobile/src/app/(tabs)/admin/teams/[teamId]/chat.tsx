import { RoomScreen } from "@/features/chat/RoomScreen";
import { useEventParam } from "@/features/chat/useEventParam";
import { useStringParam } from "@/features/common/params";

/** A team's chat room opened from a team card's Chat on the Manage root (020 FR-006). Back returns to the Manage root. */
export default function ManageChatRoomRoute() {
  return <RoomScreen teamId={useStringParam("teamId")} context="manage" event={useEventParam()} />;
}
