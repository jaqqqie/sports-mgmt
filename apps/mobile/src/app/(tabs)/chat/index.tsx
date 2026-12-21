import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ChatConsentGate } from "@/features/chat/ChatConsentGate";
import { ChatListScreen } from "@/features/chat/ChatListScreen";
import { setChatNotice } from "@/features/chat/lostAccess";

/** The Chat tab's root (US1-1, US1-2): the consent re-ask when the server says it is due, then the list of rooms. */
export default function ChatIndex() {
  // The lost-room sentence is shown once: it goes when the tab loses focus (here, not in the list, which a due question replaces: 034).
  useFocusEffect(useCallback(() => () => setChatNotice(null), []));
  return (
    <ChatConsentGate>
      <ChatListScreen />
    </ChatConsentGate>
  );
}
