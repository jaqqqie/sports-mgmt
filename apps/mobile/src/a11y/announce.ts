import { AccessibilityInfo } from "react-native";

/** Speak `message` through the screen reader (VoiceOver / TalkBack). No-op when none is running. */
export function announce(message: string): void {
  AccessibilityInfo.announceForAccessibility(message);
}
