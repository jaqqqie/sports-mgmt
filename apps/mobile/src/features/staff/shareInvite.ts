import { Share } from "react-native";

/** Opens the system share sheet with an invite's message. Dismissing it, or it not opening, is not an error: the invite exists and can be shared again. */
export async function shareInviteMessage(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // the sheet could not open; "Share again" and Copy link still work
  }
}
