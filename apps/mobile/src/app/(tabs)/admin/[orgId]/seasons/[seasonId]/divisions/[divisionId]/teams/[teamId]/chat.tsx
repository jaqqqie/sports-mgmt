import { RoomScreen } from "@/features/chat/RoomScreen";
import { useStringParam } from "@/features/common/params";

/** A team's room from the admin team page (US4): the banner when the admin isn't a member; Back returns to the Team chat row. */
export default function AdminChatRoute() {
  return <RoomScreen teamId={useStringParam("teamId")} context="admin" />;
}
