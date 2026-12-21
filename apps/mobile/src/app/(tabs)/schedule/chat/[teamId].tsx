import { RoomScreen } from "@/features/chat/RoomScreen";
import { useEventParam } from "@/features/chat/useEventParam";
import { useStringParam } from "@/features/common/params";

/**
 * A team's chat room opened over the Schedule tab from a parent's event sheet (030). The room is the one Home opens; a lost room
 * lands on the Schedule root. Back returns to the sheet.
 */
export default function ScheduleChatRoomRoute() {
  return (
    <RoomScreen teamId={useStringParam("teamId")} context="schedule" event={useEventParam()} />
  );
}
