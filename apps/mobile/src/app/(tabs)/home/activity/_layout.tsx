import { Stack } from "expo-router";
import { useBackToHome } from "@/features/home/BackToHome";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the tab root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** Activity's own stack, nested in Home's (015): opened from the bell, so its first page has a Back that returns to Home. */
export default function ActivityLayout() {
  const back = useBackToHome();
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      <Stack.Screen name="index" options={back} />
      {/* The room draws its own header (035). */}
      <Stack.Screen name="chat-room/[teamId]" options={{ headerShown: false }} />
    </Stack>
  );
}
