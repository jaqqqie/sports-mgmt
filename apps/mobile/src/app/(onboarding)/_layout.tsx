import { Stack } from "expo-router";
import { useStackScreenOptions } from "@/ui";

/** First-sign-in screens: no header, no Back (navigation contract); each continues the flow itself. */
export default function OnboardingLayout() {
  const options = useStackScreenOptions();
  return <Stack screenOptions={{ ...options, headerShown: false, gestureEnabled: false }} />;
}
