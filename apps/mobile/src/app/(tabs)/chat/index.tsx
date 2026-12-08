import { ChatConsentGate } from "@/features/chat/ChatConsentGate";
import { ChatListScreen } from "@/features/chat/ChatListScreen";

/** The Chat tab's root (US1-1, US1-2): the consent re-ask when the server says it is due, then the list of rooms. */
export default function ChatIndex() {
  return (
    <ChatConsentGate>
      <ChatListScreen />
    </ChatConsentGate>
  );
}
