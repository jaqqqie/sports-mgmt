import { ChatOpenResolver } from "@/features/chat/ChatOpenResolver";
import { useStringParam } from "@/features/common/params";

/** What a chat push opens: finds the post's room and replaces itself with it (research F11). */
export default function ChatOpenRoute() {
  return <ChatOpenResolver postId={useStringParam("postId")} />;
}
